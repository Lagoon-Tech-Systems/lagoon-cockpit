/**
 * What the Docker-backed write routes do: exec, bulk actions, stack actions
 * and prune. Each test reads the call that reached Docker and the answer the
 * client got.
 *
 * The Docker socket is the only thing replaced. Exec, bulk and stack routes
 * share a limit of 10 requests a minute, so this file sends 8 of them.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { Readable } = require("stream");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-write-docker-"));
process.env.API_KEY = "write-docker-api-key-" + Date.now();
process.env.JWT_SECRET = "write-docker-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Write Routes Test Server";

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
app.use(require("../src/routes/stacks"));
app.use(require("../src/routes/docker"));
app.use(require("../src/routes/system"));

const WEB = "a".repeat(64);
const DB = "b".repeat(64);
const OTHER = "c".repeat(64);

// A stack "shop" with one running and one stopped container, and one container outside it.
const CONTAINERS = [
  { Id: WEB, Names: ["/web"], State: "running", Labels: { "com.docker.compose.project": "shop" } },
  { Id: DB, Names: ["/db"], State: "exited", Labels: { "com.docker.compose.project": "shop" } },
  { Id: OTHER, Names: ["/other"], State: "running", Labels: {} },
];

// Docker sends exec output in frames: an 8-byte header (stream, then length), then the text.
function execFrame(text) {
  const header = Buffer.alloc(8);
  header[0] = 1;
  header.writeUInt32BE(Buffer.byteLength(text), 4);
  return Buffer.concat([header, Buffer.from(text)]);
}

let token;
let failOn; // a "METHOD path" that Docker refuses in the current test

function callsTo(method, pathPattern) {
  return dockerAPI.mock.calls.filter(([m, p]) => m === method && pathPattern.test(p));
}

beforeAll(async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  const res = await request(app)
    .post("/auth/login")
    .send({ email: "admin@example.test", password: "admin-password-1" });
  token = res.body.accessToken;
}, 60000);

beforeEach(() => {
  failOn = null;
  dockerAPI.mockReset();
  dockerAPI.mockImplementation(async (method, url) => {
    if (`${method} ${url}` === failOn) throw new Error("No such container");
    if (method === "GET" && url === "/containers/json") return CONTAINERS;
    if (method === "GET" && /^\/containers\/[^/]+\/json$/.test(url)) {
      return { Id: url.split("/")[2], Name: "/some", Config: { Hostname: "another-host", Image: "example:1" } };
    }
    if (method === "POST" && /^\/containers\/[^/]+\/exec$/.test(url)) return { Id: "exec-1" };
    if (method === "POST" && url === "/exec/exec-1/start") return Readable.from([execFrame("accepting connections\n")]);
    if (method === "GET" && url === "/exec/exec-1/json") return { ExitCode: 0 };
    if (method === "POST" && url === "/containers/prune") return { ContainersDeleted: ["x"], SpaceReclaimed: 100 };
    if (method === "POST" && url === "/images/prune") return { ImagesDeleted: [{ Deleted: "y" }], SpaceReclaimed: 20 };
    if (method === "POST" && url === "/networks/prune") return { NetworksDeleted: ["old_net"] };
    if (method === "POST" && url === "/volumes/prune") return { VolumesDeleted: ["old_vol"], SpaceReclaimed: 3 };
    return null;
  });
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const post = (url, body) => request(app).post(url).set("Authorization", `Bearer ${token}`).send(body);

describe("exec", () => {
  test("runs a listed command as separate arguments and returns its output and exit code", async () => {
    const res = await post(`/api/containers/${WEB}/exec`, { command: "redis-cli ping" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ output: "accepting connections", exitCode: 0 });
    const [created] = callsTo("POST", /\/exec$/);
    expect(created[1]).toBe(`/containers/${WEB}/exec`);
    expect(created[2].Cmd).toEqual(["redis-cli", "ping"]);
  });

  test("refuses a command that is not on the list, without calling Docker", async () => {
    const res = await post(`/api/containers/${WEB}/exec`, { command: "cat /etc/passwd" });

    expect(res.status).toBe(403);
    expect(dockerAPI).not.toHaveBeenCalled();
  });
});

describe("bulk actions", () => {
  test("stops every container named and reports each one", async () => {
    const res = await post("/api/containers/bulk", { ids: [WEB, OTHER], action: "stop" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      action: "stop",
      results: [
        { id: WEB, success: true, error: null },
        { id: OTHER, success: true, error: null },
      ],
    });
    const stops = callsTo("POST", /\/stop$/);
    expect(stops.map(([, p]) => p)).toEqual([`/containers/${WEB}/stop`, `/containers/${OTHER}/stop`]);
    expect(stops[0][3].query).toEqual({ t: "10" });
  });

  test("reports the container Docker refused and still acts on the others", async () => {
    failOn = `POST /containers/${OTHER}/restart`;

    const res = await post("/api/containers/bulk", { ids: [WEB, OTHER], action: "restart" });

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      { id: WEB, success: true, error: null },
      { id: OTHER, success: false, error: "No such container" },
    ]);
  });

  test("refuses an action other than start, stop or restart, without calling Docker", async () => {
    const res = await post("/api/containers/bulk", { ids: [WEB], action: "remove" });

    expect(res.status).toBe(400);
    expect(dockerAPI).not.toHaveBeenCalled();
  });
});

describe("stack actions", () => {
  test("start starts only the containers that are not running", async () => {
    const res = await post("/api/stacks/shop/start");

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      { id: WEB, name: "web", action: "already_running" },
      { id: DB, name: "db", action: "started" },
    ]);
    expect(callsTo("POST", /\/start$/).map(([, p]) => p)).toEqual([`/containers/${DB}/start`]);
  });

  test("stop stops only the containers that are running", async () => {
    const res = await post("/api/stacks/shop/stop");

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      { id: WEB, name: "web", action: "stopped" },
      { id: DB, name: "db", action: "already_stopped" },
    ]);
    expect(callsTo("POST", /\/stop$/).map(([, p]) => p)).toEqual([`/containers/${WEB}/stop`]);
  });

  test("restart restarts every container of the stack and none outside it", async () => {
    const res = await post("/api/stacks/shop/restart");

    expect(res.status).toBe(200);
    expect(res.body.results.map((r) => r.id)).toEqual([WEB, DB]);
    expect(callsTo("POST", /\/restart$/).map(([, p]) => p)).toEqual([
      `/containers/${WEB}/restart`,
      `/containers/${DB}/restart`,
    ]);
  });
});

describe("prune", () => {
  test("system prune leaves volumes alone unless asked", async () => {
    const res = await post("/api/system/prune", {});

    expect(res.status).toBe(200);
    expect(
      callsTo("POST", /\/prune$/)
        .map(([, p]) => p)
        .sort(),
    ).toEqual(["/containers/prune", "/images/prune", "/networks/prune"]);
    expect(res.body.volumes).toEqual({ deleted: [], spaceReclaimed: 0, skipped: true });
    expect(res.body.totalReclaimed).toBe(120);
  });

  test("system prune removes unused volumes when asked", async () => {
    const res = await post("/api/system/prune", { includeVolumes: true });

    expect(res.status).toBe(200);
    expect(callsTo("POST", /^\/volumes\/prune$/)).toHaveLength(1);
    expect(res.body.volumes).toEqual({ deleted: ["old_vol"], spaceReclaimed: 3, skipped: false });
    expect(res.body.totalReclaimed).toBe(123);
  });

  test("image prune removes dangling images only and returns what Docker reclaimed", async () => {
    const res = await post("/api/images/prune");

    expect(res.status).toBe(200);
    const [[, , , options]] = callsTo("POST", /^\/images\/prune$/);
    expect(JSON.parse(options.query.filters)).toEqual({ dangling: ["true"] });
    expect(res.body).toEqual({ ImagesDeleted: [{ Deleted: "y" }], SpaceReclaimed: 20 });
  });
});
