/**
 * Every route that is restricted to a role refuses the other roles.
 *
 * The app is built from the real route modules on a temporary SQLite
 * database. The three users (admin, operator, viewer) are created and logged
 * in through the HTTP routes, so the tokens are the ones a client would hold.
 * The Docker socket is the only thing replaced.
 */
const request = require("supertest");
const path = require("path");
const fs = require("fs");
const os = require("os");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-roles-"));
process.env.API_KEY = "role-test-api-key-" + Date.now();
process.env.JWT_SECRET = "role-test-jwt-secret-" + Date.now();
process.env.AUTH_MODE = "users";
process.env.DATA_DIR = tmpDir;
process.env.SERVER_NAME = "Role Test Server";

jest.mock("../src/docker/client", () => ({
  dockerAPI: jest.fn(async () => null),
}));

const express = require("express");
const db = require("../src/db/sqlite");
const { initJwt } = require("../src/auth/jwt");
const { init: initUsers, createUser } = require("../src/auth/users");
const { dockerAPI } = require("../src/docker/client");

const database = db.init();
initJwt(database);
initUsers(database);

const routers = [
  require("../src/routes/auth"),
  require("../src/routes/containers"),
  require("../src/routes/stacks"),
  require("../src/routes/system"),
  require("../src/routes/manage"),
  require("../src/routes/docker"),
  require("../src/routes/integrations"),
];

const app = express();
app.use(express.json());
for (const router of routers) app.use(router);

// Each restricted route, with the roles it lets in. A new restricted route
// belongs here: the first test below fails until it is listed.
const ADMIN = ["admin"];
const ADMIN_OPERATOR = ["admin", "operator"];
const RESTRICTED = [
  ["GET", "/auth/users", ADMIN],
  ["POST", "/auth/users", ADMIN],
  ["DELETE", "/auth/users/:id", ADMIN],
  ["PUT", "/auth/users/:id/role", ADMIN],

  ["POST", "/api/containers/:id/start", ADMIN_OPERATOR],
  ["POST", "/api/containers/:id/stop", ADMIN_OPERATOR],
  ["POST", "/api/containers/:id/restart", ADMIN_OPERATOR],
  ["POST", "/api/containers/bulk", ADMIN_OPERATOR],
  ["POST", "/api/containers/:id/exec", ADMIN],
  ["POST", "/api/containers/:id/rebuild", ADMIN],

  ["POST", "/api/stacks/:name/start", ADMIN],
  ["POST", "/api/stacks/:name/stop", ADMIN],
  ["POST", "/api/stacks/:name/restart", ADMIN],

  ["POST", "/api/system/prune", ADMIN],

  ["POST", "/api/alerts/rules", ADMIN],
  ["DELETE", "/api/alerts/rules/:id", ADMIN],
  ["PUT", "/api/alerts/rules/:id/toggle", ADMIN],
  ["GET", "/api/webhooks", ADMIN],
  ["POST", "/api/webhooks", ADMIN],
  ["DELETE", "/api/webhooks/:id", ADMIN],
  ["POST", "/api/schedules", ADMIN],
  ["DELETE", "/api/schedules/:id", ADMIN],
  ["PUT", "/api/schedules/:id/toggle", ADMIN],
  ["POST", "/api/maintenance", ADMIN],
  ["GET", "/api/audit", ADMIN],

  ["DELETE", "/api/volumes/:name", ADMIN],
  ["DELETE", "/api/images/:id", ADMIN],
  ["POST", "/api/images/prune", ADMIN],

  ["POST", "/api/integrations", ADMIN],
  ["PUT", "/api/integrations/:id", ADMIN],
  ["DELETE", "/api/integrations/:id", ADMIN],
  ["POST", "/api/integrations/:id/test", ADMIN],
  ["POST", "/api/integrations/:id/poll", ADMIN],
];

const ROLES = ["admin", "operator", "viewer"];
const SETUP_LIMIT_MS = 60000;
const REFUSAL = "Insufficient permissions";

