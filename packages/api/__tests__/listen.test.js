const express = require("express");

// Where the HTTP server listens: PORT as before, and an optional BIND_ADDRESS.
describe("listen address", () => {
  let server;

  afterEach(async () => {
    if (server && server.listening) await new Promise((resolve) => server.close(resolve));
    server = undefined;
  });

  function start(env) {
    const { startServer } = require("../src/listen");
    return new Promise((resolve, reject) => {
      server = startServer(express(), env, () => resolve(server.address()));
      server.on("error", reject);
    });
  }

  test("BIND_ADDRESS=127.0.0.1 binds the loopback address only", async () => {
    const address = await start({ PORT: "0", BIND_ADDRESS: "127.0.0.1" });
    expect(address.address).toBe("127.0.0.1");
    expect(address.family).toBe("IPv4");
  });

  // No socket is opened for this case: with no host, Node listens on every
  // interface, and a test should not do that on the machine it runs on.
  test("without BIND_ADDRESS no host is given, so every interface is used as before", () => {
    const { listenAddress } = require("../src/listen");
    expect(listenAddress({ PORT: "3000" })).toEqual({ port: 3000 });
    expect(listenAddress({ PORT: "3000" })).not.toHaveProperty("host");
  });

  test("an empty BIND_ADDRESS counts as not set", () => {
    const { listenAddress } = require("../src/listen");
    expect(listenAddress({ PORT: "3000", BIND_ADDRESS: "  " })).toEqual({ port: 3000 });
  });

  test("the port defaults to 3000", () => {
    const { listenAddress } = require("../src/listen");
    expect(listenAddress({})).toEqual({ port: 3000 });
  });

  test("an IPv6 address is accepted", () => {
    const { listenAddress } = require("../src/listen");
    expect(listenAddress({ PORT: "8080", BIND_ADDRESS: "::1" })).toEqual({ port: 8080, host: "::1" });
  });

  test("a BIND_ADDRESS that is not an IP address stops the start, and says which setting", () => {
    const { listenAddress } = require("../src/listen");
    expect(() => listenAddress({ BIND_ADDRESS: "localhost" })).toThrow(/BIND_ADDRESS/);
    expect(() => listenAddress({ BIND_ADDRESS: "127.0.0.1:3000" })).toThrow(/BIND_ADDRESS/);
  });
});
