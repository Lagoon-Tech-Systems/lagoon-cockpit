/**
 * The response shapes of the SLA extension that the app's SLA screens read.
 * The app's screen tests (packages/app/src/__tests__/screens/sla.screen.test.tsx)
 * render from these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// The role helper re-exports a file that is not part of this repository.
jest.mock("../extensions/cockpit-pro/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const sla = require("../extensions/cockpit-pro/sla/routes");

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  sla.init({ db });
  app = express();
  app.use(express.json());
  app.use(sla.router);
});

afterAll(() => db.close());

async function createDefinition(body) {
  const res = await request(app).post("/definitions").send(body);
  expect(res.status).toBe(201);
  return res.body.definition;
}

test("a definition is created with monitor_ids as an array", async () => {
  const definition = await createDefinition({
    name: "API uptime",
    description: "Public API",
    target_uptime: 99.9,
    period_type: "monthly",
    monitor_ids: ["m1", "m2"],
  });

  expect(definition).toMatchObject({
    name: "API uptime",
    description: "Public API",
    target_uptime: 99.9,
    period_type: "monthly",
    monitor_ids: ["m1", "m2"],
  });
});

test("the list carries definitions only, with no period figures", async () => {
  const definition = await createDefinition({ name: "Listed", target_uptime: 99.9 });

  const res = await request(app).get("/definitions");
  const listed = res.body.definitions.find((d) => d.id === definition.id);

  expect(Object.keys(listed).sort()).toEqual(
    ["created_at", "description", "id", "monitor_ids", "name", "period_type", "target_uptime", "updated_at"],
  );
});

test("the detail wraps the definition and carries the current period", async () => {
  const definition = await createDefinition({ name: "Detailed", target_uptime: 99.9, monitor_ids: ["m1"] });

  const res = await request(app).get(`/definitions/${definition.id}`);

  expect(res.body.definition).toMatchObject({ id: definition.id, name: "Detailed", monitor_ids: ["m1"] });
  expect(res.body.current_period).toMatchObject({
    sla_id: definition.id,
    period_start: expect.any(String),
    period_end: expect.any(String),
    total_minutes: expect.any(Number),
    downtime_minutes: 0,
    uptime_percentage: 100,
    error_budget_minutes: expect.any(Number),
    error_budget_remaining: expect.any(Number),
    breached: 0,
  });
});

test("the budget gives minutes under total_budget, used and remaining", async () => {
  const definition = await createDefinition({ name: "Budgeted", target_uptime: 99.9 });

  const res = await request(app).get(`/definitions/${definition.id}/budget`);

  expect(res.body).toEqual({
    total_budget_minutes: expect.any(Number),
    used_minutes: 0,
    remaining_minutes: res.body.total_budget_minutes,
    remaining_percentage: 100,
    is_breached: false,
    burn_rate: 0,
  });
});

test("a breach carries breached_at, downtime_minutes and the two uptime figures", async () => {
  const definition = await createDefinition({ name: "Breached", target_uptime: 99.9 });
  const period = (await request(app).get(`/definitions/${definition.id}`)).body.current_period;
  db.prepare(
    `INSERT INTO ext_cockpit_pro_sla_breaches (id, sla_id, period_id, downtime_minutes, target_uptime, actual_uptime)
     VALUES ('b1', ?, ?, 90, 99.9, 99.2)`,
  ).run(definition.id, period.id);

  const res = await request(app).get(`/definitions/${definition.id}/breaches`);

  expect(res.body.breaches[0]).toMatchObject({
    id: "b1",
    breached_at: expect.any(String),
    downtime_minutes: 90,
    target_uptime: 99.9,
    actual_uptime: 99.2,
  });
});
