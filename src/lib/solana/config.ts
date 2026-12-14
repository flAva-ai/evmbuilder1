export type SolanaNetwork =
  | "devnet"
  | "testnet"
  | "mainnet-beta";

const NETWORKS = {
  devnet: {
    name: "Solana Devnet",
    rpc: "https://api.devnet.solana.com",
  },
  testnet: {
    name: "Solana Testnet",
    rpc: "https://api.testnet.solana.com",
  },
  "mainnet-beta": {
    name: "Solana Mainnet Beta",
    rpc: "https://api.mainnet-beta.solana.com",
  },
} as const;

export function getNetwork(value?: string | null): SolanaNetwork {
  const network =
    value ??
    process.env.SOLANA_DEFAULT_NETWORK ??
    "devnet";

  if (network in NETWORKS) {
    return network as SolanaNetwork;
  }

  throw new Error("Invalid Solana network.");
}

export function getSolanaConfig(network?: string | null) {
  const selected = getNetwork(network);

  const envRpc = {
    devnet: process.env.SOLANA_DEVNET_RPC_URL,
    testnet: process.env.SOLANA_TESTNET_RPC_URL,
    "mainnet-beta": process.env.SOLANA_MAINNET_RPC_URL,
  }[selected];

  return {
    network: selected,
    rpcUrl: envRpc || NETWORKS[selected].rpc,
  };
}