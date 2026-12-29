/**
 * The request and response shapes of the ChatOps extension that the app's
 * screens use. The app's screen tests
 * (packages/app/src/__tests__/screens/chatops.screen.test.tsx) render from
 * these same shapes: change a field here and change it there.
 */
const express = require("express");
const request = require("supertest");
const Database = require("better-sqlite3");

// These tests pin the fields the routes read and answer with, not who may call them.
jest.mock("../extensions/cockpit-pro/helpers/auth", () => ({
  requireRole: () => (req, res, next) => next(),
}));

const chatops = require("../extensions/cockpit-pro/chatops/routes");

// A public address written as a number: the route checks the address before it
// sends, and a name would need a lookup.
const SLACK = { webhook_url: "https://93.184.216.34/T/B/x" };

let app;
let db;

beforeAll(() => {
  db = new Database(":memory:");
  chatops.init({ db });
  app = express();
  app.use(express.json());
  app.use(chatops.router);
  // The send to the chat platform is the only outside call.
  jest.spyOn(global, "fetch").mockResolvedValue({ ok: true });
});

afterAll(() => {
  jest.restoreAllMocks();
  db.close();
});

async function createChannel(body) {
  const res = await request(app)
    .post("/channels")
    .send({ platform: "slack", name: "Ops", config: SLACK, ...body });
  expect(res.status).toBe(201);
  return res.body;
}

test("a channel is read back flat, with the events it was created with", async () => {
  const { id } = await createChannel({ events: ["uptime.down", "uptime.up"], enabled: true });

  const res = await request(app).get(`/channels/${id}`);

  expect(res.body).toMatchObject({ id, name: "Ops", events: ["uptime.down", "uptime.up"], enabled: true });
  const listed = (await request(app).get("/channels")).body.channels.find((c) => c.id === id);
  expect(listed.events).toEqual(["uptime.down", "uptime.up"]);
});

test("events are read from `events` only", async () => {
  const { id } = await createChannel({ subscribed_events: ["uptime.down"] });

  expect((await request(app).get(`/channels/${id}`)).body.events).toEqual([]);
});

test("a message carries sent_at in UTC without a zone", async () => {
  const { id } = await createChannel({ events: ["test"] });
  await request(app).post(`/channels/${id}/test`).expect(200);

  const res = await request(app).get(`/channels/${id}/messages?limit=10`);

  expect(res.body.messages[0]).toMatchObject({
    channel_id: id,
    event_type: "test",
    status: "sent",
    error: null,
    sent_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/),
  });
  expect(res.body.messages[0]).not.toHaveProperty("created_at");
});
