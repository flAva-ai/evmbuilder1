import type { Connection, PublicKey } from "@solana/web3.js";
import { PROGRAMDATA_HEADER_BYTES, parseProgramAccount, parseProgramDataHeader } from "./loader-v3";

export type VerifyNetwork = "devnet" | "testnet" | "mainnet";

export const NETWORK_URL: Record<VerifyNetwork, string> = {
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
};

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The deployed program account pads to its reserved size with zeros; `solana-verify` hashes the code without them. */
export function trimTrailingZeros(bytes: Uint8Array): Uint8Array {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return bytes.subarray(0, end);
}

export interface OnchainProgram {
  hash: string;
  /** Bytes of code after trimming the zero padding. */
  size: number;
  /** Null when the program is immutable. */
  authority: string | null;
}

export type OnchainRead = { ok: true; program: OnchainProgram } | { ok: false; reason: string };

/** Hashes the code a program has on chain right now. */
export async function readOnchainProgram(conn: Connection, programId: PublicKey): Promise<OnchainRead> {
  const acct = await conn.getAccountInfo(programId, "confirmed");
  if (!acct) return { ok: false, reason: "No account at that address on this network. Check the address and the network." };
  const prog = parseProgramAccount(acct.data);
  if (!prog) return { ok: false, reason: "That isn't an upgradeable program, so there is no code to compare." };
  const pd = await conn.getAccountInfo(prog.programData, "confirmed");
  const head = pd ? parseProgramDataHeader(pd.data) : null;
  if (!pd || !head) return { ok: false, reason: "The program's data account can't be read (the program may be closed)." };
  const code = trimTrailingZeros(pd.data.subarray(PROGRAMDATA_HEADER_BYTES));
  return { ok: true, program: { hash: await sha256Hex(code), size: code.length, authority: head.authority ? head.authority.toBase58() : null } };
}

export interface BinaryComparison {
  match: boolean;
  localHash: string;
  onchainHash: string;
  localSize: number;
  onchainSize: number;
}

export async function compareBinary(local: Uint8Array, onchain: OnchainProgram): Promise<BinaryComparison> {
  const code = trimTrailingZeros(local);
  const localHash = await sha256Hex(code);
  return { match: localHash === onchain.hash, localHash, onchainHash: onchain.hash, localSize: code.length, onchainSize: onchain.size };
}

/* ---------- command generator ---------- */

export interface VerifyInputs {
  programId: string;
  network: VerifyNetwork;
  repoUrl: string;
  commit: string;
  libraryName: string;
  mountPath: string;
  /** The wallet that holds the upgrade authority (used for the remote job). */
  uploader: string;
}

export type VerifyPlan = { ok: true; steps: { title: string; command: string; note?: string }[] } | { ok: false; errors: string[] };

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Single-quotes a value for a POSIX shell. Inputs are validated first; this is the second line of defence. */
function q(v: string): string {
  return `'${v.replace(/'/g, `'\\''`)}'`;
}

/** Builds the `solana-verify` steps, refusing anything that could be mis-read by a shell. */
export function buildVerifyPlan(i: VerifyInputs): VerifyPlan {
  const errors: string[] = [];
  if (!B58.test(i.programId.trim())) errors.push("Program ID must be a base58 address.");
  const repo = i.repoUrl.trim();
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?(\.git)?\/?$/.test(repo)) errors.push("Repository must look like https://github.com/owner/name (public).");
  const commit = i.commit.trim();
  if (commit && !/^[0-9a-f]{7,40}$/i.test(commit)) errors.push("Commit must be 7 to 40 hex characters, or empty for the latest commit.");
  const lib = i.libraryName.trim();
  if (lib && !/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(lib)) errors.push("Library name can only use letters, digits, - and _ (it is the name in your Cargo.toml).");
  const mount = i.mountPath.trim();
  if (mount && (!/^[A-Za-z0-9_./-]{1,120}$/.test(mount) || mount.split("/").includes("..") || mount.startsWith("/"))) errors.push("Mount path must be a relative folder like programs/my_program, with no spaces or '..'.");
  const upl = i.uploader.trim();
  if (upl && !B58.test(upl)) errors.push("Uploader must be a base58 address (the wallet that holds the upgrade authority).");
  if (errors.length) return { ok: false, errors };

  const url = NETWORK_URL[i.network];
  const flags = [commit && `--commit-hash ${q(commit)}`, lib && `--library-name ${q(lib)}`, mount && `--mount-path ${q(mount)}`].filter(Boolean).join(" ");
  const libFlag = lib ? ` --library-name ${q(lib)}` : "";
  const soName = (lib || "<your_program>").replace(/-/g, "_");
  const steps: { title: string; command: string; note?: string }[] = [
    { title: "Install the tool (needs Docker running)", command: "cargo install solana-verify", note: "Run builds on x86 Linux if you can; they are much faster than on Apple silicon." },
    { title: "Build inside the pinned Docker image", command: `solana-verify build${mount ? ` --mount-path ${q(mount)}` : ""}${libFlag}`, note: "Run in the root of your repository. A plain `anchor build` is not reproducible, so it can't be verified." },
    { title: "Hash the file you will deploy", command: `solana-verify get-executable-hash target/deploy/${soName}.so` },
    { title: "Deploy that exact file", command: "(Deploy tab in Flava, or `solana program deploy`)", note: "Use the .so the verified build just made, not one from another build." },
    { title: "Check the chain has the same code", command: `solana-verify get-program-hash -u ${q(url)} ${q(i.programId.trim())}`, note: "This hash must equal the one from step 3." },
    { title: "Verify against your public repository", command: `solana-verify verify-from-repo -u ${q(url)} --program-id ${q(i.programId.trim())} ${q(repo)}${flags ? " " + flags : ""}`, note: "Answer yes when it offers to upload the verification data on chain. Push your commit to the public repository first." },
  ];
  if (upl) steps.push({ title: "Ask OtterSec to verify it (this is what makes explorers show the badge)", command: `solana-verify remote submit-job --program-id ${q(i.programId.trim())} --uploader ${q(upl)}` });
  return { ok: true, steps };
}
