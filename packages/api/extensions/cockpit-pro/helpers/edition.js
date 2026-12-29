// The edition check is the server's own, so the extension loads from this repository alone.
const { requireEdition } = require("../../../src/edition/middleware");

module.exports = { requireEdition };
