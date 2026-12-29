/**
 * Deleting a user or changing a role ends that user's sessions.
 *
 * A session is kept alive by a refresh token that stores the role it was
 * issued with. The app is built from the real auth routes on a temporary
 * SQLite database, and every token comes from the HTTP routes.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-sessions-"));
process.env.API_KEY = "sessions-test-api-key-" + Date.now();
process.env.JWT_SECRET = "sessions-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Sessions Test Server";

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt, verifyAccessToken } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");

const database = db.init();
initJwt(database);
initUsers(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));

let adminToken;

async function login(email, password) {
  const res = await request(app).post("/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login as ${email} answered ${res.status}`);
  return res.body;
}

/** Create a user through the API and log in as that user. */
async function newSession(email, role) {
  const password = "member-password-1";
  const created = await request(app)
    .post("/auth/users")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ email, password, role });
  if (created.status !== 201) throw new Error(`creating ${email} answered ${created.status}`);
  return { id: created.body.id, password, ...(await login(email, password)) };
}

beforeAll(async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  adminToken = (await login("admin@example.test", "admin-password-1")).accessToken;
}, 60000);

afterAll(() => {
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("a refresh token works while nothing has changed", async () => {
  const session = await newSession("steady@example.test", "operator");

  const res = await request(app).post("/auth/refresh").send({ refreshToken: session.refreshToken });

  expect(res.status).toBe(200);
  expect(verifyAccessToken(res.body.accessToken).role).toBe("operator");
});

test("after a delete, the user's refresh token is refused", async () => {
  const session = await newSession("leaver@example.test", "operator");

  const deleted = await request(app).delete(`/auth/users/${session.id}`).set("Authorization", `Bearer ${adminToken}`);
  expect(deleted.status).toBe(200);

  const res = await request(app).post("/auth/refresh").send({ refreshToken: session.refreshToken });
  expect(res.status).toBe(401);
});

test("after a role change, the old refresh token is refused and the next login carries the new role", async () => {
  const session = await newSession("demoted@example.test", "operator");

  const changed = await request(app)
    .put(`/auth/users/${session.id}/role`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ role: "viewer" });
  expect(changed.status).toBe(200);

  const res = await request(app).post("/auth/refresh").send({ refreshToken: session.refreshToken });
  expect(res.status).toBe(401);

  const again = await login("demoted@example.test", session.password);
  expect(verifyAccessToken(again.accessToken).role).toBe("viewer");
});
