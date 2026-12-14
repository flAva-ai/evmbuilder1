import {
    getSolanaConfig,
    type SolanaNetwork,
  } from "./config";
  
  export async function solanaRpc<T>(
    method: string,
    params: unknown[],
    network?: SolanaNetwork
  ): Promise<T> {
    const config = getSolanaConfig(network);
  
    const response = await fetch(config.rpcUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    });
  
    if (!response.ok) {
      throw new Error(`Solana RPC error: ${response.status}`);
    }
  
    const data = await response.json();
  
    if (data.error) {
      throw new Error(data.error.message);
    }
  
    return data.result as T;
  }
  
  export function validAddress(address: string) {
    return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
  }
  
  export function validSignature(signature: string) {
    return /^[1-9A-HJ-NP-Za-km-z]{80,100}$/.test(signature);
  }