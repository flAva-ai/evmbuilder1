import { createHmac, timingSafeEqual } from "node:crypto";
import { authSecret } from "./config";
import { assertPublicHttps } from "./explorer-verify";
import { HttpError } from "./flows-service";

/**
 * Cloud builds for Anchor programs. Vercel can't run the Rust and Solana toolchain, so Flava talks to a
 * builder the operator hosts (see builder/README.md): ANCHOR_BUILDER_URL and ANCHOR_BUILDER_TOKEN.
 */
export const BUILD_LIMITS = { files: 60, totalBytes: 400_000, soBytes: 3_000_000, logChars: 20_000 };

export function builderConfig(): { url: string; token: string } | null {
  const url = process.env.ANCHOR_BUILDER_URL?.trim();
  const token = process.env.ANCHOR_BUILDER_TOKEN?.trim();
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

const sig = (owner: string, id: string) => createHmac("sha256", authSecret()).update(`anchor-build|${owner}|${id}`).digest("base64url").slice(0, 22);
/** Build handles are `${builderId}.${sig}` so one account can't poll another's build. */
export const sealId = (owner: string | null, id: string) => `${id}.${sig(owner ?? "anon", id)}`;
export function openId(owner: string | null, handle: string): string {
  const [id, s] = handle.split(".");
  if (!id || !s || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new HttpError(404, "That build doesn't exist.");
  const a = Buffer.from(s), b = Buffer.from(sig(owner ?? "anon", id));
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(404, "That build doesn't exist.");
  return id;
}

export interface BuildFile { path: string; content: string }

/** Only what `anchor build` needs: source, manifests and the lockfile. Anything else is refused. */
export function parseBuildFiles(raw: unknown): BuildFile[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, "There are no files to build.");
  if (raw.length > BUILD_LIMITS.files) throw new HttpError(400, "That project has too many files to build.");
  let total = 0;
  const seen = new Set<string>();
  const out = raw.map((f) => {
    const x = f as { path?: unknown; content?: unknown };
    const path = typeof x.path === "string" ? x.path : "";
    const content = typeof x.content === "string" ? x.content : "";
    if (!path || path.length > 160 || path.startsWith("/") || path.split("/").some((p) => p === ".." || p === "" || p === ".") || /[\0\\]/.test(path)) throw new HttpError(400, "A file has an invalid path.");
    if (!/^(Anchor\.toml|Cargo\.toml|Cargo\.lock|rust-toolchain(\.toml)?|programs\/[A-Za-z0-9_-]+\/(Cargo\.toml|Xargo\.toml|src\/[A-Za-z0-9_\-/]+\.rs))$/.test(path)) throw new HttpError(400, `${path} isn't part of a program build.`);
    if (seen.has(path)) throw new HttpError(400, `${path} appears twice.`);
    seen.add(path);
    total += Buffer.byteLength(content);
    return { path, content };
  });
  if (total > BUILD_LIMITS.totalBytes) throw new HttpError(400, "That project is too large to build here.");
  if (!out.some((f) => f.path === "Anchor.toml") || !out.some((f) => /^programs\/[^/]+\/src\/lib\.rs$/.test(f.path))) throw new HttpError(400, "A build needs Anchor.toml and programs/<name>/src/lib.rs.");
  return out;
}

async function builder(path: string, init: RequestInit, cfg: { url: string; token: string }) {
  await assertPublicHttps(cfg.url, "builder address");
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(25_000), redirect: "error" });
  } catch {
    throw new HttpError(502, "The build server didn't answer. Try again in a minute.");
  }
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "The build server refused our credentials. The operator needs to check ANCHOR_BUILDER_TOKEN.");
  if (res.status === 429 || res.status === 503) throw new HttpError(503, "The build server is busy. Try again in a minute.");
  const text = await res.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* handled below */ }
  if (!res.ok || !body || typeof body !== "object") throw new HttpError(502, res.status === 404 ? "That build is gone from the build server." : "The build server sent something unexpected.");
  return body as Record<string, unknown>;
}

export async function startBuild(files: BuildFile[]): Promise<string> {
  const cfg = builderConfig();
  if (!cfg) throw new HttpError(501, "Cloud builds aren't set up on this server.", "build_unavailable");
  const b = await builder("/builds", { method: "POST", body: JSON.stringify({ files }) }, cfg);
  if (typeof b.id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(b.id)) throw new HttpError(502, "The build server sent something unexpected.");
  return b.id;
}

export interface BuildStatus {
  status: "queued" | "running" | "done" | "failed";
  log: string;
  /** Present when done: the compiled program, base64. */
  so?: string;
  soName?: string;
  soBytes?: number;
  idl?: unknown;
}

export async function buildStatus(id: string): Promise<BuildStatus> {
  const cfg = builderConfig();
  if (!cfg) throw new HttpError(501, "Cloud builds aren't set up on this server.", "build_unavailable");
  const b = await builder(`/builds/${encodeURIComponent(id)}`, { method: "GET" }, cfg);
  const status = b.status;
  if (status !== "queued" && status !== "running" && status !== "done" && status !== "failed") throw new HttpError(502, "The build server sent something unexpected.");
  const log = typeof b.log === "string" ? b.log.slice(-BUILD_LIMITS.logChars) : "";
  if (status !== "done") return { status, log };
  const so = typeof b.so === "string" ? b.so : "";
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(so)) throw new HttpError(502, "The build finished but the program file was missing.");
  const bytes = Buffer.from(so, "base64");
  if (bytes.length < 4 || bytes.readUInt32BE(0) !== 0x7f454c46) throw new HttpError(502, "The build server returned something that isn't a compiled program.");
  if (bytes.length > BUILD_LIMITS.soBytes) throw new HttpError(413, `The program is ${bytes.length.toLocaleString()} bytes, more than this page can pass along (${BUILD_LIMITS.soBytes.toLocaleString()}). Build it on your machine with anchor build.`);
  const soName = typeof b.soName === "string" && /^[A-Za-z0-9_-]{1,64}\.so$/.test(b.soName) ? b.soName : "program.so";
  return { status, log, so, soName, soBytes: bytes.length, idl: b.idl && typeof b.idl === "object" ? b.idl : undefined };
}
