/**
 * Only an admin writes a compliance log entry, and the entry names the
 * signed-in user. The real loader and routes run on a temporary database.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-compliance-"));
process.env.API_KEY = "compliance-test-api-key-" + Date.now();
process.env.JWT_SECRET = "compliance-test-jwt-secret-" + Date.now();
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

const LOGS = "/api/ext/cockpit-enterprise/compliance/logs";
const ENTRY = { category: "security", action: "user.login" };

const tokens = {};
let adminId;

beforeAll(async () => {
  app.locals.edition = { name: "enterprise" };
  adminId = createUser("admin@example.test", "admin-password-1", "admin").id;
  createUser("viewer@example.test", "viewer-password-1", "viewer");
  for (const role of ["admin", "viewer"]) {
    const res = await request(app)
      .post("/auth/login")
      .send({ email: `${role}@example.test`, password: `${role}-password-1` });
    tokens[role] = res.body.accessToken;
  }
}, 60000);

afterAll(() => {
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const write = (role, entry) => request(app).post(LOGS).set("Authorization", `Bearer ${tokens[role]}`).send(entry);

test("a viewer cannot write a compliance log entry", async () => {
  const res = await write("viewer", ENTRY);

  expect(res.status).toBe(403);
});

test("an entry names the signed-in user, whatever the request claims", async () => {
  const res = await write("admin", { ...ENTRY, actor_id: "someone-else", actor_type: "system" });
  expect(res.status).toBe(201);

  const list = await request(app).get(LOGS).set("Authorization", `Bearer ${tokens.admin}`);
  const saved = list.body.logs.find((log) => log.event_id === res.body.event_id);
  expect(saved.actor_id).toBe(String(adminId));
  expect(saved.actor_type).toBe("user");
});
