/**
 * The remove-and-pull action (route /rebuild): it stops and removes the
 * container, pulls its image again and does not start anything. The answer
 * says so, and the image is pulled under the name the container was made from.
 *
 * The Docker socket is the only thing replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-remove-pull-"));
process.env.API_KEY = "remove-pull-api-key-" + Date.now();
process.env.JWT_SECRET = "remove-pull-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Remove And Pull Test Server";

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

const WEB = "a".repeat(64);
const DIGEST = "sha256:" + "d".repeat(64);

let token;
let image;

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
    if (method === "GET" && url === `/containers/${WEB}/json`) {
      return { Id: WEB, Name: "/web", Config: { Hostname: "another-host", Image: image } };
    }
    return null;
  });
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const removeAndPull = () => request(app).post(`/api/containers/${WEB}/rebuild`).set("Authorization", `Bearer ${token}`);

const pulled = () => dockerAPI.mock.calls.find(([m, p]) => m === "POST" && p === "/images/create")[3].query;

test("stops and removes the container, pulls the image, starts nothing, and says so", async () => {
  image = "nginx:1.27";

  const res = await removeAndPull();

  expect(res.status).toBe(200);
  const writes = dockerAPI.mock.calls.filter(([m]) => m !== "GET").map(([m, p]) => `${m} ${p}`);
  expect(writes).toEqual([`POST /containers/${WEB}/stop`, `DELETE /containers/${WEB}`, "POST /images/create"]);
  expect(res.body.message).toMatch(/removed/);
  expect(res.body.message).toMatch(/not running/);
});

test.each([
  ["a tag", "nginx:1.27", { fromImage: "nginx", tag: "1.27" }],
  ["no tag", "nginx", { fromImage: "nginx", tag: "latest" }],
  [
    "a registry with a port",
    "registry.example.test:5000/team/app:1.4",
    { fromImage: "registry.example.test:5000/team/app", tag: "1.4" },
  ],
  ["a registry with a port and no tag", "localhost:5000/app", { fromImage: "localhost:5000/app", tag: "latest" }],
  ["a digest", `ghcr.io/team/app@${DIGEST}`, { fromImage: "ghcr.io/team/app", tag: DIGEST }],
  ["a tag and a digest", `ghcr.io/team/app:1.4@${DIGEST}`, { fromImage: "ghcr.io/team/app", tag: DIGEST }],
])("pulls an image named with %s under that name", async (_label, name, expected) => {
  image = name;

  const res = await removeAndPull();

  expect(res.status).toBe(200);
  expect(pulled()).toEqual(expected);
});

test("when the pull fails, the answer says the container is already removed", async () => {
  image = "nginx:1.27";
  dockerAPI.mockImplementation(async (method, url) => {
    if (method === "GET") return { Id: WEB, Name: "/web", Config: { Hostname: "another-host", Image: image } };
    if (url === "/images/create") throw new Error("registry unreachable");
    return null;
  });

  const res = await removeAndPull();

  expect(res.status).toBe(500);
  expect(res.body.error).toMatch(/web was removed/);
  expect(res.body.error).toMatch(/could not be pulled/);
});
