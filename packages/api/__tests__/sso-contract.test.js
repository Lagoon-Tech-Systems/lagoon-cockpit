/**
 * The request and response shapes of the SSO extension that the app's screens
 * use. The app's screen tests
 * (packages/app/src/__tests__/screens/sso.screen.test.tsx) render from these
 * same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-enterprise/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const sso = require("../extensions/cockpit-enterprise/sso/routes").create();

const PROVIDER = {
  name: "Corp",
  entity_id: "https://idp.example.test/entity",
  sso_url: "https://idp.example.test/sso",
  certificate: "-----BEGIN CERTIFICATE-----\nb25l\n-----END CERTIFICATE-----",
};

let app;
let db;
let id;

beforeAll(async () => {
  db = new Database(":memory:");
  sso.init({ db });
  app = express();
  app.use(express.json());
  app.use(sso.router);
  id = (await request(app).post("/providers").send(PROVIDER).expect(201)).body.id;
});

afterAll(() => db.close());

test("a provider is SAML: entity ID, sign-on URL and certificate are required", async () => {
  await request(app)
    .post("/providers")
    .send({ name: "Open", type: "oidc", redirect_uri: "https://app.example.test/cb" })
    .expect(400);
});

test("a provider is read without a type, a certificate or a session count", async () => {
  const one = (await request(app).get(`/providers/${id}`)).body;
  const [listed] = (await request(app).get("/providers")).body.providers;

  for (const read of [one, listed]) {
    expect(read).toMatchObject({ id, name: "Corp", entity_id: PROVIDER.entity_id, enabled: 1 });
    for (const name of ["type", "certificate", "session_count", "redirect_uri"]) {
      expect(read).not.toHaveProperty(name);
    }
  }
  expect(one).toMatchObject({ binding: "HTTP-POST", attribute_mapping: "{}", auto_provision: 0, default_role: "viewer" });
});

test("an update needs the certificate again", async () => {
  const { certificate, ...rest } = PROVIDER;
  await request(app).put(`/providers/${id}`).send(rest).expect(400);
  await request(app).put(`/providers/${id}`).send({ ...rest, certificate }).expect(200);
});

test("the metadata is XML", async () => {
  const res = await request(app).get("/metadata");

  expect(res.type).toBe("application/xml");
});

test("a session carries its user, address and expiry", async () => {
  db.prepare(
    `INSERT INTO ext_cockpit_enterprise_sso_sessions (id, user_id, provider_id, name_id, ip_address, expires_at)
     VALUES ('s1', 'a@example.test', ?, 'a@example.test', '10.0.0.5', '2999-01-01T00:00:00.000Z')`
  ).run(id);

  const [session] = (await request(app).get("/sessions")).body.sessions;

  expect(Object.keys(session).sort()).toEqual(
    ["created_at", "expires_at", "id", "ip_address", "name_id", "provider_name", "user_id"],
  );
});
