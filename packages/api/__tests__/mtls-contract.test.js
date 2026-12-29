/**
 * The request and response shapes of the mTLS extension that the app's screens
 * use. The app's screen tests
 * (packages/app/src/__tests__/screens/mtls.screen.test.tsx) render from these
 * same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-enterprise/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const mtls = require("../extensions/cockpit-enterprise/mtls/routes").create();

const pem = (body) => `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  mtls.init({ db });
  app = express();
  app.use(express.json());
  app.use(mtls.router);
});

afterAll(() => db.close());

test("an agent is enrolled by hostname and certificate", async () => {
  await request(app).post("/agents").send({ name: "worker", certificate: pem("bmFtZQ==") }).expect(400);

  const res = await request(app).post("/agents").send({ hostname: "worker-01", certificate: pem("b25l") });

  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ hostname: "worker-01", fingerprint: expect.any(String), enabled: true });
});

test("an agent is read with hostname, cert_fingerprint and last_seen_at, and no status", async () => {
  const { id } = (await request(app).post("/agents").send({ hostname: "worker-02", certificate: pem("dHdv") })).body;

  const agent = (await request(app).get(`/agents/${id}`)).body;
  const listed = (await request(app).get("/agents")).body.agents.find((a) => a.id === id);

  for (const read of [agent, listed]) {
    expect(read).toMatchObject({
      hostname: "worker-02",
      cert_fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      enabled: 1,
      last_seen_at: null,
    });
    expect(read).not.toHaveProperty("name");
    expect(read).not.toHaveProperty("status");
  }

  await request(app).put(`/agents/${id}/toggle`).expect(200, { id, enabled: false });
});

test("an authority is listed with name and subject, and no issuer or expiry", async () => {
  await request(app).post("/ca").send({ name: "Root", certificate: pem("Y2E=") }).expect(201);

  const [ca] = (await request(app).get("/ca")).body.cas;

  expect(Object.keys(ca).sort()).toEqual(
    ["created_at", "created_by", "enabled", "fingerprint", "id", "name", "subject"],
  );
});
