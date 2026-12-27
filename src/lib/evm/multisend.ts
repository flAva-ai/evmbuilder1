import { parseAbi } from "viem";
import type { AirdropRow } from "./merkle";

/**
 * A tiny, stateless batch sender. It never holds funds between transactions: ether must match msg.value exactly and tokens go
 * straight from the sender to each recipient with the sender's allowance. Nobody (including whoever deployed it) has special rights.
 */
export const MULTISEND_NAME = "Multisend";
export const MULTISEND_SOURCE = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Multisend
/// @notice Send ether or an ERC-20 token to many addresses in one transaction. Holds nothing and has no owner.
contract Multisend {
    using SafeERC20 for IERC20;

    error LengthMismatch();
    error NothingToSend();
    error WrongTotal(uint256 expected, uint256 sent);
    error SendFailed(uint256 index, address to);

    event Sent(address indexed sender, address indexed token, uint256 count, uint256 total);

    /// @notice Send ether to each recipient. msg.value must equal the sum of the amounts.
    function sendEther(address payable[] calldata to, uint256[] calldata amounts) external payable {
        if (to.length != amounts.length) revert LengthMismatch();
        if (to.length == 0) revert NothingToSend();
        uint256 total;
        for (uint256 i = 0; i < to.length; i++) total += amounts[i];
        if (total != msg.value) revert WrongTotal(total, msg.value);
        for (uint256 i = 0; i < to.length; i++) {
            (bool ok, ) = to[i].call{value: amounts[i]}("");
            if (!ok) revert SendFailed(i, to[i]);
        }
        emit Sent(msg.sender, address(0), to.length, total);
    }

    /// @notice Send an ERC-20 token from the caller to each recipient. The caller must have approved this contract for the total.
    function sendToken(IERC20 token, address[] calldata to, uint256[] calldata amounts) external {
        if (to.length != amounts.length) revert LengthMismatch();
        if (to.length == 0) revert NothingToSend();
        uint256 total;
        for (uint256 i = 0; i < to.length; i++) {
            total += amounts[i];
            token.safeTransferFrom(msg.sender, to[i], amounts[i]);
        }
        emit Sent(msg.sender, address(token), to.length, total);
    }
}
`;

export const MULTISEND_ABI = parseAbi([
  "function sendEther(address[] to, uint256[] amounts) payable",
  "function sendToken(address token, address[] to, uint256[] amounts)",
  "event Sent(address indexed sender, address indexed token, uint256 count, uint256 total)",
  "error LengthMismatch()",
  "error NothingToSend()",
  "error WrongTotal(uint256 expected, uint256 sent)",
  "error SendFailed(uint256 index, address to)",
]);
export const ERC20_ABI = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
]);

export const BATCH_DEFAULT = { ether: 100, token: 100 } as const;

export function chunkRows(rows: AirdropRow[], size: number): AirdropRow[][] {
  const n = Math.max(1, Math.floor(size));
  const out: AirdropRow[][] = [];
  for (let i = 0; i < rows.length; i += n) out.push(rows.slice(i, i + n));
  return out;
}
export const sumRows = (rows: AirdropRow[]) => rows.reduce((a, r) => a + r.amount, BigInt(0));

/** Sending ether to a contract address can fail or be absorbed, so warn about it before the person sends. */
export function etherToContractNote(codeFlags: Record<string, boolean>): string | null {
  const n = Object.values(codeFlags).filter(Boolean).length;
  return n ? `${n} recipient${n === 1 ? " is a contract" : "s are contracts"}. If a contract refuses ether the whole batch is cancelled.` : null;
}

/* Where this person deployed Multisend on each chain (browser only; the address is public, nothing secret). */
const KEY = "afb.multisend.v1";
export function knownMultisend(chainId: number): string {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
    return m[String(chainId)] ?? "";
  } catch {
    return "";
  }
}
export function rememberMultisend(chainId: number, address: string) {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
    m[String(chainId)] = address;
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* storage unavailable: the person can paste the address next time */
  }
}

/** Plain-language reason a Multisend call would fail (or null when it is something else). */
export function multisendReason(e: unknown): string | null {
  const hit = (e as { walk?: (f: (x: unknown) => boolean) => unknown } | null)?.walk?.((x) => Boolean((x as { data?: { errorName?: string } })?.data?.errorName)) as { data?: { errorName?: string; args?: unknown[] } } | undefined;
  const d = hit?.data;
  if (!d?.errorName) return null;
  const a = d.args ?? [];
  switch (d.errorName) {
    case "WrongTotal":
      return "The ether sent doesn't match the total of the amounts.";
    case "SendFailed":
      return `Recipient ${Number(a[0]) + 1} (${String(a[1])}) refused the ether, so the whole batch would be cancelled. Remove it and try again.`;
    case "LengthMismatch":
      return "The address and amount lists are different lengths.";
    case "NothingToSend":
      return "There is nothing to send.";
    default:
      return null;
  }
}
