/**
 * A deleted user's phone stops receiving alerts.
 *
 * The app is built from the real routes on a temporary SQLite database. The
 * phone is registered and the user deleted through HTTP. The push service is
 * the only thing replaced: it records what would have been sent.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-push-user-"));
process.env.API_KEY = "push-user-test-api-key-" + Date.now();
process.env.JWT_SECRET = "push-user-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Push User Test Server";

const mockSent = [];
jest.mock("expo-server-sdk", () => ({
  Expo: class {
    static isExpoPushToken() {
      return true;
    }
    chunkPushNotifications(messages) {
      return [messages];
    }
    async sendPushNotificationsAsync(chunk) {
      mockSent.push(...chunk);
      return chunk.map(() => ({ status: "ok" }));
    }
  },
}));
jest.mock("../src/docker/client", () => ({ dockerAPI: jest.fn(async () => null) }));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const push = require("../src/push/expo");

const database = db.init();
initJwt(database);
initUsers(database);
push.init(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
app.use(require("../src/routes/system"));

const KEPT_PHONE = "ExponentPushToken[kept]";
const LEAVER_PHONE = "ExponentPushToken[leaver]";

async function login(email, password) {
  const res = await request(app).post("/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login as ${email} answered ${res.status}`);
  return res.body.accessToken;
}

async function registerPhone(accessToken, token) {
  const res = await request(app)
    .post("/api/push/register")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({ token });
  if (res.status !== 200) throw new Error(`registering ${token} answered ${res.status}`);
}

afterAll(() => {
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("after a delete, an alert goes to the remaining users' phones only", async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  const adminToken = await login("admin@example.test", "admin-password-1");
  const created = await request(app)
    .post("/auth/users")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ email: "leaver@example.test", password: "leaver-password-1", role: "viewer" });
  expect(created.status).toBe(201);
  const leaverToken = await login("leaver@example.test", "leaver-password-1");
  await registerPhone(adminToken, KEPT_PHONE);
  await registerPhone(leaverToken, LEAVER_PHONE);

  await push.sendPushNotification("Container down", "db stopped");
  expect(mockSent.map((m) => m.to).sort()).toEqual([KEPT_PHONE, LEAVER_PHONE].sort());

  const deleted = await request(app)
    .delete(`/auth/users/${created.body.id}`)
    .set("Authorization", `Bearer ${adminToken}`);
  expect(deleted.status).toBe(200);

  mockSent.length = 0;
  await push.sendPushNotification("Container down", "db stopped again");
  expect(mockSent.map((m) => m.to)).toEqual([KEPT_PHONE]);
}, 60000);
