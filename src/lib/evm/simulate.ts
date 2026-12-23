import { encodeDeployData, formatUnits, type Abi, type Hex, type PublicClient } from "viem";
import { BaseError, decodeErrorResult } from "viem";
import { friendlyError } from "./interact";

const ERROR_STRING = [{ type: "error", name: "Error", inputs: [{ type: "string", name: "message" }] }] as const;
const PANIC = [{ type: "error", name: "Panic", inputs: [{ type: "uint256", name: "code" }] }] as const;

/** Finds revert data anywhere in a viem error and turns Error(string) / Panic(uint256) into words. */
export function revertReasonFrom(e: unknown): string | null {
  const seen = new Set<unknown>();
  const stack: unknown[] = [e];
  while (stack.length) {
    const x = stack.pop();
    if (!x || typeof x !== "object" || seen.has(x)) continue;
    seen.add(x);
    const d = (x as { data?: unknown }).data;
    const hex = typeof d === "string" ? d : typeof (d as { data?: unknown })?.data === "string" ? ((d as { data: string }).data) : null;
    if (hex && /^0x[0-9a-fA-F]{8,}$/.test(hex)) {
      try {
        return `Reverted: ${decodeErrorResult({ abi: ERROR_STRING, data: hex as Hex }).args[0]}`;
      } catch {
        /* not Error(string) */
      }
      try {
        return `Reverted with panic code ${decodeErrorResult({ abi: PANIC, data: hex as Hex }).args[0]}`;
      } catch {
        /* not a panic */
      }
    }
    const cause = (x as { cause?: unknown }).cause;
    if (cause) stack.push(cause);
    if (d && typeof d === "object") stack.push(d);
  }
  return null;
}

export interface DeploySim {
  ok: boolean;
  gas?: bigint;
  feeText?: string;
  error?: string;
}

/** "≈ 0.0123 AVAX at 25 gwei" from a gas amount, or undefined when the node won't say. */
export async function feeEstimate(pc: Pick<PublicClient, "getGasPrice">, gas: bigint, symbol: string): Promise<string | undefined> {
  try {
    const price = await pc.getGasPrice();
    const fee = gas * price;
    const gwei = Number(formatUnits(price, 9));
    const eth = Number(formatUnits(fee, 18));
    return `about ${eth < 0.000001 ? eth.toExponential(2) : eth.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")} ${symbol} at ${gwei < 0.01 ? gwei.toExponential(1) : gwei.toFixed(2)} gwei`;
  } catch {
    return undefined;
  }
}

/** Dry-runs a contract creation: estimateGas executes the constructor, so a revert shows up here. Nothing is signed. */
export async function simulateDeploy(
  pc: Pick<PublicClient, "estimateGas" | "getGasPrice" | "call">,
  o: { account: Hex; abi: Abi; bytecode: Hex; args: unknown[]; value?: bigint; symbol: string },
): Promise<DeploySim> {
  try {
    const data = encodeDeployData({ abi: o.abi, bytecode: o.bytecode, args: o.args } as never);
    const gas = await pc.estimateGas({ account: o.account, data, value: o.value } as never);
    return { ok: true, gas, feeText: await feeEstimate(pc, gas, o.symbol) };
  } catch (e) {
    let reason = revertReasonFrom(e);
    if (!reason) {
      // estimateGas can hide the revert data; a plain call usually returns it.
      try {
        const data = encodeDeployData({ abi: o.abi, bytecode: o.bytecode, args: o.args } as never);
        await (pc as unknown as PublicClient).call({ account: o.account, data, value: o.value } as never);
      } catch (e2) {
        reason = revertReasonFrom(e2);
      }
    }
    return { ok: false, error: reason ?? (e instanceof BaseError ? friendlyError(e) : "The deployment would fail.") };
  }
}
