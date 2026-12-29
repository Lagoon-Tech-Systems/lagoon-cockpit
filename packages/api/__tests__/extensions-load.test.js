/**
 * The Pro and Enterprise extensions load from this repository alone.
 *
 * The real loader runs on the real `extensions` folder, with a temporary
 * SQLite database, and the routes are called over HTTP with a token from the
 * login route. The Docker socket is the only thing replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-ext-"));
process.env.API_KEY = "ext-test-api-key-" + Date.now();
process.env.JWT_SECRET = "ext-test-jwt-secret-" + Date.now();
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

const PRO_ROUTE = "/api/ext/cockpit-pro/uptime/monitors";
const ENTERPRISE_ROUTE = "/api/ext/cockpit-enterprise/branding";

let token;

beforeAll(async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  const res = await request(app)
    .post("/auth/login")
    .send({ email: "admin@example.test", password: "admin-password-1" });
  token = res.body.accessToken;
}, 60000);

afterAll(() => {
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function get(route, edition) {
  app.locals.edition = { name: edition };
  return request(app).get(route).set("Authorization", `Bearer ${token}`);
}

test("the loader loads both extensions", () => {
  expect(loaded.map((ext) => ext.name).sort()).toEqual(["cockpit-enterprise", "cockpit-pro"]);
});

test("a Pro route answers a Pro licence", async () => {
  const res = await get(PRO_ROUTE, "pro");

  expect(res.status).toBe(200);
});

test("an Enterprise route answers an Enterprise licence", async () => {
  const res = await get(ENTERPRISE_ROUTE, "enterprise");

  expect(res.status).toBe(200);
});

function post(route, edition, body) {
  app.locals.edition = { name: edition };
  return request(app).post(route).set("Authorization", `Bearer ${token}`).send(body);
}

// Both routes write several rows in one transaction.
test("a Pro route that writes saves what it was sent", async () => {
  const res = await post("/api/ext/cockpit-pro/incidents", "pro", { title: "Disk full", severity: "high" });

  expect(res.status).toBe(201);
  expect(res.body.title).toBe("Disk full");
});

test("an Enterprise route that writes saves what it was sent", async () => {
  const res = await post("/api/ext/cockpit-enterprise/roles", "enterprise", {
    name: "release-manager",
    permissions: [{ resource: "containers", actions: ["read"] }],
  });

  expect(res.status).toBe(201);
  expect(res.body.name).toBe("release-manager");
});

test.each([
  ["a Pro route", PRO_ROUTE, "pro"],
  ["an Enterprise route", ENTERPRISE_ROUTE, "enterprise"],
])("%s asks a Community licence to upgrade", async (_label, route, required) => {
  const res = await get(route, "ce");

  expect(res.status).toBe(402);
  expect(res.body.requiredEdition).toBe(required);
});

test("an Enterprise route refuses a Pro licence", async () => {
  const res = await get(ENTERPRISE_ROUTE, "pro");

  expect(res.status).toBe(402);
});

test("no extension file reaches outside the repository for a shared package", () => {
  const helpers = ["cockpit-pro", "cockpit-enterprise"].flatMap((ext) =>
    ["auth.js", "edition.js"].map((file) => path.join(__dirname, "../extensions", ext, "helpers", file)),
  );

  for (const file of helpers) expect(fs.readFileSync(file, "utf8")).not.toContain("shared/src");
});
