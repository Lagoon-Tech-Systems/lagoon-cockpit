const { URL } = require("url");
const dns = require("dns");
const net = require("net");

/**
 * SSRF protection: the one check of every URL the server calls on a user's
 * word (webhooks, integrations). It refuses private, loopback, link-local and
 * shared address space in IPv4 and IPv6, and resolves a name the way the
 * request itself will, so a name that points inside is refused too.
 */

const blocked = new net.BlockList();
for (const [subnet, prefix] of [
  ["0.0.0.0", 8], // this network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // shared address space (carrier NAT, overlay networks)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12], // private
  ["192.168.0.0", 16], // private
]) {
  blocked.addSubnet(subnet, prefix, "ipv4");
}
for (const [subnet, prefix] of [
  ["::", 127], // unspecified and loopback
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
]) {
  blocked.addSubnet(subnet, prefix, "ipv6");
}

/** True for an address the server must not call. An IPv4 address mapped into IPv6 is judged as IPv4. */
function isPrivateIp(ip) {
  return blocked.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
}

/**
 * Validate a URL for safe server-side fetching.
 * @param {string} urlStr - URL to validate
 * @returns {Promise<{ safe: boolean, error?: string }>}
 */
async function validateFetchUrl(urlStr) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { safe: false, error: "Invalid URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { safe: false, error: `Blocked protocol: ${parsed.protocol}` };
  }

  // The parser has already turned forms like 2130706433 or 0x7f.1 into dotted IPv4.
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");

  if (net.isIP(hostname)) {
    return isPrivateIp(hostname) ? { safe: false, error: "Blocked: private/internal IP address" } : { safe: true };
  }

  let addresses;
  try {
    addresses = await dns.promises.lookup(hostname, { all: true });
  } catch {
    return { safe: false, error: `DNS resolution failed for ${hostname}` };
  }
  const inside = addresses.find((a) => isPrivateIp(a.address));
  if (inside) {
    return { safe: false, error: `Blocked: ${hostname} resolves to private IP ${inside.address}` };
  }
  return { safe: true };
}

/**
 * Safe fetch wrapper — validates URL before making the request.
 * Drop-in replacement for fetch() with SSRF protection.
 */
async function safeFetch(urlStr, options = {}) {
  const result = await validateFetchUrl(urlStr);
  if (!result.safe) {
    throw new Error(`SSRF blocked: ${result.error}`);
  }
  return fetch(urlStr, options);
}

module.exports = { validateFetchUrl, safeFetch, isPrivateIp };
