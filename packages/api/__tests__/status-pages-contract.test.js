/**
 * The request and response shapes of the status pages extension that the app's
 * form uses. The app's screen tests
 * (packages/app/src/__tests__/screens/status-pages.screen.test.tsx) render from
 * these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-pro/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const statusPages = require("../extensions/cockpit-pro/status-pages/routes");

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  statusPages.init({ db });
  app = express();
  app.use(express.json());
  app.use(statusPages.router);
});

afterAll(() => db.close());

test("the address comes from the name, whatever slug is sent", async () => {
  const res = await request(app).post("/").send({ name: "Public Services", slug: "chosen" });

  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ id: expect.any(String), slug: "public-services" });
  const second = await request(app).post("/").send({ name: "Public Services" });
  expect(second.body.slug).toBe(`public-services-${second.body.id.slice(0, 8)}`);
});

test("a renamed page moves, and null clears a field", async () => {
  const { id } = (await request(app).post("/").send({ name: "Before", description: "Old", custom_domain: "s.example.test" })).body;

  const res = await request(app).put(`/${id}`).send({ name: "After", description: null, custom_domain: null });

  expect(res.body).toMatchObject({ slug: "after" });
  expect((await request(app).get(`/${id}`)).body).toMatchObject({ slug: "after", description: null, custom_domain: null, is_public: 1 });
});
