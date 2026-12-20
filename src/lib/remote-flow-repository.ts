import type { FlowRepository, FlowSnapshot, SavedFlow, SavedFlowSummary } from "@/lib/flow-persistence";
import { localRepository, validateSnapshot } from "@/lib/flow-persistence";

export class RemoteError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      credentials: "same-origin",
    });
  } catch {
    throw new RemoteError("Couldn't reach the server. Check your connection and try again.", 0);
  }
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new RemoteError(body?.error ?? `The server answered ${res.status}.`, res.status);
  return body as T;
}

/** Flows stored in the user's account (MongoDB behind /api/flows). The draft always stays in this browser. */
export class RemoteFlowRepository implements FlowRepository {
  constructor(private onSignedOut: () => void = () => undefined) {}

  private async guard<T>(p: Promise<T>): Promise<T> {
    try {
      return await p;
    } catch (e) {
      if (e instanceof RemoteError && e.status === 401) this.onSignedOut();
      throw e;
    }
  }

  list() {
    return this.guard(call<SavedFlowSummary[]>("/api/flows"));
  }

  async get(id: string) {
    try {
      const raw = await this.guard(call<SavedFlow>(`/api/flows/${encodeURIComponent(id)}`));
      const v = validateSnapshot(raw);
      if (!v.ok) throw new RemoteError("That saved flow is damaged.", 0);
      return { ...raw, ...v.value };
    } catch (e) {
      if (e instanceof RemoteError && e.status === 404) return null;
      throw e;
    }
  }

  save(snapshot: FlowSnapshot, id?: string) {
    const body = JSON.stringify({
      title: snapshot.title,
      deployTarget: snapshot.deployTarget,
      nodes: snapshot.nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, data: n.data })),
      edges: snapshot.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle, type: e.type, animated: e.animated, style: e.style })),
    });
    return this.guard(
      id
        ? call<SavedFlow>(`/api/flows/${encodeURIComponent(id)}`, { method: "PUT", body })
        : call<SavedFlow>("/api/flows", { method: "POST", body }),
    );
  }

  async rename(id: string, title: string) {
    await this.guard(call(`/api/flows/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ title }) }));
  }

  async remove(id: string) {
    await this.guard(call(`/api/flows/${encodeURIComponent(id)}`, { method: "DELETE" }));
  }

  loadDraft() {
    return localRepository.loadDraft();
  }
  saveDraft(s: FlowSnapshot | null) {
    return localRepository.saveDraft(s);
  }
}
