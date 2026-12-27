// Flava's reference Anchor build server. Zero dependencies. See README.md before running it anywhere.
import http from "node:http";
import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const PORT = Number(process.env.PORT ?? 8787);
const TOKEN = process.env.BUILDER_TOKEN ?? "";
const MAX_RUNNING = Number(process.env.MAX_RUNNING ?? 2);
const TIMEOUT_MS = Number(process.env.BUILD_TIMEOUT_MS ?? 15 * 60_000);
const KEEP_MS = 30 * 60_000;
const ANCHOR = process.env.ANCHOR_BIN ?? "anchor";
if (TOKEN.length < 24) { console.error("Set BUILDER_TOKEN to a random string of at least 24 characters."); process.exit(1); }

const jobs = new Map();
const running = () => [...jobs.values()].filter((j) => j.status === "running").length;
const authed = (req) => {
  const h = req.headers.authorization ?? "";
  const a = Buffer.from(h), b = Buffer.from(`Bearer ${TOKEN}`);
  return a.length === b.length && timingSafeEqual(a, b);
};
const send = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const okPath = (p) => /^(Anchor\.toml|Cargo\.toml|Cargo\.lock|rust-toolchain(\.toml)?|programs\/[A-Za-z0-9_-]+\/(Cargo\.toml|Xargo\.toml|src\/[A-Za-z0-9_\-/]+\.rs))$/.test(p) && !p.includes("..");

async function runJob(job, files) {
  job.status = "running";
  const dir = path.join(tmpdir(), `afb-build-${job.id}`);
  job.dir = dir;
  try {
    for (const f of files) { const full = path.join(dir, f.path); await mkdir(path.dirname(full), { recursive: true }); await writeFile(full, f.content); }
    const code = await new Promise((resolve) => {
      const child = spawn(ANCHOR, ["build"], { cwd: dir, env: { PATH: process.env.PATH, HOME: process.env.HOME, CARGO_HOME: process.env.CARGO_HOME, RUSTUP_HOME: process.env.RUSTUP_HOME }, stdio: ["ignore", "pipe", "pipe"], detached: true });
      const add = (d) => { job.log = (job.log + d.toString()).slice(-60_000); };
      child.stdout.on("data", add); child.stderr.on("data", add);
      const t = setTimeout(() => { job.log += "\nBuild stopped: it took too long.\n"; try { process.kill(-child.pid, "SIGKILL"); } catch {} }, TIMEOUT_MS);
      child.on("error", (e) => { job.log += `\nCouldn't start ${ANCHOR}: ${e.message}\n`; clearTimeout(t); resolve(127); });
      child.on("close", (c) => { clearTimeout(t); resolve(c ?? 1); });
    });
    if (code !== 0) { job.status = "failed"; return; }
    const out = path.join(dir, "target", "deploy");
    const so = (await readdir(out).catch(() => [])).find((n) => n.endsWith(".so"));
    if (!so) { job.log += "\nThe build finished but produced no .so file.\n"; job.status = "failed"; return; }
    job.so = (await readFile(path.join(out, so))).toString("base64");
    job.soName = so;
    const idlDir = path.join(dir, "target", "idl");
    const idl = (await readdir(idlDir).catch(() => [])).find((n) => n.endsWith(".json"));
    if (idl) { try { job.idl = JSON.parse(await readFile(path.join(idlDir, idl), "utf8")); } catch {} }
    job.status = "done";
  } catch (e) {
    job.log += `\n${e.message}\n`; job.status = "failed";
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    setTimeout(() => jobs.delete(job.id), KEEP_MS).unref();
  }
}

http.createServer((req, res) => {
  if (!authed(req)) return send(res, 401, { error: "unauthorized" });
  const m = /^\/builds(?:\/([A-Za-z0-9_-]+))?$/.exec(req.url ?? "");
  if (!m) return send(res, 404, { error: "not found" });
  if (req.method === "GET" && m[1]) {
    const j = jobs.get(m[1]);
    if (!j) return send(res, 404, { error: "no such build" });
    return send(res, 200, { status: j.status, log: j.log, ...(j.status === "done" ? { so: j.so, soName: j.soName, idl: j.idl } : {}) });
  }
  if (req.method === "POST" && !m[1]) {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > 1_000_000) { send(res, 413, { error: "too large" }); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      let body; try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { return send(res, 400, { error: "bad json" }); }
      const files = Array.isArray(body?.files) ? body.files : [];
      if (!files.length || files.length > 100 || files.some((f) => typeof f?.path !== "string" || typeof f?.content !== "string" || !okPath(f.path))) return send(res, 400, { error: "bad files" });
      if (running() >= MAX_RUNNING) return send(res, 503, { error: "busy" });
      const job = { id: randomBytes(18).toString("base64url"), status: "queued", log: "", so: null };
      jobs.set(job.id, job);
      void runJob(job, files);
      send(res, 202, { id: job.id });
    });
    return;
  }
  send(res, 405, { error: "method not allowed" });
}).listen(PORT, () => console.log(`Anchor builder listening on :${PORT}`));
