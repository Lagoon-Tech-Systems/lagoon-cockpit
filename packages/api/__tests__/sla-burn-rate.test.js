/**
 * burn_rate is a multiple: the share of failed checks over the share the target allows.
 * 1 means the error budget runs out exactly at the end of the period.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// No sign-in in this test: every role passes.
jest.mock("../extensions/cockpit-pro/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const sla = require("../extensions/cockpit-pro/sla/routes");

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  // The columns of the uptime module's table that the SLA module reads.
  db.exec(`
    CREATE TABLE ext_cockpit_pro_uptime_checks (
      monitor_id TEXT NOT NULL,
      status TEXT NOT NULL,
      checked_at DATETIME DEFAULT (datetime('now'))
    )
  `);
  sla.init({ db });
  app = express();
  app.use(express.json());
  app.use(sla.router);
});

afterAll(() => db.close());

async function definitionWithChecks(monitorId, targetUptime, total, down, periodType = "yearly") {
  const created = await request(app)
    .post("/definitions")
    .send({ name: monitorId, target_uptime: targetUptime, period_type: periodType, monitor_ids: [monitorId] });
  expect(created.status).toBe(201);

  const insert = db.prepare("INSERT INTO ext_cockpit_pro_uptime_checks (monitor_id, status) VALUES (?, ?)");
  for (let i = 0; i < total; i++) insert.run(monitorId, i < down ? "down" : "up");

  return created.body.definition.id;
}

test("ten times the allowed share of failed checks is a burn rate of 10, whatever the day", async () => {
  const id = await definitionWithChecks("ten-times", 99.9, 1000, 10);

  const recalculated = await request(app).post(`/definitions/${id}/recalculate`);
  expect(recalculated.body.burn_rate).toBe(10);

  const budget = await request(app).get(`/definitions/${id}/budget`);
  expect(budget.body.burn_rate).toBe(10);
});

test("half the allowed share of failed checks is a burn rate of 0.5", async () => {
  const id = await definitionWithChecks("half", 99, 1000, 5);

  const recalculated = await request(app).post(`/definitions/${id}/recalculate`);

  expect(recalculated.body.burn_rate).toBe(0.5);
});

test("a very high target with no failed check is a burn rate of 0, not rounding noise", async () => {
  const id = await definitionWithChecks("five-nines", 99.999, 1000, 0, "monthly");

  const recalculated = await request(app).post(`/definitions/${id}/recalculate`);

  expect(recalculated.body.burn_rate).toBe(0);
});
