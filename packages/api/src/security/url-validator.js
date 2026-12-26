const { URL } = require("url");
const dns = require("dns");
const net = require("net");

/**
 * SSRF protection: the check of the URLs that webhooks and integrations
 * call. It refuses private, loopback, link-local and shared address space in
 * IPv4 and IPv6, and resolves a name the way the request itself will, so a
 * name that points inside is refused too.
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
  ["198.18.0.0", 15], // benchmark networks
  ["224.0.0.0", 3], // multicast and reserved
]) {
  blocked.addSubnet(subnet, prefix, "ipv4");
}
for (const [subnet, prefix] of [
  ["::", 96], // unspecified, loopback and IPv4 written in the old compatible form
  ["64:ff9b::", 96], // NAT64: an IPv4 address behind a translator
  ["2002::", 16], // 6to4: an IPv4 address inside an IPv6 one
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local
  ["ff00::", 8], // multicast
]) {
  blocked.addSubnet(subnet, prefix, "ipv6");
}

// What the private-address setting opens: a network an operator runs. Loopback, link-local
// and the rest of the list above stay closed.
const privateNetworks = new net.BlockList();
privateNetworks.addSubnet("10.0.0.0", 8, "ipv4");
privateNetworks.addSubnet("100.64.0.0", 10, "ipv4");
privateNetworks.addSubnet("172.16.0.0", 12, "ipv4");
privateNetworks.addSubnet("192.168.0.0", 16, "ipv4");
privateNetworks.addSubnet("fc00::", 7, "ipv6");
// Cloud metadata addresses that sit inside those ranges are never opened.
const cloudMetadata = new net.BlockList();
cloudMetadata.addAddress("100.100.100.200", "ipv4");
cloudMetadata.addSubnet("fd00:ec2::", 32, "ipv6");
cloudMetadata.addAddress("fd20:ce::254", "ipv6");

function isPrivateNetwork(ip) {
  const family = net.isIPv6(ip) ? "ipv6" : "ipv4";
  return privateNetworks.check(ip, family) && !cloudMetadata.check(ip, family);
}

/** True for an address the server must not call. An IPv4 address mapped into IPv6 is judged as IPv4. */
function isPrivateIp(ip) {
  return blocked.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
}

/**
 * Validate a URL for safe server-side fetching.
 * @param {string} urlStr - URL to validate
 * @param {{ allowPrivate?: boolean }} [opts] - allowPrivate opens private networks only
 * @returns {Promise<{ safe: boolean, error?: string, privateNetwork?: boolean }>} privateNetwork: allowPrivate would lift the refusal
 */
async function validateFetchUrl(urlStr, { allowPrivate = false } = {}) {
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

  const refused = (ip) => isPrivateIp(ip) && !(allowPrivate && isPrivateNetwork(ip));

  if (net.isIP(hostname)) {
    return refused(hostname)
      ? { safe: false, error: "Blocked: private/internal IP address", privateNetwork: isPrivateNetwork(hostname) }
      : { safe: true };
  }

  let addresses;
  try {
    addresses = await dns.promises.lookup(hostname, { all: true });
  } catch {
    return { safe: false, error: `DNS resolution failed for ${hostname}` };
  }
  const inside = addresses.find((a) => refused(a.address));
  if (inside) {
    return {
      safe: false,
      error: `Blocked: ${hostname} resolves to private IP ${inside.address}`,
      privateNetwork: isPrivateNetwork(inside.address),
    };
  }
  return { safe: true };
}

/**
 * The door every integration adapter uses: checks the URL, then fetches it.
 */
async function safeFetch(urlStr, options = {}) {
  // An operator whose Prometheus or Grafana runs on the same private network opens this on purpose.
  const allowPrivate = process.env.INTEGRATIONS_ALLOW_PRIVATE === "true";
  const result = await validateFetchUrl(urlStr, { allowPrivate });
  if (!result.safe) {
    const hint = result.privateNetwork ? ". Set INTEGRATIONS_ALLOW_PRIVATE=true to allow private addresses." : "";
    throw new Error(`SSRF blocked: ${result.error}${hint}`);
  }
  // A redirect is not followed: its target would not have been checked.
  return fetch(urlStr, { ...options, redirect: "error" });
}

module.exports = { validateFetchUrl, safeFetch, isPrivateIp };