/** The routes whose handler chain holds a role check, read from the routers themselves. */
function routesWithARoleCheck() {
  const found = [];
  for (const router of routers) {
    for (const layer of router.stack) {
      if (!layer.route) continue;
      const guarded = layer.route.stack.some((handler) => handler.handle.toString().includes(REFUSAL));
      if (!guarded) continue;
      for (const method of Object.keys(layer.route.methods)) {
        found.push(`${method.toUpperCase()} ${layer.route.path}`);
      }
    }
  }
  return found.sort();
}

/** A request path for a route pattern: every parameter gets a harmless value. */
function concrete(routePath) {
  return routePath.replace(/:[A-Za-z]+/g, "1");
}

const tokens = {};

async function login(role) {
  const res = await request(app)
    .post("/auth/login")
    .send({ email: `${role}@example.test`, password: `${role}-password-1` });
  if (res.status !== 200) throw new Error(`login as ${role} answered ${res.status}`);
  return res.body.accessToken;
}

function send(method, routePath, role) {
  const agent = request(app);
  const call = agent[method.toLowerCase()].bind(agent);
  return call(concrete(routePath)).set("Authorization", `Bearer ${tokens[role]}`).send({});
}

beforeAll(async () => {
  // The first admin exists before anyone can log in, as at first start.
  createUser("admin@example.test", "admin-password-1", "admin");
  tokens.admin = await login("admin");
  for (const role of ["operator", "viewer"]) {
    const created = await request(app)
      .post("/auth/users")
      .set("Authorization", `Bearer ${tokens.admin}`)
      .send({ email: `${role}@example.test`, password: `${role}-password-1`, role });
    if (created.status !== 201) throw new Error(`creating the ${role} answered ${created.status}`);
    tokens[role] = await login(role);
  }
  // Three password hashes and three logins: about three seconds on a quiet
  // machine and more on a busy one, so the default limit of five is too short.
}, SETUP_LIMIT_MS);

afterAll(() => {
  const { stopCleanup } = require("../src/auth/jwt");
  const { stopLockoutCleanup } = require("../src/auth/middleware");
  stopCleanup();
  stopLockoutCleanup();
  try {
    database.close();
  } catch {
    /* ignore */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("role-restricted routes", () => {
  test("the list in this file names every route that holds a role check", () => {
    const listed = RESTRICTED.map(([method, routePath]) => `${method} ${routePath}`).sort();
    expect(listed).toEqual(routesWithARoleCheck());
  });

  const refusals = RESTRICTED.flatMap(([method, routePath, allowed]) =>
    ROLES.filter((role) => !allowed.includes(role)).map((role) => [role, method, routePath]),
  );

  test.each(refusals)("the %s role is refused on %s %s", async (role, method, routePath) => {
    dockerAPI.mockClear();
    const res = await send(method, routePath, role);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: REFUSAL });
    // Refused before the handler: nothing reached the Docker socket.
    expect(dockerAPI).not.toHaveBeenCalled();
  });

  // The other side of the same check, so that a refusal above cannot come
  // from a token nobody accepts.
  test.each([
    ["GET", "/auth/users"],
    ["GET", "/api/audit"],
  ])("an admin is let in on %s %s", async (method, routePath) => {
    const res = await send(method, routePath, "admin");
    expect(res.status).toBe(200);
  });

  const operatorRoutes = RESTRICTED.filter(([, , allowed]) => allowed.includes("operator"));

  // The ids and the body are placeholders, so these end in 400: what matters
  // is that the role check let the operator through.
  test.each(operatorRoutes)("an operator is not refused on %s %s", async (method, routePath) => {
    const res = await send(method, routePath, "operator");
    expect(res.status).not.toBe(401);
    expect(res.body && res.body.error).not.toBe(REFUSAL);
  });

  test("without a token the answer is 401, not 403", async () => {
    const res = await request(app).get("/auth/users");
    expect(res.status).toBe(401);
  });
});
