import { Connection, PublicKey, SystemProgram } from "@solana/web3.js";

/** Squads v4, the same address on mainnet-beta and devnet. */
export const SQUADS_PROGRAM_ID = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");

const enc = new TextEncoder();

/** The vault of a Squads multisig (index 0 is the default one the Squads app shows). It is what holds funds and signs approved transactions. */
export function squadsVault(multisig: PublicKey, index = 0): PublicKey {
  if (!Number.isInteger(index) || index < 0 || index > 255) throw new Error("The vault index must be 0 to 255.");
  return PublicKey.findProgramAddressSync([enc.encode("multisig"), multisig.toBuffer(), enc.encode("vault"), Uint8Array.of(index)], SQUADS_PROGRAM_ID)[0];
}

export type HandoffLevel = "ok" | "warn" | "block";
export interface HandoffCheck {
  level: HandoffLevel;
  /** Short machine-readable kind for tests and the UI. */
  kind: "same" | "program" | "squads-multisig" | "squads-vault" | "wallet" | "unused-wallet" | "unverified-pda" | "other-account";
  message: string;
  /** When the target is a Squads multisig account, the vault to use instead. */
  suggestVault?: string;
}

/**
 * Looks at where an upgrade authority is about to go and says whether it looks safe.
 * `knownVaults` are vaults Flava derived itself from a multisig the person pasted.
 */
export async function checkHandoffTarget(
  conn: Connection,
  target: PublicKey,
  ctx: { current: PublicKey; programId: PublicKey; knownVaults?: PublicKey[] },
): Promise<HandoffCheck> {
  if (target.equals(ctx.current)) return { level: "block", kind: "same", message: "That is already the upgrade authority." };
  if (target.equals(ctx.programId)) return { level: "block", kind: "program", message: "That is the program's own address. A program can't sign upgrades for itself, so nobody could ever upgrade it again." };
  if (ctx.knownVaults?.some((v) => v.equals(target))) {
    return { level: "ok", kind: "squads-vault", message: "This is the vault of the Squads multisig you entered. Members will approve upgrades there." };
  }
  const acct = await conn.getAccountInfo(target, "confirmed");
  if (acct && acct.owner.equals(SQUADS_PROGRAM_ID)) {
    const vault = squadsVault(target, 0).toBase58();
    return {
      level: "block",
      kind: "squads-multisig",
      suggestVault: vault,
      message: `That is a Squads multisig account, not its vault. An authority set to it could never sign, so the program would be stuck. The vault is ${vault}.`,
    };
  }
  if (acct && acct.owner.equals(SystemProgram.programId)) {
    return { level: "ok", kind: "wallet", message: "That is an ordinary wallet. It works, but one key then controls every upgrade. A multisig is safer for a program with real users." };
  }
  if (acct) {
    return { level: "warn", kind: "other-account", message: "That account belongs to another program, not a wallet. Only continue if you know that program can sign upgrades for it; otherwise the program could get stuck." };
  }
  // No account at all: a brand-new key (typo risk), or a PDA with no funds (e.g. a vault that holds nothing yet).
  if (!PublicKey.isOnCurve(target.toBytes())) {
    return { level: "warn", kind: "unverified-pda", message: "That address looks like a program-derived address with no activity yet (a Squads vault with no funds looks like this). Flava can't confirm it belongs to a multisig. Paste the multisig address above to derive and check the vault." };
  }
  return { level: "warn", kind: "unused-wallet", message: "Nothing has ever happened at that address on this network, which is what a mistyped address looks like. Check it character by character before you continue." };
}

/** Reads a pasted Squads multisig address and returns its default vault, or an explanation. */
export async function resolveSquads(conn: Connection, multisigText: string, index = 0): Promise<{ ok: true; multisig: string; vault: string } | { ok: false; reason: string }> {
  let key: PublicKey;
  try {
    key = new PublicKey(multisigText.trim());
  } catch {
    return { ok: false, reason: "That isn't a valid address." };
  }
  const acct = await conn.getAccountInfo(key, "confirmed");
  if (!acct) return { ok: false, reason: "No account at that address on this network. Check the address and the network (a multisig made on mainnet doesn't exist on devnet)." };
  if (!acct.owner.equals(SQUADS_PROGRAM_ID)) return { ok: false, reason: "That account isn't a Squads multisig (it isn't owned by the Squads v4 program). In the Squads app, copy the multisig address from the settings page." };
  return { ok: true, multisig: key.toBase58(), vault: squadsVault(key, index).toBase58() };
}
