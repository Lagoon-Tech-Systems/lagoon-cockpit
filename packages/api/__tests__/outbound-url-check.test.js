/**
 * Webhooks and integrations share one check of the URLs the server calls.
 *
 * A webhook is created through its HTTP route. An integration reaches the
 * network through safeFetch, the one door every adapter uses. Name resolution
 * and the network are the only things replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");
const dns = require("dns");
const https = require("https");
const { EventEmitter } = require("events");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-url-"));
process.env.API_KEY = "url-test-api-key-" + Date.now();
process.env.JWT_SECRET = "url-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;

jest.mock("../src/docker/client", () => ({ dockerAPI: jest.fn(async () => null) }));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const webhooks = require("../src/system/webhooks");
const { safeFetch } = require("../src/security/url-validator");

const database = db.init();
initJwt(database);
initUsers(database);
webhooks.init(database);

const app = express();
app.use(express.json());
app.use(require("../src/routes/auth"));
app.use(require("../src/routes/manage"));

const NAMES = {
  "hooks.example.com": [{ address: "93.184.216.34", family: 4 }],
  "internal-service": [{ address: "172.18.0.5", family: 4 }],
  "two-faced.example.com": [
    { address: "93.184.216.34", family: 4 },
    { address: "fd00::5", family: 6 },
  ],
};

const REFUSED = [
  ["private IPv4", "http://10.1.2.3/hook"],
  ["loopback written as a number", "http://2130706433/hook"],
  ["private IPv6", "http://[fd00::1]/hook"],
  ["link-local IPv6", "http://[fe80::1]/hook"],
  ["loopback mapped into IPv6", "http://[::ffff:127.0.0.1]/hook"],
  ["shared address space", "http://100.64.0.7/hook"],
  ["loopback in the old IPv4-compatible form", "http://[::127.0.0.1]/hook"],
  ["loopback through a 6to4 address", "http://[2002:7f00:1::]/hook"],
  ["the metadata address through NAT64", "http://[64:ff9b::a9fe:a9fe]/hook"],
  ["site-local IPv6", "http://[fec0::1]/hook"],
  ["the benchmark range", "http://198.18.0.1/hook"],
  ["a name that resolves to a private address", "http://internal-service/hook"],
  ["a name with one private address among several", "https://two-faced.example.com/hook"],
  ["a name that does not resolve", "https://nowhere.invalid/hook"],
  ["another protocol", "ftp://hooks.example.com/hook"],
];
const ACCEPTED = [
  ["a public address", "https://93.184.216.34/hook"],
  ["a name that resolves to a public address", "https://hooks.example.com/hook"],
];

let token;
let fetchSpy;

beforeAll(async () => {
  createUser("admin@example.test", "admin-password-1", "admin");
  const res = await request(app)
    .post("/auth/login")
    .send({ email: "admin@example.test", password: "admin-password-1" });
  token = res.body.accessToken;
}, 60000);

beforeEach(() => {
  jest.spyOn(dns.promises, "lookup").mockImplementation(async (name) => {
    if (!NAMES[name]) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: "ENOTFOUND" });
    return NAMES[name];
  });
  fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, status: 200 });
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => {
  require("../src/auth/jwt").stopCleanup();
  require("../src/auth/middleware").stopLockoutCleanup();
  database.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function createWebhook(url) {
  return request(app).post("/api/webhooks").set("Authorization", `Bearer ${token}`).send({ name: "hook", url });
}

describe("a webhook", () => {
  test.each(REFUSED)("is refused for %s", async (_label, url) => {
    const res = await createWebhook(url);

    expect(res.status).toBe(400);
    expect(webhooks.listWebhooks()).toEqual([]);
  });

  test.each(ACCEPTED)("is accepted for %s", async (_label, url) => {
    const res = await createWebhook(url);

    expect(res.status).toBe(201);
    webhooks.deleteWebhook(res.body.id);
  });
});

describe("an integration call", () => {
  test.each(REFUSED)("is refused for %s", async (_label, url) => {
    await expect(safeFetch(url)).rejects.toThrow("SSRF blocked");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test.each(ACCEPTED)("goes out for %s", async (_label, url) => {
    await safeFetch(url);

    expect(fetchSpy).toHaveBeenCalledWith(url, { redirect: "error" });
  });

  test("does not follow a redirect, which could lead inside", async () => {
    await safeFetch("https://hooks.example.com/metrics", { headers: { a: "b" } });

    expect(fetchSpy).toHaveBeenCalledWith("https://hooks.example.com/metrics", {
      headers: { a: "b" },
      redirect: "error",
    });
  });
});

describe("a stored webhook", () => {
  /** Stands in for the outgoing request and answers 200. */
  function answeringRequest() {
    return jest.spyOn(https, "request").mockImplementation((_options, onResponse) => {
      const req = new EventEmitter();
      req.write = () => {};
      req.end = () => {
        const res = new EventEmitter();
        res.resume = () => {};
        onResponse(res);
        res.emit("end");
      };
      return req;
    });
  }

  test("is sent while its name is public, and not once the name points inside", async () => {
    const created = await createWebhook("https://hooks.example.com/hook");
    expect(created.status).toBe(201);
    const outgoing = answeringRequest();

    await webhooks.fireWebhooks("container.down", { name: "db" });
    expect(outgoing).toHaveBeenCalledTimes(1);

    dns.promises.lookup.mockResolvedValue([{ address: "10.0.0.8", family: 4 }]);
    await webhooks.fireWebhooks("container.down", { name: "db" });
    expect(outgoing).toHaveBeenCalledTimes(1);

    webhooks.deleteWebhook(created.body.id);
  });
});
