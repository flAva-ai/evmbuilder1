import { useAuthStore } from "@/lib/auth-store";

export interface DeploymentRecord {
  _id: string;
  family: "evm" | "solana";
  network: string;
  networkLabel: string;
  rpcUrl?: string;
  chainId?: number;
  address: string;
  name: string;
  label?: string;
  txHash?: string;
  abi?: unknown[];
  createdAt: number;
}
export type NewDeployment = Omit<DeploymentRecord, "_id" | "createdAt">;
export interface DeploymentList {
  deployments: DeploymentRecord[];
  watching: Record<string, number>;
  limit: number;
}

const json = { "Content-Type": "application/json" };

/**
 * Adds a deployment to the signed-in person's dashboard. Fire and forget: a deployment must never look failed because the
 * dashboard couldn't be updated, and without an account there is no dashboard to update.
 */
export function recordDeployment(d: NewDeployment): void {
  const st = useAuthStore.getState();
  if (!st.configured || !st.address) return;
  void fetch("/api/deployments", { method: "POST", headers: json, body: JSON.stringify(d) }).catch(() => undefined);
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(body?.error ?? "Something went wrong.");
  return body as T;
}
export const fetchDeployments = () => call<DeploymentList>("/api/deployments");
export const addDeployment = (d: NewDeployment) => call<DeploymentRecord>("/api/deployments", { method: "POST", headers: json, body: JSON.stringify(d) });
export const removeDeployment = (id: string) => call<{ ok: true }>(`/api/deployments/${id}`, { method: "DELETE" });
export const renameDeployment = (id: string, label: string) => call<{ ok: true }>(`/api/deployments/${id}`, { method: "PATCH", headers: json, body: JSON.stringify({ label }) });
