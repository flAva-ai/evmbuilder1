import { createPublicKey, randomBytes, verify as edVerify } from "node:crypto";
import { verifyMessage, isAddress, type Address } from "viem";
import type { FlowDb } from "./flow-db";
import { NONCE_TTL_SECONDS } from "./config";
import { HttpError } from "./flows-service";
import { base58Decode } from "./base58";

export type Family = "evm" | "solana";

/** Builds the exact text the wallet will be asked to sign. It sends no transaction and costs no fee. */
export function buildSignInMessage(p: { family: Family; domain: string; origin: string; address: string; nonce: string; issuedAt: string }) {
  return [
    `${p.domain} wants you to sign in with your ${p.family === "solana" ? "Solana" : "Ethereum"} account:`,
    p.address,
    "",
    "Sign in to Flava to sync your saved flows. This does not send a transaction or cost any fee.",
    "",
    `URI: ${p.origin}`,
    "Version: 1",
    `Nonce: ${p.nonce}`,
    `Issued At: ${p.issuedAt}`,
  ].join("\n");
}

/** Owner key stored with each flow and session: lowercase 0x for EVM (unchanged), "sol:<key>" for Solana. */
export function ownerKeyFor(family: Family, address: string): string {
  return family === "solana" ? `sol:${address}` : address.toLowerCase();
}

function validAddress(family: Family, address: string): boolean {
  if (family === "evm") return isAddress(address, { strict: false });
  const raw = base58Decode(address);
  return !!raw && raw.length === 32 && address.length >= 32 && address.length <= 44;
}

export async function issueNonce(db: FlowDb, family: Family, address: string, domain: string, origin: string, now = Date.now()) {
  if (family !== "evm" && family !== "solana") throw new HttpError(400, "Unknown wallet type.");
  if (!validAddress(family, address)) throw new HttpError(400, "That isn't a valid wallet address.");
  const nonce = randomBytes(16).toString("hex");
  const message = buildSignInMessage({ family, domain, origin, address, nonce, issuedAt: new Date(now).toISOString() });
  await db.insertNonce({ _id: nonce, address: ownerKeyFor(family, address), message, createdAt: now });
  return { nonce, message };
}

// DER prefix that turns a raw 32-byte Ed25519 public key into an SPKI structure Node can load.
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function verifySolana(ownerKey: string, message: string, signatureB64: string): boolean {
  const pub = base58Decode(ownerKey.slice(4));
  const sig = Buffer.from(signatureB64, "base64");
  if (!pub || pub.length !== 32 || sig.length !== 64) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pub)]), format: "der", type: "spki" });
    return edVerify(null, Buffer.from(message, "utf8"), key, sig);
  } catch {
    return false;
  }
}

/** Checks the signature against the stored message. A nonce works exactly once and only for a few minutes. */
export async function verifySignIn(db: FlowDb, nonce: unknown, signature: unknown, now = Date.now()): Promise<string> {
  if (typeof nonce !== "string" || !/^[0-9a-f]{32}$/.test(nonce) || typeof signature !== "string" || signature.length < 10 || signature.length > 600) {
    throw new HttpError(400, "Invalid sign-in request.");
  }
  const stored = await db.takeNonce(nonce);
  if (!stored || now - stored.createdAt > NONCE_TTL_SECONDS * 1000) {
    throw new HttpError(401, "That sign-in request expired. Try again.");
  }
  let ok = false;
  if (stored.address.startsWith("sol:")) {
    ok = verifySolana(stored.address, stored.message, signature);
  } else if (/^0x[0-9a-fA-F]{130,}$/.test(signature)) {
    try {
      ok = await verifyMessage({ address: stored.address as Address, message: stored.message, signature: signature as `0x${string}` });
    } catch {
      ok = false;
    }
  }
  if (!ok) throw new HttpError(401, "The signature didn't match this wallet.");
  return stored.address;
}
