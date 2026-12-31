/**
 * Outbound calls made by the Pro extension: a chat channel, an uptime check
 * and a status page subscriber's webhook. The real loader and routes run on
 * a temporary database; only the network call is replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-outbound-"));
process.env.API_KEY = "outbound-test-api-key-" + Date.now();
process.env.JWT_SECRET = "outbound-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
delete process.env.EXTENSIONS_DIR;

jest.mock("../src/docker/client", () => ({ dockerAPI: jest.fn(async () => null) }));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const { loadExtensions } = require("../src/extensions");

const database = db.init();
initJwt(database);
initUsers(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
const loaded = loadExtensions(app, database, {
  broadcast: () => {},
  sendPushNotification: async () => 0,
  auditLog: db.auditLog,
  alertEngine: require("../src/system/alerts"),
  metricsHistory: require("../src/system/history"),
  webhooks: require("../src/system/webhooks"),
});

const PRO = "/api/ext/cockpit-pro";
const PUBLIC = "http://93.184.216.34";
const INSIDE = "http://169.254.169.254/latest/meta-data";

let token;

beforeAll(async () => {
  app.locals.edition = { name: "pro" };
  createUser("admin@example.test", "admin-password-1", "admin");
  const res = await request(app)
    .post("/auth/login")
    .send({ email: "admin@example.test", password: "admin-password-1" });
  token = res.body.accessToken;
}, 60000);

beforeEach(() => {
  global.fetch = jest.fn(async () => new Response("ok", { status: 200 }));
});

afterAll(() => {
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const post = (route, body) => request(app).post(`${PRO}${route}`).set("Authorization", `Bearer ${token}`).send(body);

const redirectTo = (location) => new Response(null, { status: 302, headers: { location } });

async function slackChannel(webhookUrl) {
  const res = await post("/chatops/channels", { platform: "slack", name: "ops", config: { webhook_url: webhookUrl } });
  return res.body.id;
}

async function monitor() {
  const res = await post("/uptime/monitors", { name: "site", url: `${PUBLIC}/health`, type: "http" });
  return res.body.monitor.id;
}

describe("a chat channel", () => {
  test("is not sent to an inside address", async () => {
    const id = await slackChannel(INSIDE);

    const res = await post(`/chatops/channels/${id}/test`);

    expect(res.status).toBe(502);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("does not follow a redirect and does not repeat what the other end answered", async () => {
    const id = await slackChannel(`${PUBLIC}/hook`);
    global.fetch.mockResolvedValue(new Response("inside page content", { status: 500 }));

    const res = await post(`/chatops/channels/${id}/test`);

    expect(global.fetch).toHaveBeenCalledWith(`${PUBLIC}/hook`, expect.objectContaining({ redirect: "error" }));
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain("inside page content");
  });
});

describe("an uptime check", () => {
  test("does not follow a redirect to an inside address", async () => {
    const id = await monitor();
    global.fetch.mockReset().mockResolvedValue(redirectTo(INSIDE));

    const res = await post(`/uptime/monitors/${id}/check`);

    expect(res.body.status).toBe("down");
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalledWith(INSIDE, expect.anything());
  });

  test("still follows a redirect to a public address", async () => {
    const id = await monitor();
    global.fetch
      .mockReset()
      .mockResolvedValueOnce(redirectTo("http://93.184.216.35/health"))
      .mockResolvedValue(new Response("ok", { status: 200 }));

    const res = await post(`/uptime/monitors/${id}/check`);

    expect(res.body.status).toBe("up");
    expect(global.fetch).toHaveBeenLastCalledWith("http://93.184.216.35/health", expect.anything());
  });
});

describe("an uptime check, on the way to its target", () => {
  test("does not carry the monitor's headers to another origin", async () => {
    const created = await post("/uptime/monitors", {
      name: "api",
      url: `${PUBLIC}/health`,
      type: "http",
      headers: { Authorization: "Bearer monitor-secret" },
    });
    global.fetch
      .mockReset()
      .mockResolvedValueOnce(redirectTo("http://93.184.216.35/elsewhere"))
      .mockResolvedValue(new Response("ok", { status: 200 }));

    await post(`/uptime/monitors/${created.body.monitor.id}/check`);

    const [, secondCall] = global.fetch.mock.calls;
    expect(secondCall[0]).toBe("http://93.184.216.35/elsewhere");
    expect(JSON.stringify(secondCall[1])).not.toContain("monitor-secret");
  });

  test("refuses a name that resolves to an inside IPv6 address", async () => {
    const dns = require("dns");
    jest.spyOn(dns.promises, "resolve").mockResolvedValue(["93.184.216.34"]);
    jest.spyOn(dns.promises, "lookup").mockResolvedValue([{ address: "fd00::1", family: 6 }]);

    const res = await post("/uptime/monitors", { name: "named", url: "http://internal.example.test/", type: "http" });

    expect(res.status).toBe(400);
    jest.restoreAllMocks();
  });
});

test("an uptime monitor needs a target with a host", async () => {
  const res = await post("/uptime/monitors", { name: "no host", url: "file:///etc/hostname", type: "http" });

  expect(res.status).toBe(400);
});

test("a status page subscriber's webhook does not follow a redirect", async () => {
  const page = await post("/status-pages", { name: "Services" });
  database
    .prepare(
      "INSERT INTO ext_cockpit_pro_status_subscribers (id, page_id, webhook_url, verified, verify_token) VALUES (?, ?, ?, 1, ?)",
    )
    .run("sub-1", page.body.id, `${PUBLIC}/status`, "t");

  await post(`/status-pages/${page.body.id}/incidents`, { title: "API slow", severity: "minor" });

  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(global.fetch).toHaveBeenCalledWith(`${PUBLIC}/status`, expect.objectContaining({ redirect: "error" }));
});

describe("a status page subscriber's webhook", () => {
  // Addresses the routes' own list let through: IPv6 loopback, IPv4-mapped loopback, shared address space.
  const insideForms = ["http://[::1]:9000/hook", "http://[::ffff:127.0.0.1]/hook", "http://100.64.0.7/hook"];

  test.each(insideForms)("is refused at creation for %s", async (webhookUrl) => {
    const page = await post("/status-pages", { name: `Refuse ${webhookUrl}` });

    const res = await post(`/status-pages/${page.body.id}/subscribers`, { webhook_url: webhookUrl });

    expect(res.status).toBe(400);
  });

  test("is not called when a stored address is inside", async () => {
    const page = await post("/status-pages", { name: "Stored inside" });
    database
      .prepare(
        "INSERT INTO ext_cockpit_pro_status_subscribers (id, page_id, webhook_url, verified, verify_token) VALUES (?, ?, ?, 1, ?)",
      )
      .run("sub-inside", page.body.id, "http://100.64.0.7/hook", "t2");

    await post(`/status-pages/${page.body.id}/incidents`, { title: "Database slow", severity: "minor" });

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
