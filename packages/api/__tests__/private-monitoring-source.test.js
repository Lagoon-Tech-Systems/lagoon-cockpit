/**
 * An admin can add a monitoring source that runs on the same private network,
 * by an explicit setting. The default stays closed.
 *
 * The integration is created and tested through its HTTP routes. The network
 * is the only thing replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-private-source-"));
process.env.API_KEY = "private-source-test-api-key-" + Date.now();
process.env.JWT_SECRET = "private-source-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;

jest.mock("../src/docker/client", () => ({ dockerAPI: jest.fn(async () => null) }));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const { initIntegrations } = require("../src/integrations");
const { stopAll } = require("../src/integrations/scheduler");
const webhooks = require("../src/system/webhooks");

const database = db.init();
initJwt(database);
initUsers(database);
initIntegrations(database, () => {});
webhooks.init(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
app.use(require("../src/routes/integrations"));
app.use(require("../src/routes/manage"));

const PRIVATE_PROMETHEUS = "http://172.18.0.5:9090";
const SETTING = "INTEGRATIONS_ALLOW_PRIVATE";

let token;
let fetchSpy;

beforeAll(async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  const res = await request(app)
    .post("/auth/login")
    .send({ email: "admin@example.test", password: "admin-password-1" });
  token = res.body.accessToken;
}, 60000);

beforeEach(() => {
  fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, status: 200 });
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env[SETTING];
});

afterAll(() => {
  stopAll();
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** Add a Prometheus at a private address and run its connection test. */
async function addAndTest(url = PRIVATE_PROMETHEUS) {
  const created = await request(app)
    .post("/api/integrations")
    .set("Authorization", `Bearer ${token}`)
    .send({ adapter: "prometheus", name: "Local Prometheus", config: { url } });
  expect(created.status).toBe(201);
  const tested = await request(app)
    .post(`/api/integrations/${created.body.id}/test`)
    .set("Authorization", `Bearer ${token}`);
  await request(app).delete(`/api/integrations/${created.body.id}`).set("Authorization", `Bearer ${token}`);
  return tested;
}

test("with the setting off, the source is refused and the message names the setting", async () => {
  const tested = await addAndTest();

  expect(tested.body.ok).toBe(false);
  expect(tested.body.message).toContain(SETTING);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("with the setting on, the source is reached", async () => {
  process.env[SETTING] = "true";

  const tested = await addAndTest();

  expect(tested.body).toMatchObject({ ok: true, message: "Prometheus is healthy" });
  expect(fetchSpy).toHaveBeenCalledWith(
    `${PRIVATE_PROMETHEUS}/-/healthy`,
    expect.objectContaining({ redirect: "error" }),
  );
});

test.each([
  ["a link-local address, where cloud metadata lives", "http://169.254.169.254"],
  ["the IPv6 cloud metadata address", "http://[fd00:ec2::254]"],
  ["a second IPv6 cloud metadata address", "http://[fd00:ec2::23]"],
  ["another provider's IPv6 metadata address", "http://[fd20:ce::254]"],
  ["a metadata address inside shared address space", "http://100.100.100.200"],
  ["the server's own loopback", "http://127.0.0.1:9090"],
])("with the setting on, %s stays refused", async (_label, url) => {
  process.env[SETTING] = "true";

  const tested = await addAndTest(url);

  expect(tested.body.ok).toBe(false);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("a refusal the setting cannot lift does not name the setting", async () => {
  const tested = await addAndTest("http://169.254.169.254");

  expect(tested.body.ok).toBe(false);
  expect(tested.body.message).not.toContain(SETTING);
});

test("the setting does not open webhooks", async () => {
  process.env[SETTING] = "true";

  const res = await request(app)
    .post("/api/webhooks")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "hook", url: "http://172.18.0.5/hook" });

  expect(res.status).toBe(400);
});
