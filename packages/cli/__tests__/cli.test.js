/**
 * The CLI, run the way a person runs it: as a process, with its own home
 * folder, against an HTTP server that stands in for the API.
 *
 * Nothing here is mocked inside the CLI. The stand-in server listens on the
 * loopback address only, on a port the system picks, and records what the CLI
 * sent. The home folder is a temporary one, so the real ~/.cockpit.json is
 * never read or written.
 */
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const CLI = path.join(__dirname, "..", "src", "index.js");
const COLOR_CODES = new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g");
const RUN_LIMIT_MS = 10000;

let server;
let base;
let home;
let requests;
let answer;

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString();
      const seen = {
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        body: raw ? JSON.parse(raw) : null,
      };
      requests.push(seen);
      const { status = 200, body = {} } = answer(seen);
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  if (home) fs.rmSync(home, { recursive: true, force: true });
  home = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-cli-test-"));
  requests = [];
  answer = () => ({ status: 404, body: { error: "Not found" } });
});

after(() => {
  if (home) fs.rmSync(home, { recursive: true, force: true });
});

const configPath = () => path.join(home, ".cockpit.json");
const readConfig = () => JSON.parse(fs.readFileSync(configPath(), "utf8"));

function connected(extra = {}) {
  const config = {
    servers: [{ name: "test-server", url: base, token: "access-1", refreshToken: "refresh-1", role: "admin" }],
    active: "test-server",
    ...extra,
  };
  fs.writeFileSync(configPath(), JSON.stringify(config));
}

function run(...args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    let stdout = "";
    let stderr = "";
    const limit = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`cockpit ${args.join(" ")} did not finish in ${RUN_LIMIT_MS} ms`));
    }, RUN_LIMIT_MS);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(limit);
      resolve({
        code,
        stdout: stdout.replace(COLOR_CODES, ""),
        stderr: stderr.replace(COLOR_CODES, ""),
      });
    });
  });
}

test("with no command it prints the help and exits 0", async () => {
  const { code, stdout } = await run();
  assert.equal(code, 0);
  assert.match(stdout, /cockpit connect <url> <api-key> \[name\]/);
  assert.equal(requests.length, 0);
});

test("an unknown command exits 1 and names the command", async () => {
  const { code, stderr } = await run("no-such-command");
  assert.equal(code, 1);
  assert.match(stderr, /Unknown command: no-such-command/);
});

test("a command that needs a server says how to connect when none is configured", async () => {
  const { code, stderr } = await run("ps");
  assert.equal(code, 1);
  assert.match(stderr, /No active server\. Run: cockpit connect <url> <api-key>/);
  assert.equal(requests.length, 0);
});

test("connect sends the API key and keeps the tokens in a file only the user can read", async () => {
  answer = () => ({
    body: { accessToken: "access-1", refreshToken: "refresh-1", role: "admin", serverName: "test-server" },
  });

  const { code, stdout } = await run("connect", `${base}/`, "the-key");

  assert.equal(code, 0);
  assert.match(stdout, /Connected to test-server \(admin\)/);
  assert.deepEqual(requests, [
    { method: "POST", url: "/auth/token", authorization: undefined, body: { apiKey: "the-key" } },
  ]);
  assert.deepEqual(readConfig(), {
    servers: [{ name: "test-server", url: base, token: "access-1", refreshToken: "refresh-1", role: "admin" }],
    active: "test-server",
  });
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(configPath()).mode & 0o777, 0o600);
  }
});

test("connect with a key the server refuses stores nothing and gives the server's reason", async () => {
  answer = () => ({ status: 401, body: { error: "Invalid API key" } });

  const { stderr } = await run("connect", base, "a-wrong-key");

  assert.match(stderr, /Invalid API key/);
  assert.equal(fs.existsSync(configPath()), false);
});

test("ps sends the stored token and lists the containers, all or by state", async () => {
  connected();
  answer = () => ({
    body: {
      containers: [
        { name: "web", state: "running", image: "registry.example.test/team/web:1.2", composeProject: "site" },
        { name: "worker", state: "exited", image: "worker:latest", composeProject: null },
      ],
    },
  });

  const all = await run("ps");
  assert.equal(all.code, 0);
  assert.deepEqual(requests, [{ method: "GET", url: "/api/containers", authorization: "Bearer access-1", body: null }]);
  assert.match(all.stdout, /web\s+│ running\s+│ web\s+│ site/);
  assert.match(all.stdout, /worker\s+│ exited\s+│ worker\s+│ -/);
  assert.match(all.stdout, /2 containers/);

  const running = await run("ps", "running");
  assert.match(running.stdout, /1 containers/);
  assert.doesNotMatch(running.stdout, /worker/);
});

test("start posts to the start route of the container that was named", async () => {
  connected();
  answer = () => ({ body: { success: true } });

  const { code, stdout } = await run("start", "web");

  assert.equal(code, 0);
  assert.deepEqual(requests, [
    { method: "POST", url: "/api/containers/web/start", authorization: "Bearer access-1", body: null },
  ]);
  assert.match(stdout, /started web/);
});

test("a request the server refuses exits 1 with the server's message", async () => {
  connected();
  answer = () => ({ status: 403, body: { error: "Insufficient permissions" } });

  const { code, stderr } = await run("images");

  assert.equal(code, 1);
  assert.match(stderr, /Error: Insufficient permissions/);
});

test("when the access token has expired it refreshes, stores the new tokens and asks again", async () => {
  connected();
  answer = (seen) => {
    if (seen.url === "/auth/refresh") {
      return { body: { accessToken: "access-2", refreshToken: "refresh-2" } };
    }
    if (seen.authorization === "Bearer access-2") {
      return { body: { stacks: [{ name: "site", status: "running", containerCount: 2, running: 2, stopped: 0 }] } };
    }
    return { status: 401, body: { error: "Token expired" } };
  };

  const { code, stdout } = await run("stacks");

  assert.equal(code, 0);
  assert.deepEqual(requests, [
    { method: "GET", url: "/api/stacks", authorization: "Bearer access-1", body: null },
    { method: "POST", url: "/auth/refresh", authorization: undefined, body: { refreshToken: "refresh-1" } },
    { method: "GET", url: "/api/stacks", authorization: "Bearer access-2", body: null },
  ]);
  assert.match(stdout, /site\s+│ running\s+│ 2\s+│ 2\/2/);
  const [stored] = readConfig().servers;
  assert.equal(stored.token, "access-2");
  assert.equal(stored.refreshToken, "refresh-2");
});

test("use switches the active server, and an unknown name changes nothing", async () => {
  connected({
    servers: [
      { name: "test-server", url: base, token: "access-1", refreshToken: "refresh-1", role: "admin" },
      { name: "second", url: base, token: "access-9", refreshToken: "refresh-9", role: "viewer" },
    ],
  });

  const switched = await run("use", "second");
  assert.match(switched.stdout, /Switched to second/);
  assert.equal(readConfig().active, "second");

  const unknown = await run("use", "third");
  assert.match(unknown.stderr, /Server "third" not found/);
  assert.equal(readConfig().active, "second");
});
