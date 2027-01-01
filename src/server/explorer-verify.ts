import dns from "node:dns/promises";
import net from "node:net";
import { buildVerificationInput } from "@/lib/solc-server";
import { HttpError } from "./flows-service";

/**
 * Submits source code to a block explorer's Etherscan-compatible API. The user's API key is used for this one
 * request and never stored or logged.
 */

export type Provider = "etherscan" | "snowtrace" | "sourcify" | "custom";

const DEFAULTS = {
  etherscan: () => process.env.AFB_ETHERSCAN_API ?? "https://api.etherscan.io/v2/api",
  snowtrace: (chainId: number) => (chainId === 43113 ? process.env.AFB_SNOWTRACE_TESTNET_API ?? "https://api-testnet.snowtrace.io/api" : process.env.AFB_SNOWTRACE_API ?? "https://api.snowtrace.io/api"),
};

export interface VerifyTarget {
  provider: Provider;
  chainId: number;
  apiKey: string;
  apiUrl?: string;
}

function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const x = ip.toLowerCase();
  return x === "::1" || x === "::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80") || x.startsWith("::ffff:");
}

/** A custom explorer URL is fetched by our server, so it must be a public https address. */
export async function assertPublicHttps(raw: string, what = "explorer API address"): Promise<URL> {
  const devBypass = process.env.AFB_ALLOW_PRIVATE_URLS === "1" && process.env.NODE_ENV !== "production";
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, `That ${what} isn't a valid URL.`);
  }
  if (devBypass && (u.protocol === "http:" || u.protocol === "https:")) return u; // local tests only, never honoured in production
  if (u.protocol !== "https:") throw new HttpError(400, `The ${what} must start with https://.`);
  if (u.username || u.password) throw new HttpError(400, `The ${what} can't contain a username or password.`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (privateIp(host)) throw new HttpError(400, `The ${what} must be a public server.`);
    return u;
  }
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new HttpError(400, `The ${what} must be a public server.`);
  try {
    const addrs = await dns.lookup(host, { all: true });
    if (addrs.some((a) => privateIp(a.address))) throw new HttpError(400, `The ${what} must be a public server.`);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, `Couldn't find that ${what}.`);
  }
  return u;
}

/** Sourcify needs no key and works for any chain it supports. Override with AFB_SOURCIFY_API (a public https address). */
async function sourcifyBase(): Promise<string> {
  const u = await assertPublicHttps(process.env.AFB_SOURCIFY_API ?? "https://sourcify.dev/server", "Sourcify address");
  return u.toString().replace(/\/$/, "");
}

/** Sourcify answers JSON errors as { message, customCode }. */
async function sourcifyCall(url: string, init: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(25_000) });
  } catch {
    throw new HttpError(502, "Couldn't reach Sourcify. Try again in a moment.");
  }
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) as Record<string, unknown> };
  } catch {
    throw new HttpError(502, `Sourcify sent an unexpected reply (HTTP ${res.status}).`);
  }
}

async function endpoint(t: VerifyTarget): Promise<URL> {
  if (t.provider === "custom") {
    if (!t.apiUrl) throw new HttpError(400, "Enter the explorer API address.");
    return assertPublicHttps(t.apiUrl);
  }
  const base = t.provider === "snowtrace" ? DEFAULTS.snowtrace(t.chainId) : DEFAULTS.etherscan();
  const u = new URL(base);
  if (t.provider === "etherscan") u.searchParams.set("chainid", String(t.chainId));
  return u;
}

interface ExplorerReply {
  status?: string;
  message?: string;
  result?: string;
}

async function call(url: URL, init: RequestInit): Promise<ExplorerReply> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(25_000) });
  } catch {
    throw new HttpError(502, "Couldn't reach the explorer. Try again in a moment.");
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as ExplorerReply;
  } catch {
    throw new HttpError(502, `The explorer sent an unexpected reply (HTTP ${res.status}).`);
  }
}

