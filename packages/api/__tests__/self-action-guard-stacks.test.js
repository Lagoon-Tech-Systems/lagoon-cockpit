/**
 * A stack action leaves the container the API runs in alone, and so does
 * anything else that stops or restarts a container: stack actions, schedules
 * and bulk actions all go through the same two functions.
 *
 * The Docker socket is the only thing replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-self-stack-"));
process.env.API_KEY = "self-stack-test-api-key-" + Date.now();
process.env.JWT_SECRET = "self-stack-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;

jest.mock("../src/docker/client", () => ({ dockerAPI: jest.fn() }));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const { dockerAPI } = require("../src/docker/client");
const containers = require("../src/docker/containers");

const database = db.init();
initJwt(database);
initUsers(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
app.use(require("../src/routes/stacks"));

const SELF_FULL = os.hostname() + "0".repeat(52);
const OTHER_FULL = "f".repeat(64);
const REFUSAL = "Cannot perform this action on the Cockpit API container";

function listed(id, name) {
  return {
    Id: id,
    Names: [`/${name}`],
    Image: "example:1",
    State: "running",
    Status: "Up 2 hours",
    Labels: { "com.docker.compose.project": "cockpit" },
  };
}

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
    if (method === "GET" && url === "/containers/json")
      return [listed(SELF_FULL, "cockpit_api"), listed(OTHER_FULL, "db")];
    const inspect = url.match(/^\/containers\/([^/]+)\/json$/);
    if (method === "GET" && inspect) {
      const self = inspect[1] === SELF_FULL;
      return { Id: inspect[1], Config: { Hostname: self ? os.hostname() : "ffffffffffff" } };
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

/** The containers Docker was asked to change. */
function changed() {
  return dockerAPI.mock.calls.filter(([method]) => method !== "GET").map(([, url]) => url);
}

test.each(["stop", "restart"])(
  "stack %s acts on the other containers and says the API's own was left",
  async (action) => {
    const res = await request(app).post(`/api/stacks/cockpit/${action}`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(changed()).toEqual([`/containers/${OTHER_FULL}/${action}`]);
    const own = res.body.results.find((r) => r.id === SELF_FULL);
    expect(own).toMatchObject({ action: "error", error: REFUSAL });
  },
);

test.each(["stopContainer", "restartContainer"])("%s refuses the API's own container for every caller", async (fn) => {
  await expect(containers[fn](SELF_FULL)).rejects.toThrow(REFUSAL);
  expect(changed()).toEqual([]);
});
