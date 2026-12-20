import { randomUUID } from "node:crypto";
import { validateSnapshot, type FlowSnapshot } from "@/lib/flow-persistence";
import type { FlowDb, FlowDoc } from "./flow-db";
import { MAX_FLOWS_PER_USER } from "./config";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Machine-readable reason the browser can act on, e.g. "signin_required" or "quota_exceeded". */
    public code?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const strip = (d: FlowDoc) => ({
  id: d._id,
  title: d.title,
  nodes: d.nodes,
  edges: d.edges,
  deployTarget: d.deployTarget,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});

function parseSnapshot(body: unknown): FlowSnapshot {
  const v = validateSnapshot(body);
  if (!v.ok) throw new HttpError(400, v.error);
  return v.value;
}

export async function listFlows(db: FlowDb, owner: string) {
  const rows = await db.listFlows(owner);
  return rows.map((r) => ({ id: r._id, title: r.title, nodeCount: r.nodeCount, updatedAt: r.updatedAt }));
}

export async function getFlow(db: FlowDb, owner: string, id: string) {
  const d = await db.getFlow(owner, id);
  if (!d) throw new HttpError(404, "Flow not found.");
  return strip(d);
}

export async function createFlow(db: FlowDb, owner: string, body: unknown, now = Date.now()) {
  const snap = parseSnapshot(body);
  if ((await db.countFlows(owner)) >= MAX_FLOWS_PER_USER) {
    throw new HttpError(409, `You've reached the limit of ${MAX_FLOWS_PER_USER} saved flows. Delete some to save more.`);
  }
  const doc: FlowDoc = {
    _id: randomUUID(),
    owner,
    title: snap.title,
    nodes: snap.nodes,
    edges: snap.edges,
    deployTarget: snap.deployTarget,
    nodeCount: snap.nodes.length,
    createdAt: now,
    updatedAt: now,
  };
  await db.insertFlow(doc);
  return strip(doc);
}

export async function replaceFlow(db: FlowDb, owner: string, id: string, body: unknown, now = Date.now()) {
  const snap = parseSnapshot(body);
  const ok = await db.updateFlow(owner, id, {
    title: snap.title,
    nodes: snap.nodes,
    edges: snap.edges,
    deployTarget: snap.deployTarget,
    nodeCount: snap.nodes.length,
    updatedAt: now,
  });
  if (!ok) throw new HttpError(404, "Flow not found.");
  return getFlow(db, owner, id);
}

export async function renameFlow(db: FlowDb, owner: string, id: string, body: unknown, now = Date.now()) {
  const title = typeof (body as { title?: unknown })?.title === "string" ? (body as { title: string }).title.trim().slice(0, 120) : "";
  if (!title) throw new HttpError(400, "A title is required.");
  const ok = await db.updateFlow(owner, id, { title, updatedAt: now });
  if (!ok) throw new HttpError(404, "Flow not found.");
}

export async function deleteFlow(db: FlowDb, owner: string, id: string) {
  if (!(await db.deleteFlow(owner, id))) throw new HttpError(404, "Flow not found.");
}
