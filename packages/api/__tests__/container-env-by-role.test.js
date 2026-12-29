/**
 * A viewer sees a container's state, not the secrets in its environment.
 *
 * The app is built from the real routes on a temporary SQLite database and
 * the users log in through HTTP. The Docker socket is the only thing replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-env-"));
process.env.API_KEY = "env-test-api-key-" + Date.now();
process.env.JWT_SECRET = "env-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Env Test Server";

jest.mock("../src/docker/client", () => ({
  dockerAPI: jest.fn(async (method, url) =>
    url.endsWith("/json")
      ? {
          Id: "a".repeat(64),
          Name: "/db",
          State: { Status: "running", ExitCode: 0, OOMKilled: false },
          Config: { Image: "example:1", Hostname: "aaaaaaaaaaaa", Env: ["DB_PASSWORD=not-for-viewers"] },
        }
      : null,
  ),
}));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");

const database = db.init();
initJwt(database);
initUsers(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
app.use(require("../src/routes/containers"));

const tokens = {};

beforeAll(async () => {
  for (const role of ["admin", "operator", "viewer"]) {
    createUser(`${role}@example.test`, `${role}-password-1`, role);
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

function getContainer(role) {
  return request(app).get("/api/containers/db").set("Authorization", `Bearer ${tokens[role]}`);
}

test("a viewer gets the container without its environment", async () => {
  const res = await getContainer("viewer");

  expect(res.status).toBe(200);
  expect(res.body.container.State.Status).toBe("running");
  expect(res.body.container.Config.Image).toBe("example:1");
  expect(res.body.container.Config).not.toHaveProperty("Env");
  expect(JSON.stringify(res.body)).not.toContain("not-for-viewers");
});

test.each(["admin", "operator"])("an %s gets the environment", async (role) => {
  const res = await getContainer(role);

  expect(res.status).toBe(200);
  expect(res.body.container.Config.Env).toEqual(["DB_PASSWORD=not-for-viewers"]);
});
