import { randomUUID } from "node:crypto";
import { createPublicClient, decodeEventLog, formatEther, getAddress, http, isAddress, parseEther, type Abi, type Hex } from "viem";
import { CHAIN_BY_KEY } from "@/lib/chains";
import { ADMIN_SLOT, IMPLEMENTATION_SLOT, UUPS_ABI, classifyProxy } from "@/lib/evm/upgrade";
import type { AlertDoc, FlowDb, MonitorDoc, MonitorKind } from "./flow-db";
import { HttpError } from "./flows-service";
import { assertPublicHttps } from "./explorer-verify";
import { base58Decode, base58Encode } from "./base58";
import { CLUSTERS, rpc, type Cluster } from "./helius";

export const MONITOR_KINDS: Record<"evm" | "solana", MonitorKind[]> = { evm: ["events", "control", "balance"], solana: ["program", "balance", "activity"] };
const MAX_ABI_BYTES = 100_000;
const MAX_LOG_WINDOW = BigInt(2000);

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type MonitorInput = Pick<MonitorDoc, "name" | "family" | "network" | "rpcUrl" | "chainId" | "target" | "kind" | "params" | "webhook">;

/** Checks everything the browser sent. Throws HttpError(400) with a plain message. */
export async function parseMonitorInput(raw: unknown): Promise<MonitorInput> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const family = b.family === "solana" ? "solana" : b.family === "evm" ? "evm" : null;
  if (!family) throw new HttpError(400, "Pick EVM or Solana.");
  const kind = str(b.kind, 20) as MonitorKind;
  if (!MONITOR_KINDS[family].includes(kind)) throw new HttpError(400, "That kind of monitor isn't available for this chain.");
  const name = str(b.name, 60) || "Monitor";
  const target = str(b.target, 64);
  const network = str(b.network, 40);
  let rpcUrl: string | undefined;
  let chainId: number | undefined;
  if (family === "evm") {
    if (!isAddress(target)) throw new HttpError(400, "Enter the contract address (0x…).");
    if (network === "custom") {
      rpcUrl = str(b.rpcUrl, 300);
      chainId = Number(b.chainId);
      if (!rpcUrl) throw new HttpError(400, "Enter the RPC address for your network.");
      if (!Number.isInteger(chainId) || chainId <= 0) throw new HttpError(400, "Enter the chain id of your network.");
      await assertPublicHttps(rpcUrl, "RPC address");
    } else if (!CHAIN_BY_KEY[network]) throw new HttpError(400, "Pick a network.");
    else if (CHAIN_BY_KEY[network].disabled) throw new HttpError(400, "That network is switched off right now.");
  } else {
    if (!CLUSTERS.includes(network as Cluster)) throw new HttpError(400, "Pick devnet, testnet or mainnet.");
    const d = base58Decode(target);
    if (!d || d.length !== 32) throw new HttpError(400, "Enter a valid Solana address.");
  }
  const webhook = str(b.webhook, 500);
  if (!webhook) throw new HttpError(400, "Enter a webhook address (Slack, Discord or your own) to send alerts to.");
  await assertPublicHttps(webhook, "webhook address");

  const p = (b.params ?? {}) as Record<string, unknown>;
  const params: MonitorDoc["params"] = {};
  if (kind === "events") {
    const abi = str(p.abi, MAX_ABI_BYTES + 1);
    if (abi.length > MAX_ABI_BYTES) throw new HttpError(400, "That ABI is too large.");
    if (abi) {
      try {
        if (!Array.isArray(JSON.parse(abi))) throw new Error();
      } catch {
        throw new HttpError(400, "The ABI must be a JSON array.");
      }
      params.abi = abi;
    }
    const events = Array.isArray(p.events) ? p.events.map((e) => str(e, 80)).filter((e) => /^[A-Za-z_]\w*$/.test(e)).slice(0, 20) : [];
    if (events.length) {
      if (!params.abi) throw new HttpError(400, "To watch particular events, paste the contract's ABI so they can be named.");
      params.events = events;
    }
  }
  if (kind === "balance") {
    const t = str(p.threshold, 30);
    if (!/^\d+(\.\d+)?$/.test(t)) throw new HttpError(400, "Enter the balance to watch for, as a number.");
    params.threshold = t;
    params.direction = p.direction === "above" ? "above" : "below";
  }
  if (kind === "activity") params.failedOnly = p.failedOnly === true;
  return { name, family, network, ...(rpcUrl ? { rpcUrl } : {}), ...(chainId ? { chainId } : {}), target: family === "evm" ? getAddress(target) : target, kind, params, webhook };
}

