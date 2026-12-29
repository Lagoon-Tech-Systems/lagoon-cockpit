/**
 * /metrics answers only a caller that holds the metrics token.
 *
 * The route reads METRICS_TOKEN when the module loads, so each case loads the
 * real route module again with its own environment. The Docker socket is the
 * only thing replaced.
 */
const request = require("supertest");
const express = require("express");

process.env.API_KEY = "metrics-test-api-key-" + Date.now();
process.env.JWT_SECRET = "metrics-test-jwt-secret-" + Date.now();

jest.mock("../src/docker/client", () => ({ dockerAPI: jest.fn(async () => []) }));

function appWith(metricsToken) {
  if (metricsToken === undefined) delete process.env.METRICS_TOKEN;
  else process.env.METRICS_TOKEN = metricsToken;
  let router;
  jest.isolateModules(() => {
    router = require("../src/routes/system");
  });
  const app = express();
  app.use(router);
  return app;
}

afterAll(() => {
  delete process.env.METRICS_TOKEN;
});

test.each([
  ["not set", undefined],
  ["empty", ""],
])("with the token %s, the route refuses everyone", async (_label, value) => {
  const app = appWith(value);

  const bare = await request(app).get("/metrics");
  const guess = await request(app).get("/metrics").set("Authorization", "Bearer ");

  expect(bare.status).toBe(401);
  expect(guess.status).toBe(401);
  expect(bare.text).not.toContain("cockpit_cpu_percent");
});

test("with the token set, the route asks for it", async () => {
  const app = appWith("metrics-test-token");

  const bare = await request(app).get("/metrics");
  const wrong = await request(app).get("/metrics").set("Authorization", "Bearer wrong-token-of-same-len");
  const right = await request(app).get("/metrics").set("Authorization", "Bearer metrics-test-token");

  expect(bare.status).toBe(401);
  expect(wrong.status).toBe(401);
  expect(right.status).toBe(200);
  expect(right.text).toContain("cockpit_cpu_percent");
});
