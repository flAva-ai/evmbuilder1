"use client";

import { createContext, useContext } from "react";
import type { NodeIssues } from "@/lib/solana/anchor-compiler";

export interface SolanaCompileInfo {
  issues: Record<string, NodeIssues>;
  accountSizes: Record<string, number>;
}

export const SolanaCompileContext = createContext<SolanaCompileInfo>({ issues: {}, accountSizes: {} });

export function useNodeIssues(id: string): NodeIssues {
  return useContext(SolanaCompileContext).issues[id] ?? { errors: [], warnings: [] };
}
export function useAccountSizes() {
  return useContext(SolanaCompileContext).accountSizes;
}