/* ------------------------------ delivery ------------------------------ */

export async function sendWebhook(url: string, payload: { text: string; monitor: string; link?: string; network: string; target: string }): Promise<string | null> {
  try {
    await assertPublicHttps(url, "webhook address");
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // `text` is what Slack reads, `content` is what Discord reads; other receivers get the rest.
      body: JSON.stringify({ text: payload.text, content: payload.text, monitor: payload.monitor, network: payload.network, target: payload.target, link: payload.link ?? null }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? null : `The webhook answered ${res.status}.`;
  } catch (e) {
    return e instanceof HttpError ? e.message : "Couldn't reach the webhook.";
  }
}

/* ------------------------------ evaluators ------------------------------ */

interface Hit {
  message: string;
  link?: string;
}
interface Outcome {
  hits: Hit[];
  state: Partial<MonitorDoc["state"]>;
}

const short = (a: string) => (a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a);

function evmClient(m: MonitorDoc) {
  if (m.network === "custom") return createPublicClient({ transport: http(m.rpcUrl) });
  const c = CHAIN_BY_KEY[m.network];
  if (!c) throw new Error("Unknown network.");
  return createPublicClient({ chain: c.chain, transport: http(c.rpcUrl) });
}
const explorerTx = (m: MonitorDoc, hash: string) => (CHAIN_BY_KEY[m.network] ? `${CHAIN_BY_KEY[m.network].explorer}/tx/${hash}` : undefined);

const plain = (v: unknown): string => (typeof v === "bigint" ? v.toString() : Array.isArray(v) ? `[${v.map(plain).join(", ")}]` : typeof v === "string" ? (v.length > 20 && v.startsWith("0x") ? short(v) : v) : JSON.stringify(v));

async function evmEvents(m: MonitorDoc): Promise<Outcome> {
  const pc = evmClient(m);
  const latest = await pc.getBlockNumber();
  if (m.state.cursor === undefined) return { hits: [], state: { cursor: latest.toString() } };
  const from = BigInt(m.state.cursor) + BigInt(1);
  if (from > latest) return { hits: [], state: {} };
  const to = latest - from > MAX_LOG_WINDOW ? from + MAX_LOG_WINDOW : latest;
  const logs = await pc.getLogs({ address: getAddress(m.target), fromBlock: from, toBlock: to });
  const abi = m.params.abi ? (JSON.parse(m.params.abi) as Abi) : null;
  const rows = logs.map((l) => {
    if (!abi) return { name: null as string | null, args: "", log: l };
    try {
      const d = decodeEventLog({ abi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
      const a = d.args as unknown;
      const args = Array.isArray(a) ? a.map(plain).join(", ") : a && typeof a === "object" ? Object.entries(a as Record<string, unknown>).map(([k, v]) => `${k}=${plain(v)}`).join(", ") : "";
      return { name: String(d.eventName), args, log: l };
    } catch {
      return { name: null, args: "", log: l };
    }
  });
  const want = m.params.events;
  const shown = want?.length ? rows.filter((r) => r.name && want.includes(r.name)) : rows;
  const state = { cursor: to.toString() };
  if (!shown.length) return { hits: [], state };
  const lines = shown.slice(0, 5).map((r) => `${r.name ?? `event ${short(r.log.topics[0] ?? "")}`}${r.args ? `(${r.args})` : ""}`);
  const more = shown.length > 5 ? ` and ${shown.length - 5} more` : "";
  return { hits: [{ message: `${shown.length} new event${shown.length === 1 ? "" : "s"} on ${short(m.target)}: ${lines.join("; ")}${more}`, link: explorerTx(m, shown[0].log.transactionHash) }], state };
}

async function evmControl(m: MonitorDoc): Promise<Outcome> {
  const pc = evmClient(m);
  const a = getAddress(m.target);
  const [i, ad] = await Promise.all([pc.getStorageAt({ address: a, slot: IMPLEMENTATION_SLOT }), pc.getStorageAt({ address: a, slot: ADMIN_SLOT })]);
  const c = classifyProxy(i ?? null, ad ?? null);
  let owner = "";
  try {
    owner = (await pc.readContract({ address: a, abi: UUPS_ABI, functionName: "owner" })) as string;
  } catch {
    owner = "";
  }
  const impl = c.kind === "none" ? "" : c.implementation;
  const admin = c.kind === "none" ? "" : c.admin;
  const now = JSON.stringify([impl.toLowerCase(), admin.toLowerCase(), owner.toLowerCase()]);
  if (m.state.value === undefined) return { hits: [], state: { value: now } };
  if (m.state.value === now) return { hits: [], state: {} };
  const [pi, pa, po] = JSON.parse(m.state.value) as string[];
  const changes: string[] = [];
  if (pi !== impl.toLowerCase()) changes.push(`implementation ${pi ? short(pi) : "none"} → ${impl ? short(impl) : "none"}`);
  if (pa !== admin.toLowerCase()) changes.push(`proxy admin ${pa ? short(pa) : "none"} → ${admin ? short(admin) : "none"}`);
  if (po !== owner.toLowerCase()) changes.push(`owner ${po ? short(po) : "none"} → ${owner ? short(owner) : "none"}`);
  return { hits: [{ message: `Control of ${short(m.target)} changed: ${changes.join("; ")}` }], state: { value: now } };
}

function crossing(now: boolean, prev: string | undefined): boolean {
  return now && prev !== "hit";
}

async function evmBalance(m: MonitorDoc): Promise<Outcome> {
  const bal = await evmClient(m).getBalance({ address: getAddress(m.target) });
  const t = parseEther(m.params.threshold ?? "0");
  const hit = m.params.direction === "above" ? bal > t : bal < t;
  const sym = CHAIN_BY_KEY[m.network]?.chain.nativeCurrency.symbol ?? "native token";
  return { hits: crossing(hit, m.state.value) ? [{ message: `Balance of ${short(m.target)} is ${formatEther(bal)} ${sym}, ${m.params.direction === "above" ? "above" : "below"} your ${m.params.threshold} threshold.` }] : [], state: { value: hit ? "hit" : "ok" } };
}

const u64 = (d: Uint8Array, o: number) => Number(new DataView(d.buffer, d.byteOffset).getBigUint64(o, true));
const u32 = (d: Uint8Array, o: number) => new DataView(d.buffer, d.byteOffset).getUint32(o, true);

async function account(cluster: Cluster, addr: string): Promise<Uint8Array | null> {
  const { result } = await rpc<{ value: { data: [string, string] } | null }>(cluster, "getAccountInfo", [addr, { encoding: "base64", commitment: "confirmed" }]);
  return result.value ? new Uint8Array(Buffer.from(result.value.data[0], "base64")) : null;
}

async function solProgram(m: MonitorDoc): Promise<Outcome> {
  const cluster = m.network as Cluster;
  const prog = await account(cluster, m.target);
  if (!prog) throw new Error("No program found at that address on this network.");
  if (prog.length < 36 || u32(prog, 0) !== 2) throw new Error("That address isn't an upgradeable program.");
  const pd = await account(cluster, base58Encode(prog.slice(4, 36)));
  if (!pd || pd.length < 45 || u32(pd, 0) !== 3) throw new Error("The program's data account couldn't be read.");
  const slot = u64(pd, 4);
  const auth = pd[12] === 1 ? base58Encode(pd.slice(13, 45)) : "none";
  const now = `${slot}|${auth}`;
  if (m.state.value === undefined) return { hits: [], state: { value: now } };
  if (m.state.value === now) return { hits: [], state: {} };
  const [ps, pa] = m.state.value.split("|");
  const changes: string[] = [];
  if (pa !== auth) changes.push(auth === "none" ? `upgrade authority removed (the program is now immutable; was ${short(pa)})` : `upgrade authority ${pa === "none" ? "none" : short(pa)} → ${short(auth)}`);
  if (ps !== String(slot)) changes.push(`program was redeployed (slot ${ps} → ${slot})`);
  return { hits: [{ message: `Program ${short(m.target)} changed: ${changes.join("; ")}`, link: `https://explorer.solana.com/address/${m.target}${cluster === "mainnet" ? "" : `?cluster=${cluster}`}` }], state: { value: now } };
}

async function solBalance(m: MonitorDoc): Promise<Outcome> {
  const { result } = await rpc<{ value: number }>(m.network as Cluster, "getBalance", [m.target, { commitment: "confirmed" }]);
  const sol = result.value / 1e9;
  const t = Number(m.params.threshold ?? "0");
  const hit = m.params.direction === "above" ? sol > t : sol < t;
  return { hits: crossing(hit, m.state.value) ? [{ message: `Balance of ${short(m.target)} is ${sol} SOL, ${m.params.direction === "above" ? "above" : "below"} your ${m.params.threshold} threshold.` }] : [], state: { value: hit ? "hit" : "ok" } };
}

async function solActivity(m: MonitorDoc): Promise<Outcome> {
  const cluster = m.network as Cluster;
  const opts: Record<string, unknown> = { limit: 50, commitment: "confirmed" };
  if (m.state.cursor) opts.until = m.state.cursor;
  const { result } = await rpc<{ signature: string; err: unknown }[]>(cluster, "getSignaturesForAddress", [m.target, opts]);
  if (!result.length) return { hits: [], state: {} };
  const state = { cursor: result[0].signature };
  if (!m.state.cursor) return { hits: [], state };
  const pool = m.params.failedOnly ? result.filter((r) => r.err) : result;
  if (!pool.length) return { hits: [], state };
  const failed = result.filter((r) => r.err).length;
  const suffix = cluster === "mainnet" ? "" : `?cluster=${cluster}`;
  return { hits: [{ message: `${pool.length} new ${m.params.failedOnly ? "failed " : ""}transaction${pool.length === 1 ? "" : "s"} on ${short(m.target)}${failed && !m.params.failedOnly ? ` (${failed} failed)` : ""}`, link: `https://explorer.solana.com/tx/${pool[0].signature}${suffix}` }], state };
}

async function evaluate(m: MonitorDoc): Promise<Outcome> {
  if (m.family === "evm") return m.kind === "events" ? evmEvents(m) : m.kind === "control" ? evmControl(m) : evmBalance(m);
  return m.kind === "program" ? solProgram(m) : m.kind === "balance" ? solBalance(m) : solActivity(m);
}

/* ------------------------------ runner ------------------------------ */

const scrub = (s: string) => s.replace(/api-key=[^&\s"')]+/gi, "api-key=***").replace(/https?:\/\/\S+/g, "[url]").slice(0, 200);

/** Checks one monitor, sends its alerts and saves what it saw. Never throws. */
export async function checkMonitor(db: FlowDb, m: MonitorDoc, now = Date.now()): Promise<{ alerts: number; error: string | null }> {
  let out: Outcome;
  try {
    out = await evaluate(m);
  } catch (e) {
    const raw = (e as { shortMessage?: string })?.shortMessage ?? (e instanceof Error ? e.message : "Check failed.");
    const msg = scrub(raw.split("\n")[0] ?? "Check failed.");
    await db.updateMonitor(m.owner, m._id, { state: { ...m.state, lastRunAt: now, lastError: msg, runs: (m.state.runs ?? 0) + 1 } });
    return { alerts: 0, error: msg };
  }
  for (const h of out.hits) {
    const err = await sendWebhook(m.webhook, { text: `[Flava] ${m.name}: ${h.message}${h.link ? ` ${h.link}` : ""}`, monitor: m.name, link: h.link, network: m.network, target: m.target });
    const doc: AlertDoc = { _id: randomUUID(), owner: m.owner, monitorId: m._id, monitorName: m.name, at: now, message: h.message, ...(h.link ? { link: h.link } : {}), delivered: !err, ...(err ? { deliveryError: err } : {}) };
    await db.insertAlert(doc);
  }
  await db.updateMonitor(m.owner, m._id, { state: { ...m.state, ...out.state, lastRunAt: now, lastError: null, runs: (m.state.runs ?? 0) + 1 } });
  return { alerts: out.hits.length, error: null };
}

/** The scheduled run: every enabled monitor, a few at a time. */
export async function runDueMonitors(db: FlowDb, limit = 300, now = Date.now()) {
  const list = await db.dueMonitors(limit);
  let alerts = 0;
  let errors = 0;
  for (let i = 0; i < list.length; i += 6) {
    const res = await Promise.all(list.slice(i, i + 6).map((m) => checkMonitor(db, m, now)));
    for (const r of res) {
      alerts += r.alerts;
      if (r.error) errors++;
    }
  }
  return { checked: list.length, alerts, errors };
}