/** Explorers answer with plain-English `result` strings; turn the common ones into instructions. */
export function explainExplorerError(text: string): string {
  const t = text.toLowerCase();
  if (t.includes("invalid api key") || t.includes("missing/invalid api key")) return "The explorer rejected the API key. Check it was created for this explorer and has no extra spaces.";
  if (t.includes("rate limit")) return "The explorer's rate limit was reached. Wait a few seconds and try again.";
  if (t.includes("unable to locate contractcode") || t.includes("not found") || t.includes("not yet indexed")) return "The explorer can't see a contract at that address yet. Wait a minute after deploying, and check the network is right.";
  if (t.includes("does not match") || t.includes("bytecode")) return "The compiled code doesn't match what's on chain. Check the constructor arguments and that this is the same code you deployed.";
  return text;
}

export interface SubmitInput extends VerifyTarget {
  code: string;
  contractName: string;
  address: string;
  /** ABI-encoded constructor arguments as hex, with or without 0x. */
  constructorArgs: string;
}

export async function submitVerification(i: SubmitInput): Promise<{ guid: string } | { alreadyVerified: true }> {
  const built = buildVerificationInput(i.code, i.contractName);
  if ("error" in built) throw new HttpError(400, built.error);
  if (i.provider === "sourcify") {
    const base = await sourcifyBase();
    const { status, body } = await sourcifyCall(`${base}/v2/verify/${i.chainId}/${i.address}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stdJsonInput: JSON.parse(built.standardJson), compilerVersion: built.compilerVersion, contractIdentifier: built.contractName }),
    });
    const message = String(body.message ?? "");
    if (/already verified/i.test(message) || body.customCode === "already_verified") return { alreadyVerified: true };
    const id = body.verificationId;
    if (status >= 200 && status < 300 && typeof id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(id)) return { guid: id };
    throw new HttpError(422, message || "Sourcify refused the request.");
  }
  const url = await endpoint(i);
  const args = i.constructorArgs.replace(/^0x/, "");
  const body = new URLSearchParams({
    apikey: i.apiKey,
    module: "contract",
    action: "verifysourcecode",
    contractaddress: i.address,
    sourceCode: built.standardJson,
    codeformat: "solidity-standard-json-input",
    contractname: built.contractName,
    compilerversion: built.compilerVersion,
    constructorArguments: args,
    constructorArguements: args,
    licenseType: "3",
  });
  // Non-Etherscan explorers (Snowtrace, Blockscout) take module/action in the query string too.
  url.searchParams.set("module", "contract");
  url.searchParams.set("action", "verifysourcecode");
  const r = await call(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
  const result = String(r.result ?? r.message ?? "");
  if (/already verified/i.test(result)) return { alreadyVerified: true };
  if (r.status !== "1") throw new HttpError(422, explainExplorerError(result || "The explorer refused the request."));
  return { guid: result };
}

export type CheckResult = { state: "pending" | "verified" | "failed"; message: string };

export async function checkVerification(t: VerifyTarget, guid: string): Promise<CheckResult> {
  if (t.provider === "sourcify") {
    if (!/^[A-Za-z0-9-]{8,64}$/.test(guid)) throw new HttpError(400, "That isn't a Sourcify verification id.");
    const { status, body } = await sourcifyCall(`${await sourcifyBase()}/v2/verify/${guid}`, { method: "GET" });
    if (status === 404) return { state: "failed", message: "Sourcify doesn't know that verification. Submit it again." };
    if (body.isJobCompleted !== true) return { state: "pending", message: "Sourcify is checking the code." };
    const contract = body.contract as { match?: string | null } | undefined;
    if (contract?.match) return { state: "verified", message: contract.match === "exact_match" ? "Verified on Sourcify (exact match)." : "Verified on Sourcify (the code matches; the comments or metadata differ)." };
    const err = body.error as { message?: string } | undefined;
    return { state: "failed", message: explainExplorerError(err?.message ?? "Sourcify couldn't match this code to what is on chain. Check the address, the chain, and that this is the code you deployed.") };
  }
  const url = await endpoint(t);
  url.searchParams.set("module", "contract");
  url.searchParams.set("action", "checkverifystatus");
  url.searchParams.set("guid", guid);
  url.searchParams.set("apikey", t.apiKey);
  const r = await call(url, { method: "GET" });
  const result = String(r.result ?? r.message ?? "");
  if (/^pass/i.test(result) || /already verified/i.test(result)) return { state: "verified", message: result };
  if (/pending|queue|in progress/i.test(result)) return { state: "pending", message: result };
  return { state: "failed", message: explainExplorerError(result || "Verification failed.") };
}
