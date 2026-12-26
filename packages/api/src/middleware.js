const os = require("os");
const { inspectContainer } = require("./docker/containers");

const SELF_HOSTNAME = os.hostname();

// ── Input Validation Patterns ────────────────────────────
const CONTAINER_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const STACK_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/;
const VOLUME_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const IMAGE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.:/@-]{0,255}$/;

function validateContainerId(req, res, next) {
  if (!CONTAINER_ID_RE.test(req.params.id)) {
    return res.status(400).json({ error: "Invalid container ID" });
  }
  next();
}

function validateStackName(req, res, next) {
  if (!STACK_NAME_RE.test(req.params.name)) {
    return res.status(400).json({ error: "Invalid stack name" });
  }
  next();
}

function validateVolumeName(req, res, next) {
  if (!VOLUME_NAME_RE.test(req.params.name)) {
    return res.status(400).json({ error: "Invalid volume name" });
  }
  next();
}

function validateImageId(req, res, next) {
  if (!IMAGE_ID_RE.test(req.params.id) || req.params.id.includes("..")) {
    return res.status(400).json({ error: "Invalid image ID" });
  }
  next();
}

/**
 * True when the id names the container this API runs in. A client can send
 * the full id, a short id or the name, so Docker resolves it: the container it
 * finds carries its hostname, and ours is the one we run under.
 */
async function isSelfContainer(id) {
  if (id === SELF_HOSTNAME) return true;
  try {
    const info = await inspectContainer(id);
    return info?.Config?.Hostname === SELF_HOSTNAME;
  } catch (err) {
    if (err.statusCode === 404) return false;
    throw err;
  }
}

async function blockSelfAction(req, res, next) {
  if (await isSelfContainer(req.params.id)) {
    return res.status(403).json({ error: "Cannot perform this action on the Cockpit API container" });
  }
  next();
}

function safeError(err, defaultMsg = "Internal server error") {
  console.error(`[API] ${defaultMsg}:`, err.message);
  return err.statusCode === 404 ? "Not found" : defaultMsg;
}

module.exports = {
  SELF_HOSTNAME,
  CONTAINER_ID_RE,
  STACK_NAME_RE,
  VOLUME_NAME_RE,
  IMAGE_ID_RE,
  validateContainerId,
  validateStackName,
  validateVolumeName,
  validateImageId,
  isSelfContainer,
  blockSelfAction,
  safeError,
};
