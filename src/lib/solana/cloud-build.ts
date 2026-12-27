import type { AnchorResult } from "./anchor-compiler";
import { anchorProjectFiles } from "./anchor-project";

export async function cloudBuildAvailable(): Promise<boolean> {
  try {
    const r = await fetch("/api/solana/build");
    return r.ok && !!((await r.json()) as { available?: boolean }).available;
  } catch {
    return false;
  }
}

const BUILD_FILE = /^(Anchor\.toml|Cargo\.toml|Cargo\.lock|rust-toolchain(\.toml)?|programs\/[A-Za-z0-9_-]+\/(Cargo\.toml|Xargo\.toml|src\/[A-Za-z0-9_\-/]+\.rs))$/;

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(body?.error ?? `The server answered ${res.status}.`);
  return body as T;
}

export interface CloudBuilt { name: string; bytes: Uint8Array }

/** Sends the generated project to the build server and waits for the compiled program. */
export async function buildInCloud(result: AnchorResult, onLog: (log: string, status: string) => void, signal?: AbortSignal): Promise<CloudBuilt> {
  const files = anchorProjectFiles(result).filter((f) => BUILD_FILE.test(f.path)).map((f) => ({ path: f.path, content: f.content }));
  const { id } = await json<{ id: string }>(await fetch("/api/solana/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ files }), signal }));
  const started = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 2500));
    if (signal?.aborted) throw new Error("Stopped.");
    if (Date.now() - started > 20 * 60_000) throw new Error("The build is taking too long. Try again later.");
    const s = await json<{ status: string; log: string; so?: string; soName?: string }>(await fetch(`/api/solana/build/${encodeURIComponent(id)}`, { signal }));
    onLog(s.log, s.status);
    if (s.status === "failed") throw new Error("The build failed. The log above says why.");
    if (s.status === "done" && s.so) {
      const bin = atob(s.so);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { name: s.soName ?? `${result.programName}.so`, bytes };
    }
  }
}
