import "server-only";

import { lookup } from "node:dns/promises";
import net from "node:net";

const LOCAL_HOSTS = new Set(["localhost", "localhost.localdomain"]);

function privateIpv4(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function privateIpv6(address: string) {
  const normalized = address.toLowerCase().split("%")[0];
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
    return true;
  }
  if (normalized.startsWith("2001:db8:")) return true;
  const mapped = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  return mapped ? privateIpv4(mapped) : false;
}

export function isPrivateAddress(address: string) {
  const version = net.isIP(address);
  if (version === 4) return privateIpv4(address);
  if (version === 6) return privateIpv6(address);
  return true;
}

export async function assertPublicUrl(input: string) {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("The website URL is invalid.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only public http and https pages can be scanned.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing credentials are not allowed.");
  }
  if (url.href.length > 2_000) {
    throw new Error("The website URL is too long.");
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const allowLocal = process.env.ALLOW_LOCAL_SCAN === "true";
  if (!allowLocal && (LOCAL_HOSTS.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal"))) {
    throw new Error("Local and private network addresses cannot be scanned.");
  }

  if (net.isIP(hostname)) {
    if (!allowLocal && isPrivateAddress(hostname)) {
      throw new Error("Local and private network addresses cannot be scanned.");
    }
    return url;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = (await lookup(hostname, { all: true, verbatim: true })) as Array<{
      address: string;
      family: number;
    }>;
  } catch {
    throw new Error("The website hostname could not be resolved.");
  }
  if (!addresses.length) throw new Error("The website hostname could not be resolved.");
  if (!allowLocal && addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("The website resolves to a local or private network address.");
  }
  return url;
}

export async function fetchPublicText(input: string, maxBytes = 512_000) {
  let current = await assertPublicUrl(input);
  for (let redirect = 0; redirect <= 5; redirect += 1) {
    const response = await fetch(current, {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: "text/plain,text/html;q=0.8,*/*;q=0.1",
        "User-Agent": "LeadSignalScanner/0.1 (local public-page audit)",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("The website returned an invalid redirect.");
      current = await assertPublicUrl(new URL(location, current).toString());
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`The website returned HTTP ${response.status}.`);
    }
    const length = Number(response.headers.get("content-length") || 0);
    if (length > maxBytes) {
      await response.body?.cancel();
      throw new Error("The public page is too large to inspect safely.");
    }
    const text = await response.text();
    if (Buffer.byteLength(text) > maxBytes) {
      throw new Error("The public page is too large to inspect safely.");
    }
    return { text, url: current.toString(), contentType: response.headers.get("content-type") || "" };
  }
  throw new Error("The website redirected too many times.");
}
