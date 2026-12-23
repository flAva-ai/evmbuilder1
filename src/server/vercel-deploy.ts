import { HttpError } from "./flows-service";

const BASE = () => (process.env.NODE_ENV !== "production" && process.env.AFB_VERCEL_API) || "https://api.vercel.com";
const MAX_FILES = 300;
const MAX_TOTAL = 3_000_000;

export interface VercelInput {
  token: string;
  teamId?: string;
  name: string;
  files: { path: string; content: string }[];
  env: Record<string, string>;
}

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

/** Checks what the browser sent. Throws HttpError(400) with a plain message. */
export function parseVercelInput(b: Record<string, unknown>): VercelInput {
  const token = clean(b.token, 200);
  if (!token) throw new HttpError(400, "Paste your Vercel token.");
  if (/\s/.test(token)) throw new HttpError(400, "That token has spaces in it. Copy it again.");
  const teamId = clean(b.teamId, 60);
  if (teamId && !/^(team_)?[A-Za-z0-9]+$/.test(teamId)) throw new HttpError(400, "A team id looks like team_xxxxxxxx. Leave it blank to use your personal account.");
  const name = clean(b.name, 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,50}[a-z0-9]$|^[a-z0-9]$/.test(name)) throw new HttpError(400, "Project names use lowercase letters, numbers and dashes.");
  const rawFiles = Array.isArray(b.files) ? b.files : [];
  if (!rawFiles.length) throw new HttpError(400, "There are no files to deploy.");
  if (rawFiles.length > MAX_FILES) throw new HttpError(400, "That project has too many files.");
  let total = 0;
  const seen = new Set<string>();
  const files = rawFiles.map((f) => {
    const x = f as { path?: unknown; content?: unknown };
    const path = typeof x.path === "string" ? x.path : "";
    const content = typeof x.content === "string" ? x.content : "";
    if (!path || path.length > 200 || path.startsWith("/") || path.split("/").some((p) => p === ".." || p === "") || /[\0\\]/.test(path)) throw new HttpError(400, "A file has an invalid path.");
    if ((/^\.env/.test(path.split("/").pop() ?? "") && !/\.example$/.test(path)) || path.startsWith("node_modules/") || path.startsWith(".git/")) throw new HttpError(400, `${path} can't be part of a deployment.`);
    if (seen.has(path)) throw new HttpError(400, `${path} appears twice.`);
    seen.add(path);
    total += Buffer.byteLength(content);
    return { path, content };
  });
  if (total > MAX_TOTAL) throw new HttpError(400, "That project is too large to deploy this way.");
  if (!seen.has("package.json")) throw new HttpError(400, "The project has no package.json.");
  const env: Record<string, string> = {};
  const rawEnv = (b.env && typeof b.env === "object" ? b.env : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(rawEnv).slice(0, 20)) {
    // Only values that ship to the browser anyway. Secrets never go through here.
    if (!/^NEXT_PUBLIC_[A-Z0-9_]{1,60}$/.test(k)) throw new HttpError(400, `${k} isn't allowed. Only NEXT_PUBLIC_ values can be set.`);
    const val = clean(v, 300);
    if (/[\r\n]/.test(val)) throw new HttpError(400, `${k} has a line break in it.`);
    if (val) env[k] = val;
  }
  return { token, teamId: teamId || undefined, name, files, env };
}

const scrub = (s: string, token: string) => s.split(token).join("***").slice(0, 300);

async function vercel(token: string, path: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await fetch(`${BASE()}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers }, redirect: "error", signal: AbortSignal.timeout(25_000) });
  } catch {
    throw new HttpError(502, "Couldn't reach Vercel. Try again in a moment.");
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (res.ok) return body as Record<string, unknown>;
  const msg = ((body as { error?: { message?: string } } | null)?.error?.message ?? "").slice(0, 300);
  if (res.status === 401 || res.status === 403) {
    throw new HttpError(400, /scope|team|forbidden/i.test(msg) ? "That token can't deploy for this account or team. Check the team id, or create the token with the right scope." : "Vercel rejected the token. Create a new one at vercel.com/account/tokens.");
  }
  if (res.status === 402 || res.status === 429) throw new HttpError(400, msg ? scrub(msg, token) : "Vercel says you've hit a plan limit.");
  throw new HttpError(400, msg ? scrub(msg, token) : `Vercel answered ${res.status}.`);
}

const q = (teamId?: string, extra = "") => {
  const p = [extra, teamId ? `teamId=${encodeURIComponent(teamId)}` : ""].filter(Boolean).join("&");
  return p ? `?${p}` : "";
};

export interface DeployState {
  id: string;
  state: "queued" | "building" | "ready" | "error" | "canceled";
  url?: string;
  /** Last build log lines when it failed. */
  log?: string[];
  inspectorUrl?: string;
}

const mapState = (s: unknown): DeployState["state"] => {
  const v = String(s ?? "").toUpperCase();
  return v === "READY" ? "ready" : v === "ERROR" ? "error" : v === "CANCELED" ? "canceled" : v === "BUILDING" || v === "INITIALIZING" ? "building" : "queued";
};

export async function createDeployment(i: VercelInput): Promise<DeployState> {
  const files = i.files.map((f) => ({ file: f.path, data: f.content, encoding: "utf-8" }));
  if (Object.keys(i.env).length) files.push({ file: ".env.production", data: Object.entries(i.env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", encoding: "utf-8" });
  const body = { name: i.name, files, target: "production", projectSettings: { framework: "nextjs" } };
  const r = await vercel(i.token, `/v13/deployments${q(i.teamId, "skipAutoDetectionConfirmation=1")}`, { method: "POST", body: JSON.stringify(body) });
  const id = String(r.id ?? "");
  if (!id) throw new HttpError(502, "Vercel didn't return a deployment.");
  return { id, state: mapState(r.readyState), url: r.url ? `https://${r.url}` : undefined, inspectorUrl: typeof r.inspectorUrl === "string" ? r.inspectorUrl : undefined };
}

export async function deploymentStatus(token: string, teamId: string | undefined, id: string): Promise<DeployState> {
  if (!/^dpl_[A-Za-z0-9]+$/.test(id)) throw new HttpError(400, "That isn't a deployment id.");
  const r = await vercel(token, `/v13/deployments/${id}${q(teamId)}`);
  const state = mapState(r.readyState);
  const out: DeployState = { id, state, url: r.url ? `https://${r.url}` : undefined, inspectorUrl: typeof r.inspectorUrl === "string" ? r.inspectorUrl : undefined };
  if (state === "error") {
    try {
      const ev = (await vercel(token, `/v3/deployments/${id}/events${q(teamId, "limit=60&builds=1")}`)) as unknown;
      const list = (Array.isArray(ev) ? ev : []) as { text?: string; payload?: { text?: string } }[];
      out.log = list.map((e) => e.text ?? e.payload?.text ?? "").filter(Boolean).slice(-15).map((l) => scrub(l, token));
    } catch {
      out.log = [];
    }
  }
  return out;
}
