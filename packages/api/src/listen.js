const net = require("net");

/**
 * Where the HTTP server listens.
 *
 * PORT is the port (default 3000). BIND_ADDRESS is optional: when it is not
 * set the server listens on every interface, which is what the container
 * needs, since the published port decides who can reach it. Set it to an IP
 * address (for example 127.0.0.1) to bind that address only, when the agent
 * runs directly on a machine.
 *
 * A BIND_ADDRESS that is not an IP address throws, so a mistake stops the
 * start and never falls back to every interface.
 */
function listenAddress(env = process.env) {
  const port = parseInt(env.PORT || "3000", 10);
  const host = (env.BIND_ADDRESS || "").trim();
  if (!host) return { port };
  if (net.isIP(host) === 0) {
    throw new Error(`BIND_ADDRESS must be an IP address (for example 127.0.0.1), got "${host}"`);
  }
  return { port, host };
}

/** Starts `app` on the address the environment asks for. Returns the server. */
function startServer(app, env = process.env, onListening) {
  return app.listen(listenAddress(env), onListening);
}

module.exports = { listenAddress, startServer };
