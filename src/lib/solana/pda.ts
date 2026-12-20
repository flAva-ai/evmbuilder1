import { PublicKey } from "@solana/web3.js";
import { base58Decode } from "@/server/base58";

export type SeedType = "string" | "pubkey" | "u8" | "u16" | "u32" | "u64" | "hex";
export const SEED_TYPES: { value: SeedType; label: string; hint: string }[] = [
  { value: "string", label: "Text", hint: "vault" },
  { value: "pubkey", label: "Address", hint: "a wallet or account address" },
  { value: "u8", label: "u8 number", hint: "0 to 255" },
  { value: "u16", label: "u16 number", hint: "0 to 65535" },
  { value: "u32", label: "u32 number", hint: "0 to 4294967295" },
  { value: "u64", label: "u64 number", hint: "stored little-endian, 8 bytes" },
  { value: "hex", label: "Hex bytes", hint: "0x1234" },
];

export interface Seed {
  type: SeedType;
  value: string;
}

export const MAX_SEEDS = 16;
export const MAX_SEED_BYTES = 32;

const INT_BYTES: Record<string, number> = { u8: 1, u16: 2, u32: 4, u64: 8 };

/** One seed as the bytes the program sees. Throws an Error with a plain message when the value doesn't fit. */
export function encodeSeed(seed: Seed, index = 0): Uint8Array {
  const label = `Seed ${index + 1}`;
  let bytes: Uint8Array;
  switch (seed.type) {
    case "string":
      bytes = new TextEncoder().encode(seed.value);
      break;
    case "pubkey": {
      const b = base58Decode(seed.value.trim());
      if (!b || b.length !== 32) throw new Error(`${label}: that isn't a valid address.`);
      bytes = b;
      break;
    }
    case "hex": {
      const h = seed.value.trim().replace(/^0x/i, "");
      if (!/^([0-9a-fA-F]{2})*$/.test(h)) throw new Error(`${label}: hex needs an even number of digits, like 0x1234.`);
      bytes = Uint8Array.from((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));
      break;
    }
    default: {
      const n = INT_BYTES[seed.type];
      const s = seed.value.trim();
      if (!/^\d+$/.test(s)) throw new Error(`${label}: enter a whole number.`);
      let v = BigInt(s);
      const max = (BigInt(1) << BigInt(n * 8)) - BigInt(1);
      if (v > max) throw new Error(`${label}: ${s} doesn't fit in ${seed.type} (maximum ${max.toString()}).`);
      bytes = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        bytes[i] = Number(v & BigInt(255));
        v >>= BigInt(8);
      }
    }
  }
  if (bytes.length > MAX_SEED_BYTES) throw new Error(`${label}: seeds can be at most ${MAX_SEED_BYTES} bytes, and this is ${bytes.length}.`);
  return bytes;
}

export interface DerivedPda {
  address: string;
  bump: number;
  seedBytes: number[];
}

export function derivePda(programId: string, seeds: Seed[]): DerivedPda {
  if (seeds.length > MAX_SEEDS) throw new Error(`A PDA can have at most ${MAX_SEEDS} seeds.`);
  const pid = base58Decode(programId.trim());
  if (!pid || pid.length !== 32) throw new Error("The program address isn't valid.");
  const encoded = seeds.map(encodeSeed);
  const [address, bump] = PublicKey.findProgramAddressSync(encoded, new PublicKey(programId.trim()));
  return { address: address.toBase58(), bump, seedBytes: encoded.map((b) => b.length) };
}
