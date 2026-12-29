/**
 * The request and response shapes of the encryption extension that the app's
 * screen uses. The app's screen tests
 * (packages/app/src/__tests__/screens/encryption.screen.test.tsx) render from
 * these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-enterprise/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const encryption = require("../extensions/cockpit-enterprise/encryption/routes").create();

const UTC_NO_ZONE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  encryption.init({ db });
  app = express();
  app.use(express.json());
  app.use(encryption.router);
});

afterAll(() => db.close());

test("there is no automatic rotation setting", async () => {
  await request(app).put("/config").send({ auto_rotate: true }).expect(400);

  const res = await request(app).get("/config");

  expect(res.body.config).not.toHaveProperty("auto_rotate");
});

test("the status says whether the database is encrypted, with no key id or next rotation", async () => {
  const res = await request(app).get("/status");

  expect(res.body).toMatchObject({
    enabled: false,
    sqlcipher_available: false,
    algorithm: "aes-256-cbc",
    last_rotation: null,
  });
  expect(res.body).not.toHaveProperty("key_id");
  expect(res.body).not.toHaveProperty("next_rotation");
});

test("a queued rotation is listed with its state and start time", async () => {
  await request(app).post("/rotate-key").set("Content-Type", "application/json").send("{}").expect(202);

  const [rotation] = (await request(app).get("/rotations")).body.rotations;
  const status = (await request(app).get("/status")).body;

  expect(rotation).toMatchObject({
    status: "pending",
    algorithm: "aes-256-cbc",
    initiated_by: "system",
    started_at: expect.stringMatching(UTC_NO_ZONE),
    completed_at: null,
    notes: null,
  });
  expect(status.last_rotation).toEqual(rotation);
});
