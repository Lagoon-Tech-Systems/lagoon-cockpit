/**
 * The address used for the login lockout is the caller's own, unless the
 * operator says a proxy is in front.
 *
 * The app is the real auth router with the setting the server applies
 * (`trustProxy()`), on a temporary SQLite database.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-forwarded-"));
process.env.API_KEY = "forwarded-test-api-key-" + Date.now();
process.env.JWT_SECRET = "forwarded-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "key";
process.env.DATA_DIR = tmpDir;

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt, stopCleanup } = require("../src/auth/jwt");
const { clearFailedAttempts, stopLockoutCleanup } = require("../src/auth/middleware");
const { trustProxy } = require("../src/security");

const database = db.init();
initJwt(database);

function appWith(setting) {
  if (setting === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = setting;
  const app = express();
  app.set("trust proxy", trustProxy());
  app.use(express.json());
  app.use(require("../src/routes/auth"));
  return app;
}

/** Six wrong keys, each claiming to come from another address. */
async function sixWrongKeys(app) {
  const statuses = [];
  for (let i = 1; i <= 6; i++) {
    const res = await request(app)
      .post("/auth/token")
      .set("X-Forwarded-For", `203.0.113.${i}`)
      .send({ apiKey: `wrong-key-${i}` });
    statuses.push(res.status);
  }
  return statuses;
}

afterEach(() => {
  for (let i = 1; i <= 6; i++) clearFailedAttempts(`203.0.113.${i}`);
  for (const local of ["::ffff:127.0.0.1", "127.0.0.1", "::1"]) clearFailedAttempts(local);
  delete process.env.TRUST_PROXY;
});

afterAll(() => {
  stopCleanup();
  stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("with no proxy declared, changing the forwarded address does not dodge the lockout", async () => {
  const statuses = await sixWrongKeys(appWith(undefined));

  expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
});

test("with one proxy declared, each forwarded address is counted on its own", async () => {
  const statuses = await sixWrongKeys(appWith("1"));

  expect(statuses).toEqual([401, 401, 401, 401, 401, 401]);
});

test("the server applies the setting, not a fixed number", () => {
  // The server file starts listeners when it boots, so its one line is read here instead.
  const server = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
  const settings = server.split("\n").filter((line) => line.includes('"trust proxy"'));

  expect(settings.map((line) => line.trim())).toEqual(['app.set("trust proxy", trustProxy());']);
});

test("a setting that is not a number of proxies stops the start", () => {
  process.env.TRUST_PROXY = "true";

  expect(() => trustProxy()).toThrow("TRUST_PROXY");
});
