/**
 * The request and response shapes of the IP allowlist extension that the app's
 * screens use. The app's screen tests
 * (packages/app/src/__tests__/screens/ip-allowlist.screen.test.tsx) render from
 * these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-enterprise/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const ipAllowlist = require("../extensions/cockpit-enterprise/ip-allowlist/routes").create();

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  ipAllowlist.init({ db });
  app = express();
  app.use(express.json());
  app.use(ipAllowlist.router);
});

afterAll(() => db.close());

async function createRule(body) {
  const res = await request(app).post("/rules").send(body);
  expect(res.status).toBe(201);
  return (await request(app).get(`/rules/${res.body.id}`)).body;
}

test("a new rule is enabled and stores no description", async () => {
  const rule = await createRule({ cidr: "10.0.0.0/8", label: "Office", description: "HQ", enabled: false });

  expect(rule).toMatchObject({ cidr: "10.0.0.0/8", label: "Office", enabled: 1, scope: "global" });
  expect(rule).not.toHaveProperty("description");
});

test("an update needs the range, replaces scope and expiry, and leaves enabled alone", async () => {
  const { id } = await createRule({ cidr: "10.1.0.0/16", scope: "user", scope_id: "7", expires_at: "2999-01-01" });

  await request(app).put(`/rules/${id}`).send({ label: "Lab", enabled: false }).expect(400);
  await request(app).put(`/rules/${id}`).send({ cidr: "10.1.0.0/16", label: "Lab", enabled: false }).expect(200);

  expect((await request(app).get(`/rules/${id}`)).body).toMatchObject({
    label: "Lab",
    enabled: 1,
    scope: "global",
    scope_id: null,
    expires_at: null,
  });
});
