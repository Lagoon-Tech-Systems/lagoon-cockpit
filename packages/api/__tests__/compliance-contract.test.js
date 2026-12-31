/**
 * The request and response shapes of the compliance extension that the app's
 * screens use. The app's screen tests
 * (packages/app/src/__tests__/screens/compliance.screen.test.tsx) render from
 * these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-enterprise/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const compliance = require("../extensions/cockpit-enterprise/compliance/routes").create();

const UTC_NO_ZONE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/;

let app;
let db;
let entry;

beforeAll(async () => {
  db = new Database(":memory:");
  compliance.init({ db });
  app = express();
  app.use(express.json());
  // The log route records the signed-in user as the actor.
  app.use((req, res, next) => {
    req.user = { id: "u1", role: "admin" };
    next();
  });
  app.use(compliance.router);
  await request(app)
    .post("/logs")
    .send({ category: "security", severity: "warning", action: "user.login", detail: "From the office" })
    .expect(201);
  entry = (await request(app).get("/logs")).body.logs[0];
});

afterAll(() => db.close());

test("a log entry carries action, actor_id, detail, actor_ip and entry_hash", async () => {
  expect(entry).toMatchObject({
    id: expect.any(Number),
    action: "user.login",
    actor_id: "u1",
    detail: "From the office",
    actor_ip: expect.any(String),
    entry_hash: expect.any(String),
    metadata: "{}",
    timestamp: expect.stringMatching(UTC_NO_ZONE),
  });
  for (const name of ["event_type", "actor", "message", "source_ip", "chain_hash"]) {
    expect(entry).not.toHaveProperty(name);
  }

  const one = (await request(app).get(`/logs/${entry.id}`)).body;
  expect(one).toMatchObject({ action: "user.login", chain_valid: true });
});

test("the stats count total_entries and list severities", async () => {
  const res = await request(app).get("/stats");

  expect(res.body).toMatchObject({ total_entries: 1, last_24h: 1 });
  expect(res.body.by_severity).toEqual([{ severity: "warning", count: 1 }]);
});

test("the settings come wrapped in config, as strings", async () => {
  expect((await request(app).get("/config")).body.config).toMatchObject({ retention_days: "365" });

  await request(app).put("/config").send({ retention_days: 90 }).expect(200);

  expect((await request(app).get("/config")).body.config.retention_days).toBe("90");
});

test("the chain check answers with verified", async () => {
  const res = await request(app).post("/verify-chain").set("Content-Type", "application/json").send("{}");

  expect(res.body).toMatchObject({ verified: true, entries_checked: 1 });
  expect(res.body).not.toHaveProperty("valid");
});
