// The role check is the server's own, so the extension loads from this repository alone.
const { requireRole } = require("../../../src/auth/middleware");

module.exports = { requireRole };
