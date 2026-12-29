/**
 * Stop, restart, rebuild and bulk actions refuse the container the API runs
 * in, whatever form of its id the client sends.
 *
 * Docker gives a container its short id as hostname. The app lists containers
 * by their full id, and Docker also accepts a name. The Docker socket is the
 * only thing replaced: it answers an inspect the way Docker does, with the
 * hostname of the container that was asked for.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-self-"));
process.env.API_KEY = "self-test-api-key-" + Date.now();
process.env.JWT_SECRET = "self-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Self Test Server";

jest.mock("../src/docker/client", () => ({
  dockerAPI: jest.fn(),
}));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const { dockerAPI } = require("../src/docker/client");

const database = db.init();
initJwt(database);
initUsers(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
app.use(require("../src/routes/containers"));

const SELF_SHORT = os.hostname();
const SELF_FULL = SELF_SHORT + "0".repeat(52);
const SELF_NAME = "cockpit_api";
const OTHER_FULL = "f".repeat(64);
const SELF_FORMS = [SELF_SHORT, SELF_FULL, SELF_NAME];
const REFUSAL = "Cannot perform this action on the Cockpit API container";

let token;

beforeAll(async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  const res = await request(app)
    .post("/auth/login")
    .send({ email: "admin@example.test", password: "admin-password-1" });
  token = res.body.accessToken;
}, 60000);

beforeEach(() => {
  dockerAPI.mockReset();
  dockerAPI.mockImplementation(async (method, url) => {
    const inspect = url.match(/^\/containers\/([^/]+)\/json$/);
    if (method === "GET" && inspect) {
      const self = SELF_FORMS.includes(inspect[1]);
      return {
        Id: self ? SELF_FULL : OTHER_FULL,
        Name: self ? `/${SELF_NAME}` : "/other",
        Config: { Hostname: self ? SELF_SHORT : "ffffffffffff", Image: "example:1" },
      };
    }
    return null;
  });
});

afterAll(() => {
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** The Docker calls that would have changed a container. */
function changingCalls() {
  return dockerAPI.mock.calls.filter(([method]) => method !== "GET");
}

// These routes allow ten requests a minute from one address, so this file
// sends nine: every form of the id on stop and on bulk, and the full id, which
// is the form the app sends, on the two other routes that share the guard.
describe("POST /api/containers/:id/stop", () => {
  test.each(SELF_FORMS)("refuses the API's own container sent as %s", async (id) => {
    const res = await request(app).post(`/api/containers/${id}/stop`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe(REFUSAL);
    expect(changingCalls()).toEqual([]);
  });
});

test.each(["restart", "rebuild"])("%s refuses the API's own container sent by its full id", async (action) => {
  const res = await request(app).post(`/api/containers/${SELF_FULL}/${action}`).set("Authorization", `Bearer ${token}`);

  expect(res.status).toBe(403);
  expect(res.body.error).toBe(REFUSAL);
  expect(changingCalls()).toEqual([]);
});

test("stop still reaches another container", async () => {
  const res = await request(app).post(`/api/containers/${OTHER_FULL}/stop`).set("Authorization", `Bearer ${token}`);

  expect(res.status).toBe(200);
  expect(changingCalls()).toHaveLength(1);
});

describe("POST /api/containers/bulk", () => {
  test.each(SELF_FORMS)("refuses a list that holds the API's own container as %s", async (id) => {
    const res = await request(app)
      .post("/api/containers/bulk")
      .set("Authorization", `Bearer ${token}`)
      .send({ ids: [OTHER_FULL, id], action: "stop" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe(REFUSAL);
    expect(changingCalls()).toEqual([]);
  });
});
