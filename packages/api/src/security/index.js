/**
 * Security module — aggregates all security middleware.
 * Import this single module to get the full security stack.
 */

const { securityHeaders } = require("./helmet");
const { globalLimiter, strictLimiter, createRateLimiter } = require("./rate-limiter");
const { validateBody } = require("./request-validator");
const { strictCors } = require("./cors-strict");
const { enhancedAudit } = require("./audit-enhanced");
const crypto = require("./crypto");

/**
 * Generate X-Request-ID middleware for request tracing.
 */
function requestId() {
  return (req, res, next) => {
    const id = req.headers["x-request-id"] || crypto.generateId();
    req.requestId = id;
    res.set("X-Request-ID", id);
    next();
  };
}

/**
 * HTTPS enforcement middleware (when FORCE_HTTPS=true).
 * Redirects HTTP → HTTPS and sets HSTS.
 */
function forceHttps() {
  const enabled = process.env.FORCE_HTTPS === "true";
  return (req, res, next) => {
    if (!enabled) return next();
    // Trust reverse proxy headers
    const proto = req.headers["x-forwarded-proto"] || req.protocol;
    if (proto !== "https") {
      return res.redirect(301, `https://${req.headers.host}${req.url}`);
    }
    next();
  };
}

/**
 * How many proxies sit in front of the API (TRUST_PROXY, default 0).
 * With 0 the caller's address is the socket's, and a forwarded-address header
 * is ignored: a caller could otherwise pick its own address for the limits.
 */
function trustProxy() {
  const raw = process.env.TRUST_PROXY || "0";
  if (!/^\d+$/.test(raw)) {
    throw new Error(`TRUST_PROXY must be the number of proxies in front of the API, got "${raw}"`);
  }
  return parseInt(raw, 10);
}

module.exports = {
  trustProxy,
  securityHeaders,
  globalLimiter,
  strictLimiter,
  createRateLimiter,
  validateBody,
  strictCors,
  enhancedAudit,
  requestId,
  forceHttps,
  crypto,
};
