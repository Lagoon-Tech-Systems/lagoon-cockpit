/**
 * What the write routes for stored settings do: webhooks, schedules and user
 * management. Each test reads the answer and then what the API lists afterwards.
 *
 * The app is built from the real routes on a temporary SQLite database.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-write-settings-"));
process.env.API_KEY = "write-settings-api-key-" + Date.now();
process.env.JWT_SECRET = "write-settings-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Write Routes Test Server";

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const webhooks = require("../src/system/webhooks");
const scheduler = require("../src/system/scheduler");

const database = db.init();
initJwt(database);
initUsers(database);
webhooks.init(database);
scheduler.init(database, db.auditLog);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
app.use(require("../src/routes/manage"));

let token;

const as = (req) => req.set("Authorization", `Bearer ${token}`);
const get = (url) => as(request(app).get(url));
const post = (url, body) => as(request(app).post(url)).send(body);
const put = (url, body) => as(request(app).put(url)).send(body);
const del = (url) => as(request(app).delete(url));

beforeAll(async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  const res = await request(app)
    .post("/auth/login")
    .send({ email: "admin@example.test", password: "admin-password-1" });
  token = res.body.accessToken;
}, 60000);

afterAll(async () => {
  // A stored schedule keeps a timer running.
  for (const s of scheduler.listSchedules()) scheduler.deleteSchedule(s.id);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("webhooks", () => {
  test("a created webhook is stored with its events and listed", async () => {
    const res = await post("/api/webhooks", {
      name: "pager",
      url: "https://93.184.216.34/hook",
      events: "container.down,alert.fired",
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "pager", url: "https://93.184.216.34/hook" });
    const listed = (await get("/api/webhooks")).body.webhooks;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: res.body.id, name: "pager", events: ["container.down", "alert.fired"] });
  });

  test("a webhook to an address inside the network is refused and not stored", async () => {
    const before = (await get("/api/webhooks")).body.webhooks.length;

    const res = await post("/api/webhooks", { name: "inside", url: "http://192.168.1.10/hook" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/refused/i);
    expect((await get("/api/webhooks")).body.webhooks).toHaveLength(before);
  });

  test("a deleted webhook is no longer listed, and the others stay", async () => {
    const created = await post("/api/webhooks", { name: "short-lived", url: "https://93.184.216.34/other" });

    const res = await del(`/api/webhooks/${created.body.id}`);

    expect(res.status).toBe(200);
    const names = (await get("/api/webhooks")).body.webhooks.map((w) => w.name);
    expect(names).toEqual(["pager"]);
  });
});

describe("schedules", () => {
  const nightly = {
    name: "nightly restart",
    containerId: "web",
    containerName: "web",
    action: "restart",
    cronExpression: "0 3 * * *",
  };

  test("a created schedule is stored enabled, with its next run, and listed", async () => {
    const res = await post("/api/schedules", nightly);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: "nightly restart",
      container_id: "web",
      action: "restart",
      cron_expression: "0 3 * * *",
      enabled: 1,
    });
    expect(res.body.next_run).toBeTruthy();
    const ids = (await get("/api/schedules")).body.schedules.map((s) => s.id);
    expect(ids).toContain(res.body.id);
  });

  test("a schedule with an action other than start, stop or restart is refused and not stored", async () => {
    const before = (await get("/api/schedules")).body.schedules.length;

    const res = await post("/api/schedules", { ...nightly, action: "remove" });

    expect(res.status).toBe(400);
    expect((await get("/api/schedules")).body.schedules).toHaveLength(before);
  });

  test("toggle turns a schedule off and on again", async () => {
    const created = await post("/api/schedules", { ...nightly, name: "toggled" });

    const off = await put(`/api/schedules/${created.body.id}/toggle`, { enabled: false });
    const on = await put(`/api/schedules/${created.body.id}/toggle`, { enabled: true });

    expect(off.status).toBe(200);
    expect(off.body.enabled).toBe(0);
    expect(on.body.enabled).toBe(1);
  });

  test("toggle on a schedule that does not exist answers 404", async () => {
    const res = await put("/api/schedules/99999/toggle", { enabled: false });

    expect(res.status).toBe(404);
  });

  test("a deleted schedule is no longer listed, and the others stay", async () => {
    const created = await post("/api/schedules", { ...nightly, name: "short-lived" });

    const res = await del(`/api/schedules/${created.body.id}`);

    expect(res.status).toBe(200);
    const names = (await get("/api/schedules")).body.schedules.map((s) => s.name);
    expect(names).not.toContain("short-lived");
    expect(names).toContain("nightly restart");
  });
});

describe("user management", () => {
  const member = { email: "member@example.test", password: "member-password-1", role: "viewer" };
  const listedUser = async (email) => (await get("/auth/users")).body.users.find((u) => u.email === email);

  test("a created user is listed with the role given and can sign in", async () => {
    const res = await post("/auth/users", member);

    expect(res.status).toBe(201);
    expect(await listedUser(member.email)).toMatchObject({ id: res.body.id, role: "viewer" });
    const login = await request(app).post("/auth/login").send({ email: member.email, password: member.password });
    expect(login.status).toBe(200);
  });

  test("a second user with the same email is refused", async () => {
    const res = await post("/auth/users", member);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("User already exists");
  });

  test("a role change shows in the list and changes no other user", async () => {
    const { id } = await listedUser(member.email);

    const res = await put(`/auth/users/${id}/role`, { role: "operator" });

    expect(res.status).toBe(200);
    expect((await listedUser(member.email)).role).toBe("operator");
    expect((await listedUser("admin@example.test")).role).toBe("admin");
  });

  test("a role that does not exist is refused and the role stays", async () => {
    const { id } = await listedUser(member.email);

    const res = await put(`/auth/users/${id}/role`, { role: "owner" });

    expect(res.status).toBe(400);
    expect((await listedUser(member.email)).role).toBe("operator");
  });

  test("an admin cannot delete their own account", async () => {
    const { id } = await listedUser("admin@example.test");

    const res = await del(`/auth/users/${id}`);

    expect(res.status).toBe(400);
    expect(await listedUser("admin@example.test")).toBeDefined();
  });

  test("a deleted user is no longer listed and cannot sign in, and the others stay", async () => {
    const { id } = await listedUser(member.email);

    const res = await del(`/auth/users/${id}`);

    expect(res.status).toBe(200);
    expect(await listedUser(member.email)).toBeUndefined();
    expect(await listedUser("admin@example.test")).toBeDefined();
    const login = await request(app).post("/auth/login").send({ email: member.email, password: member.password });
    expect(login.status).toBe(401);
  });
});
