/**
 * The grace period of an expired license: GET /api/edition must say how many
 * days are left, counted when the request arrives, not when the API started.
 */
const crypto = require("crypto");
const fs = require("fs");
const jwt = require("jsonwebtoken");

const DAY_MS = 24 * 60 * 60 * 1000;

// A throwaway key pair. The license module reads its public key from a bundled
// file; the test answers that one read with the throwaway public key.
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function signLicense(expSecondsFromNow) {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { edition: "pro", org: "test-org", sub: "test-customer", iat: now - 400 * 86400, exp: now + expSecondsFromNow },
    privateKey,
    { algorithm: "RS256", issuer: "lagoon-cockpit-licensing", audience: "lagoon-cockpit-api" },
  );
}

const { loadLicense, editionResponse } = require("../src/edition/license");

describe("license grace period", () => {
  const realReadFileSync = fs.readFileSync;

  beforeEach(() => {
    jest
      .spyOn(fs, "readFileSync")
      .mockImplementation((p, ...rest) =>
        String(p).endsWith("license-pubkey.pem") ? publicKey : realReadFileSync(p, ...rest),
      );
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.LICENSE_KEY;
  });

  test("a license that expired 3 days ago is in grace, with 11 days left", () => {
    process.env.LICENSE_KEY = signLicense(-3 * 86400);
    const edition = loadLicense();
    expect(edition.name).toBe("pro");
    expect(edition.graceMode).toBe(true);

    const body = editionResponse(edition, []);
    expect(body.graceMode).toBe(true);
    expect(body.graceDaysLeft).toBe(11);
  });

  test("the days left are counted at each request, not when the license was loaded", () => {
    process.env.LICENSE_KEY = signLicense(-3 * 86400);
    const edition = loadLicense();

    const fiveDaysLater = Date.now() + 5 * DAY_MS;
    expect(editionResponse(edition, [], fiveDaysLater).graceDaysLeft).toBe(6);
  });

  test("a valid license has no days left to report", () => {
    process.env.LICENSE_KEY = signLicense(30 * 86400);
    const edition = loadLicense();
    expect(edition.graceMode).toBe(false);

    const body = editionResponse(edition, [{ name: "cockpit-enterprise" }]);
    expect(body.graceDaysLeft).toBeNull();
    expect(body.edition).toBe("pro");
    expect(body.org).toBe("test-org");
    expect(body.extensions).toEqual(["cockpit-enterprise"]);
    expect(typeof body.expiresAt).toBe("string");
  });

  test("without a license key the answer is CE with no grace", () => {
    const body = editionResponse(loadLicense(), []);
    expect(body.edition).toBe("ce");
    expect(body.graceMode).toBe(false);
    expect(body.graceDaysLeft).toBeNull();
    expect(body.expiresAt).toBeNull();
  });
});
