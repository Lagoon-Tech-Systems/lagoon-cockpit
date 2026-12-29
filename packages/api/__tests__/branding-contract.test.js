/**
 * The response shapes of the branding extension that the app's screens read.
 * The app's screen tests
 * (packages/app/src/__tests__/screens/branding.screen.test.tsx) render from
 * these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-enterprise/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const branding = require("../extensions/cockpit-enterprise/white-label/routes").create();

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  branding.init({ db });
  app = express();
  app.use(express.json());
  app.use(branding.router);
});

afterAll(() => db.close());

async function createBrand(body) {
  const res = await request(app).post("/").send(body);
  expect(res.status).toBe(201);
  return res.body.id;
}

test("the list wraps the themes in brands and marks the active one with is_active", async () => {
  const first = await createBrand({ name: "First", primary_color: "#112233" });
  const second = await createBrand({ name: "Second" });
  await request(app).put(`/${second}/activate`).expect(200);

  const res = await request(app).get("/");

  expect(res.body.brands.find((b) => b.id === first)).toMatchObject({
    name: "First",
    primary_color: "#112233",
    is_active: 0,
  });
  expect(res.body.brands.find((b) => b.id === second)).toMatchObject({ name: "Second", is_active: 1 });
});

test("the detail is the theme itself, with is_active", async () => {
  const id = await createBrand({ name: "Detailed" });
  await request(app).put(`/${id}/activate`).expect(200);

  const res = await request(app).get(`/${id}`);

  expect(res.body).toMatchObject({ id, name: "Detailed", is_active: 1 });
  expect(res.body).not.toHaveProperty("active");
});
