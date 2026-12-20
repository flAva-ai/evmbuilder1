import {
  decodeErrorResult,
  decodeEventLog,
  decodeFunctionData,
  erc1155Abi,
  erc20Abi,
  erc721Abi,
  formatUnits,
  isHash,
  type Abi,
  type PublicClient,
} from "viem";
import { formatValue, paramType, type AbiParamFull } from "./interact";

/** Functions and events common to most contracts, so well-known calls decode without an ABI. */
const OWNABLE_ABI = [
  { type: "function", name: "transferOwnership", inputs: [{ name: "newOwner", type: "address" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "renounceOwnership", inputs: [], outputs: [], stateMutability: "nonpayable" },
  { type: "event", name: "OwnershipTransferred", inputs: [{ name: "previousOwner", type: "address", indexed: true }, { name: "newOwner", type: "address", indexed: true }] },
  { type: "event", name: "Paused", inputs: [{ name: "account", type: "address", indexed: false }] },
  { type: "event", name: "Unpaused", inputs: [{ name: "account", type: "address", indexed: false }] },
  { type: "event", name: "Initialized", inputs: [{ name: "version", type: "uint64", indexed: false }] },
  { type: "event", name: "Upgraded", inputs: [{ name: "implementation", type: "address", indexed: true }] },
] as const;
const WETH_ABI = [
  { type: "function", name: "deposit", inputs: [], outputs: [], stateMutability: "payable" },
  { type: "function", name: "withdraw", inputs: [{ name: "wad", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "event", name: "Deposit", inputs: [{ name: "dst", type: "address", indexed: true }, { name: "wad", type: "uint256", indexed: false }] },
  { type: "event", name: "Withdrawal", inputs: [{ name: "src", type: "address", indexed: true }, { name: "wad", type: "uint256", indexed: false }] },
] as const;

/** Custom errors from OpenZeppelin v5, so a failed call to a common contract says why even without its ABI. */
const OZ_ERRORS_ABI = [
  { type: "error", name: "ERC20InsufficientBalance", inputs: [{ name: "sender", type: "address" }, { name: "balance", type: "uint256" }, { name: "needed", type: "uint256" }] },
  { type: "error", name: "ERC20InvalidSender", inputs: [{ name: "sender", type: "address" }] },
  { type: "error", name: "ERC20InvalidReceiver", inputs: [{ name: "receiver", type: "address" }] },
  { type: "error", name: "ERC20InsufficientAllowance", inputs: [{ name: "spender", type: "address" }, { name: "allowance", type: "uint256" }, { name: "needed", type: "uint256" }] },
  { type: "error", name: "ERC20InvalidApprover", inputs: [{ name: "approver", type: "address" }] },
  { type: "error", name: "ERC20InvalidSpender", inputs: [{ name: "spender", type: "address" }] },
  { type: "error", name: "ERC721NonexistentToken", inputs: [{ name: "tokenId", type: "uint256" }] },
  { type: "error", name: "ERC721IncorrectOwner", inputs: [{ name: "sender", type: "address" }, { name: "tokenId", type: "uint256" }, { name: "owner", type: "address" }] },
  { type: "error", name: "ERC721InsufficientApproval", inputs: [{ name: "operator", type: "address" }, { name: "tokenId", type: "uint256" }] },
  { type: "error", name: "OwnableUnauthorizedAccount", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "OwnableInvalidOwner", inputs: [{ name: "owner", type: "address" }] },
  { type: "error", name: "AccessControlUnauthorizedAccount", inputs: [{ name: "account", type: "address" }, { name: "neededRole", type: "bytes32" }] },
  { type: "error", name: "EnforcedPause", inputs: [] },
  { type: "error", name: "ExpectedPause", inputs: [] },
  { type: "error", name: "ReentrancyGuardReentrantCall", inputs: [] },
  { type: "error", name: "InvalidInitialization", inputs: [] },
  { type: "error", name: "NotInitializing", inputs: [] },
  { type: "error", name: "SafeERC20FailedOperation", inputs: [{ name: "token", type: "address" }] },
  { type: "error", name: "AddressEmptyCode", inputs: [{ name: "target", type: "address" }] },
  { type: "error", name: "FailedCall", inputs: [] },
] as const;

export const STANDARD_ABIS: { name: string; abi: Abi }[] = [
  { name: "ERC-20", abi: erc20Abi as unknown as Abi },
  { name: "ERC-721", abi: erc721Abi as unknown as Abi },
  { name: "ERC-1155", abi: erc1155Abi as unknown as Abi },
  { name: "Ownable / Pausable / Upgradeable", abi: OWNABLE_ABI as unknown as Abi },
  { name: "WETH", abi: WETH_ABI as unknown as Abi },
  { name: "OpenZeppelin errors", abi: OZ_ERRORS_ABI as unknown as Abi },
];

export interface DecodedArg {
  name: string;
  type: string;
  value: string;
}
export interface DecodedCall {
  name: string;
  signature: string;
  args: DecodedArg[];
  /** Where the ABI came from: your contract's, or a standard interface. */
  source: string;
}
export interface DecodedEvent {
  index: number;
  address: string;
  name: string | null;
  args: DecodedArg[];
  source: string | null;
  topic0: string | null;
}
export interface DecodedTx {
  hash: string;
  status: "success" | "reverted" | "pending";
  from: string;
  to: string | null;
  contractCreated: string | null;
  valueWei: string;
  value: string;
  symbol: string;
  blockNumber: string | null;
  timestamp: number | null;
  nonce: number;
  type: string;
  gasLimit: string;
  gasUsed: string | null;
  gasPriceGwei: string | null;
  fee: string | null;
  selector: string | null;
  inputBytes: number;
  call: DecodedCall | null;
  events: DecodedEvent[];
  revert: string | null;
}

interface AbiEntry {
  name: string;
  abi: Abi;
}

const fmtArgs = (inputs: readonly AbiParamFull[], values: unknown): DecodedArg[] => {
  const list = Array.isArray(values) ? values : values && typeof values === "object" ? Object.values(values) : [];
  return inputs.map((p, i) => ({ name: p.name || `arg${i + 1}`, type: paramType(p), value: formatValue(list[i]) }));
};

function decodeCall(data: `0x${string}`, abis: AbiEntry[]): DecodedCall | null {
  for (const { name: source, abi } of abis) {
    try {
      const d = decodeFunctionData({ abi, data });
      const item = (abi as unknown as Record<string, unknown>[]).find((x) => x.type === "function" && x.name === d.functionName && ((x.inputs as unknown[]) ?? []).length === (d.args?.length ?? 0));
      const inputs = (item?.inputs as AbiParamFull[]) ?? [];
      return { name: d.functionName, signature: `${d.functionName}(${inputs.map(paramType).join(",")})`, args: fmtArgs(inputs, d.args), source };
    } catch {
      /* not this ABI */
    }
  }
  return null;
}

function decodeLog(log: { address: string; topics: readonly string[]; data: string }, index: number, abis: AbiEntry[]): DecodedEvent {
  for (const { name: source, abi } of abis) {
    try {
      const d = decodeEventLog({ abi, data: log.data as `0x${string}`, topics: log.topics as [`0x${string}`], strict: true });
      const item = (abi as unknown as Record<string, unknown>[]).find((x) => x.type === "event" && x.name === d.eventName && ((x.inputs as unknown[]) ?? []).length === Object.keys((d.args as object) ?? {}).length);
      const inputs = (item?.inputs as AbiParamFull[]) ?? [];
      const argsObj = (d.args ?? {}) as Record<string, unknown> | unknown[];
      const values = inputs.map((p, i) => (Array.isArray(argsObj) ? argsObj[i] : (argsObj as Record<string, unknown>)[p.name || String(i)]));
      return { index, address: log.address, name: d.eventName ?? null, args: fmtArgs(inputs, values), source, topic0: log.topics[0] ?? null };
    } catch {
      /* not this ABI */
    }
  }
  return { index, address: log.address, name: null, args: [], source: null, topic0: log.topics[0] ?? null };
}

/** The revert data inside an error from the node: the first hex `data` field anywhere along the cause chain. */
function revertData(e: unknown): `0x${string}` | null {
  const seen = new Set<unknown>();
  const find = (x: unknown, depth: number): `0x${string}` | null => {
    if (!x || typeof x !== "object" || depth > 8 || seen.has(x)) return null;
    seen.add(x);
    const data = (x as { data?: unknown }).data;
    if (typeof data === "string" && /^0x[0-9a-fA-F]*$/.test(data) && data.length >= 10) return data as `0x${string}`;
    const nested = find(data, depth + 1) ?? find((x as { cause?: unknown }).cause, depth + 1) ?? find((x as { error?: unknown }).error, depth + 1);
    return nested;
  };
  return find(e, 0);
}

export function describeRevert(data: `0x${string}` | null, abis: AbiEntry[]): string {
  if (!data || data === "0x") return "Reverted with no reason given.";
  for (const abi of [...abis.map((a) => a.abi), [] as unknown as Abi]) {
    try {
      const d = decodeErrorResult({ abi, data });
      const args = d.args?.length ? `(${d.args.map((a) => formatValue(a)).join(", ")})` : "";
      return d.errorName === "Error" ? `Reverted: ${formatValue(d.args?.[0])}` : d.errorName === "Panic" ? `Panic: ${panicReason(d.args?.[0])}` : `Reverted: ${d.errorName}${args}`;
    } catch {
      /* try the next one */
    }
  }
  return `Reverted with unrecognised error data ${data.slice(0, 10)}…`;
}

const PANICS: Record<string, string> = {
  "1": "assertion failed",
  "17": "arithmetic overflow or underflow",
  "18": "division by zero",
  "33": "invalid enum value",
  "34": "bad storage encoding",
  "49": "pop on an empty array",
  "50": "array index out of bounds",
  "65": "out of memory",
  "81": "call to an uninitialised function",
};
const panicReason = (code: unknown) => PANICS[String(code)] ?? `code ${String(code)}`;

/**
 * Looks a transaction up on-chain and explains it: who called what, what it cost, which events it emitted
 * and, if it failed, why. `abis` are the contract ABIs you know of; standard token interfaces are always tried.
 */
export async function decodeEvmTx(client: PublicClient, hash: string, symbol: string, decimals: number, abis: AbiEntry[]): Promise<DecodedTx> {
  if (!isHash(hash)) throw new Error("A transaction hash is 0x followed by 64 hex characters.");
  const all: AbiEntry[] = [...abis, ...STANDARD_ABIS];
  let tx;
  try {
    tx = await client.getTransaction({ hash });
  } catch {
    throw new Error("That transaction wasn't found on this network. Check the hash and the network.");
  }
  let receipt = null;
  try {
    receipt = await client.getTransactionReceipt({ hash });
  } catch {
    /* still pending */
  }
  let timestamp: number | null = null;
  if (receipt) {
    try {
      timestamp = Number((await client.getBlock({ blockNumber: receipt.blockNumber })).timestamp);
    } catch {
      /* the timestamp is optional */
    }
  }

  const input = tx.input ?? "0x";
  const call = input.length >= 10 ? decodeCall(input, all) : null;
  const gasPrice = receipt?.effectiveGasPrice ?? tx.gasPrice ?? null;
  const fee = receipt && gasPrice != null ? receipt.gasUsed * gasPrice : null;

  let revert: string | null = null;
  if (receipt && receipt.status === "reverted" && tx.to) {
    try {
      // A raw eth_call, so the node's own error (and its revert data) comes back unchanged.
      await client.request({
        method: "eth_call",
        params: [{ from: tx.from, to: tx.to, data: input, value: `0x${tx.value.toString(16)}` }, `0x${receipt.blockNumber.toString(16)}`],
      } as never);
      revert = "Reverted. Replaying the call now doesn't fail, so the reason depends on the state at that block.";
    } catch (e) {
      revert = describeRevert(revertData(e), all);
    }
  } else if (receipt && receipt.status === "reverted") {
    revert = "The contract creation reverted.";
  }

  return {
    hash,
    status: receipt ? (receipt.status === "success" ? "success" : "reverted") : "pending",
    from: tx.from,
    to: tx.to ?? null,
    contractCreated: receipt?.contractAddress ?? null,
    valueWei: tx.value.toString(),
    value: formatUnits(tx.value, decimals),
    symbol,
    blockNumber: receipt ? receipt.blockNumber.toString() : null,
    timestamp,
    nonce: tx.nonce,
    type: String(tx.type),
    gasLimit: tx.gas.toString(),
    gasUsed: receipt ? receipt.gasUsed.toString() : null,
    gasPriceGwei: gasPrice != null ? formatUnits(gasPrice, 9) : null,
    fee: fee != null ? formatUnits(fee, decimals) : null,
    selector: input.length >= 10 ? input.slice(0, 10) : null,
    inputBytes: Math.max(0, (input.length - 2) / 2),
    call,
    events: receipt ? receipt.logs.map((l, i) => decodeLog(l, i, all)) : [],
    revert,
  };
}
