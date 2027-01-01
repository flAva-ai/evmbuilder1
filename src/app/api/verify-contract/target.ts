import { HttpError } from "@/server/flows-service";
import type { Provider, VerifyTarget } from "@/server/explorer-verify";

export const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

export function parseTarget(b: Record<string, unknown>): VerifyTarget {
  const provider = b.provider as Provider;
  if (provider !== "etherscan" && provider !== "snowtrace" && provider !== "sourcify" && provider !== "custom") throw new HttpError(400, "Pick an explorer.");
  const chainId = Number(b.chainId);
  if (!Number.isInteger(chainId) || chainId <= 0) throw new HttpError(400, "Missing chain.");
  const apiKey = str(b.apiKey, 200);
  if (apiKey === null || (provider !== "snowtrace" && provider !== "sourcify" && apiKey.trim() === "")) throw new HttpError(400, "Enter your explorer API key.");
  return { provider, chainId, apiKey: apiKey.trim() || "API_KEY_PLACEHOLDER", apiUrl: str(b.apiUrl, 300) ?? undefined };
}
