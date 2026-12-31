/**
 * The response shapes of the uptime extension that the app's uptime screens read.
 * The app's screen tests (packages/app/src/__tests__/screens/uptime.screen.test.tsx)
 * render from these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// The role helper re-exports a file that is not part of this repository.
jest.mock("../extensions/cockpit-pro/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const uptime = require("../extensions/cockpit-pro/uptime/routes");

// A public address literal: the target check accepts it without a DNS lookup.
const TARGET = "http://203.0.113.10/health";

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  uptime.init({ db });
  app = express();
  app.use(express.json());
  app.use(uptime.router);
});

afterAll(() => {
  uptime.stop();
  db.close();
});

async function createMonitor(body) {
  const res = await request(app).post("/monitors").send(body);
  expect(res.status).toBe(201);
  return res.body.monitor;
}

test("a monitor is created from url, method, expected_status and timeout_ms", async () => {
  const monitor = await createMonitor({
    name: "Website",
    type: "http",
    url: TARGET,
    method: "HEAD",
    expected_status: 204,
    timeout_ms: 5000,
    interval_seconds: 300,
  });

  expect(monitor).toMatchObject({
    name: "Website",
    type: "http",
    url: TARGET,
    method: "HEAD",
    expected_status: 204,
    timeout_ms: 5000,
    interval_seconds: 300,
    enabled: 1,
  });
});

test("a tcp monitor takes host:port in url", async () => {
  const monitor = await createMonitor({ name: "Database", type: "tcp", url: "203.0.113.10:5432" });
  expect(monitor.url).toBe("203.0.113.10:5432");
});

test("the list gives each monitor its last check as flat last_* fields", async () => {
  const monitor = await createMonitor({ name: "Listed", url: TARGET });
  db.prepare(
    "INSERT INTO ext_cockpit_pro_uptime_checks (monitor_id, status, response_time_ms) VALUES (?, 'up', 120)",
  ).run(monitor.id);

  const res = await request(app).get("/monitors");
  const listed = res.body.monitors.find((m) => m.id === monitor.id);

  expect(listed).toMatchObject({ url: TARGET, enabled: 1, last_status: "up", last_response_time: 120 });
  expect(typeof listed.last_checked_at).toBe("string");
});

test("the detail wraps the monitor and carries stats by period", async () => {
  const monitor = await createMonitor({ name: "Detailed", url: TARGET });
  db.prepare(
    "INSERT INTO ext_cockpit_pro_uptime_checks (monitor_id, status, response_time_ms, error_message) VALUES (?, 'down', 80, 'refused')",
  ).run(monitor.id);

  const res = await request(app).get(`/monitors/${monitor.id}`);

  expect(res.body.monitor).toMatchObject({ id: monitor.id, url: TARGET, enabled: 1 });
  expect(res.body.recentChecks[0]).toMatchObject({ status: "down", response_time_ms: 80, error_message: "refused" });
  for (const period of ["24h", "7d", "30d"]) {
    expect(res.body.stats[period]).toEqual({
      uptime_percent: expect.any(Number),
      avg_response_time_ms: 80,
      total_checks: 1,
      total_downtime_seconds: 0,
    });
  }
});

test("pause and resume flip enabled", async () => {
  const monitor = await createMonitor({ name: "Paused", url: TARGET });

  await request(app).post(`/monitors/${monitor.id}/pause`);
  expect((await request(app).get(`/monitors/${monitor.id}`)).body.monitor.enabled).toBe(0);

  await request(app).post(`/monitors/${monitor.id}/resume`);
  expect((await request(app).get(`/monitors/${monitor.id}`)).body.monitor.enabled).toBe(1);
});

describe("targets that are not URLs", () => {
  const dns = require("dns");
  const net = require("net");

  beforeEach(() => {
    jest.spyOn(dns.promises, "lookup").mockResolvedValue([{ address: "203.0.113.20", family: 4 }]);
    jest.spyOn(dns.promises, "resolve").mockResolvedValue(["203.0.113.20"]);
  });

  afterEach(() => jest.restoreAllMocks());

  test("a tcp monitor takes a name and a port", async () => {
    const monitor = await createMonitor({ name: "Database by name", type: "tcp", url: "db.example.test:5432" });
    expect(monitor.url).toBe("db.example.test:5432");
  });

  // The name is resolved once: a second lookup at connect time could answer with another address.
  test("a tcp check connects to the address that was checked, on the port it was given", async () => {
    const monitor = await createMonitor({ name: "Database check", type: "tcp", url: "db.example.test:5432" });
    // The test's own request to the app also opens a socket: only the probe's call is replaced.
    const realConnect = net.Socket.prototype.connect;
    const connect = jest.spyOn(net.Socket.prototype, "connect").mockImplementation(function (...args) {
      if (typeof args[0] !== "number") return realConnect.apply(this, args);
      setImmediate(args[2]);
      return this;
    });

    const res = await request(app).post(`/monitors/${monitor.id}/check`);

    expect(connect).toHaveBeenCalledWith(5432, "203.0.113.20", expect.any(Function));
    expect(res.body.status).toBe("up");
  });

  test("a dns monitor takes a bare name", async () => {
    const monitor = await createMonitor({ name: "Zone", type: "dns", url: "example.test" });
    expect(monitor.url).toBe("example.test");

    const res = await request(app).post(`/monitors/${monitor.id}/check`);

    expect(dns.promises.resolve).toHaveBeenCalledWith("example.test");
    expect(res.body.status).toBe("up");
  });

  test("a tcp name that resolves inside is refused", async () => {
    dns.promises.lookup.mockResolvedValue([{ address: "10.0.0.5", family: 4 }]);

    const res = await request(app).post("/monitors").send({ name: "Inside", type: "tcp", url: "db.example.test:5432" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Target resolves to private IP");
  });

  test.each([
    ["tcp", "db.example.test"],
    ["http", "db.example.test:5432"],
    ["http", "example.test"],
    ["dns", "exa mple.test"],
  ])("a %s monitor refuses %s", async (type, url) => {
    const res = await request(app).post("/monitors").send({ name: "Wrong form", type, url });

    expect(res.status).toBe(400);
  });
});
