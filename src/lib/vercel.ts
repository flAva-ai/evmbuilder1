import { guardedFetch } from "@/lib/api-client";

export interface VercelRun {
  state: "queued" | "building" | "ready" | "error" | "canceled";
  url?: string;
  log?: string[];
  inspectorUrl?: string;
}

async function post(path: string, body: unknown) {
  const res = await guardedFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "Something went wrong.");
  return j as VercelRun & { id: string };
}

/** Starts the deployment, then polls until Vercel says it is live or has failed. */
export async function deployToVercel(
  o: { token: string; teamId?: string; name: string; files: { path: string; content: string }[]; env: Record<string, string> },
  onUpdate: (s: VercelRun) => void,
  opts: { pollMs?: number; timeoutMs?: number } = {},
): Promise<VercelRun> {
  const first = await post("/api/vercel-deploy", o);
  onUpdate(first);
  const stop = Date.now() + (opts.timeoutMs ?? 8 * 60_000);
  let cur: VercelRun = first;
  while (cur.state !== "ready" && cur.state !== "error" && cur.state !== "canceled") {
    if (Date.now() > stop) throw new Error("Vercel is still building. Check the deployment in your Vercel dashboard.");
    await new Promise((r) => setTimeout(r, opts.pollMs ?? 3000));
    cur = await post("/api/vercel-deploy/status", { token: o.token, teamId: o.teamId, id: first.id });
    onUpdate(cur);
  }
  return cur;
}
