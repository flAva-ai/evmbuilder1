import { concat, encodeAbiParameters, getAddress, getContractAddress, isHex, keccak256, size, stringToHex, type Hex, type PublicClient } from "viem";

/** The widely deployed "deterministic deployment proxy" (Arachnid). Same address on most EVM chains. */
export const CREATE2_FACTORY = "0x4e59b44847b379578588920ca78fbf26c0b4956c" as const;

/** A 32-byte salt from what the user typed: a 0x… 32-byte value is used as is, anything else is hashed. */
export function normalizeSalt(input: string): Hex {
  const t = input.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(t)) return t as Hex;
  return keccak256(stringToHex(t || "flava"));
}

export function initCodeFor(bytecode: Hex, ctorInputs: readonly { type: string; name?: string }[], args: unknown[]): Hex {
  if (!ctorInputs.length) return bytecode;
  return concat([bytecode, encodeAbiParameters(ctorInputs as never, args as never)]);
}

export function predictCreate2(initCode: Hex, salt: Hex, factory: Hex = CREATE2_FACTORY): string {
  return getAddress(getContractAddress({ opcode: "CREATE2", from: factory, salt, bytecode: initCode }));
}

/** The calldata the factory expects: salt (32 bytes) followed by the init code. */
export function factoryCalldata(initCode: Hex, salt: Hex): Hex {
  return concat([salt, initCode]);
}

export interface ChainProbe {
  factory: boolean;
  alreadyDeployed: boolean;
  error?: string;
}

export async function probeChain(pc: Pick<PublicClient, "getCode">, predicted: string): Promise<ChainProbe> {
  try {
    const [f, c] = await Promise.all([pc.getCode({ address: CREATE2_FACTORY }), pc.getCode({ address: predicted as Hex })]);
    return { factory: !!f && f !== "0x", alreadyDeployed: !!c && c !== "0x" };
  } catch (e) {
    return { factory: false, alreadyDeployed: false, error: e instanceof Error ? (e.message.split("\n")[0] ?? "RPC error") : "RPC error" };
  }
}

/**
 * With this factory the contract is created by the factory, so `msg.sender` inside the constructor is the factory,
 * not you. A constructor that hands ownership or roles to msg.sender would give them to the factory forever.
 */
export function create2Warnings(code: string, contractName: string): string[] {
  const out: string[] = [];
  const start = code.search(new RegExp(`\\bcontract\\s+${contractName}\\b`));
  const src = start >= 0 ? code.slice(start) : code;
  const m = /constructor\s*\(([^)]*)\)([^{]*)\{/.exec(src);
  if (m) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < src.length && depth) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") depth--;
      i++;
    }
    const whole = `${m[1]} ${m[2]} ${src.slice(m.index + m[0].length, i)}`;
    if (/\b(msg\.sender|_msgSender\s*\(\s*\))/.test(whole)) {
      out.push("The constructor uses msg.sender. Through the CREATE2 factory that is the factory contract, not your wallet, so any owner or admin role it sets would belong to the factory. Pass the owner in as a constructor argument instead.");
    }
  } else if (/\bOwnable\s*\(\s*\)|\bis\b[^{]*\bOwnable\b/.test(src) && !/constructor/.test(src)) {
    out.push("This contract looks Ownable but has no constructor, so ownership would go to msg.sender, which is the factory. Add a constructor that takes the owner as an argument.");
  }
  if (/\btx\.origin\b|\bblock\.chainid\b/.test(src)) out.push("The code reads tx.origin or block.chainid. That is allowed, but check it behaves the same on every chain you pick.");
  return out;
}

export const isInitSizeOk = (initCode: Hex) => size(initCode) <= 49152;
export { isHex };
