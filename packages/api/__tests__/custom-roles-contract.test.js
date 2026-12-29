/**
 * The request and response shapes of the custom roles extension that the app's
 * screens use. The app's screen tests
 * (packages/app/src/__tests__/screens/custom-roles.screen.test.tsx) render from
 * these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-enterprise/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const roles = require("../extensions/cockpit-enterprise/custom-roles/routes").create();

const PERMISSIONS = [
  { resource: "containers", actions: ["read", "execute"] },
  { resource: "sso", actions: ["create"] },
];

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  roles.init({ db });
  app = express();
  app.use(express.json());
  app.use(roles.router);
});

afterAll(() => db.close());

async function createRole(body) {
  const res = await request(app).post("/").send(body);
  expect(res.status).toBe(201);
  return res.body.id;
}

test("permissions are written as a list and read back grouped by resource", async () => {
  await request(app).post("/").send({ name: "Flat", permissions: ["containers_view"] }).expect(400);
  const id = await createRole({ name: "Operator", permissions: PERMISSIONS });

  const res = await request(app).get(`/${id}`);

  expect(res.body).toMatchObject({ name: "Operator", is_system: 0 });
  expect(Object.keys(res.body.permissions).sort()).toEqual(["containers", "sso"]);
  expect(res.body.permissions.containers.sort()).toEqual(["execute", "read"]);
  expect(res.body.permissions.sso).toEqual(["create"]);
});

test("the list counts permissions and sends neither them nor a user count", async () => {
  const id = await createRole({ name: "Counted", permissions: PERMISSIONS });

  const role = (await request(app).get("/")).body.roles.find((r) => r.id === id);

  expect(role).toMatchObject({ is_system: 0, permission_count: 3 });
  expect(role).not.toHaveProperty("permissions");
  expect(role).not.toHaveProperty("user_count");
});

test("a user is assigned by user_id, a string, and listed with it", async () => {
  const id = await createRole({ name: "Assigned" });
  await request(app).post(`/${id}/users`).send({ email: "a@example.test" }).expect(400);
  await request(app).post(`/${id}/users`).send({ user_id: "7" }).expect(201);

  const res = await request(app).get(`/${id}/users`);

  expect(res.body.users).toEqual([{ user_id: "7", assigned_by: "system", assigned_at: expect.any(String) }]);
});
