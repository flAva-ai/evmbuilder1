import { localRepository, validateSnapshot, type FlowSnapshot } from "@/lib/flow-persistence";
import { useFlowStore } from "@/lib/flow-store";
import type { NewDeployment } from "@/lib/deployments";

export type TeamRole = "admin" | "editor" | "viewer";
export interface TeamSummary { id: string; name: string; role: TeamRole; members: number; createdAt: number }
export interface TeamList { teams: TeamSummary[]; canCreate: boolean; limits: { createdPerPerson: number; members: number; items: number; inviteDays: number } }
export interface TeamItem { id: string; kind: "flow" | "deployment"; title: string; sharedBy: string; createdAt: number }
export interface TeamDetail {
  team: { id: string; name: string; createdAt: number };
  role: TeamRole;
  you: string;
  members: { member: string; role: TeamRole; addedAt: number }[];
  items: TeamItem[];
  activity: { at: number; actor: string; text: string }[];
  invites: { code: string; role: TeamRole; expiresAt: number }[];
  limits: TeamList["limits"];
}

const json = { "Content-Type": "application/json" };
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(body?.error ?? "Something went wrong.");
  return body as T;
}
const post = (url: string, b: unknown) => call<never>(url, { method: "POST", headers: json, body: JSON.stringify(b) });

export const fetchTeams = () => call<TeamList>("/api/teams");
export const createTeam = (name: string) => post("/api/teams", { name }) as Promise<{ id: string; name: string }>;
export const fetchTeam = (id: string) => call<TeamDetail>(`/api/teams/${id}`);
export const deleteTeam = (id: string) => call<{ ok: true }>(`/api/teams/${id}`, { method: "DELETE" });
export const joinTeam = (code: string) => post("/api/teams/join", { code }) as Promise<{ id: string; name: string; role: TeamRole; already: boolean }>;
export const createInvite = (id: string, role: TeamRole) => post(`/api/teams/${id}/invites`, { role }) as Promise<{ code: string; role: TeamRole; expiresAt: number }>;
export const cancelInvite = (id: string, code: string) => call<{ ok: true }>(`/api/teams/${id}/invites?code=${encodeURIComponent(code)}`, { method: "DELETE" });
export const setRole = (id: string, member: string, role: TeamRole) => call<{ ok: true }>(`/api/teams/${id}/members/${encodeURIComponent(member)}`, { method: "PATCH", headers: json, body: JSON.stringify({ role }) });
export const removeMember = (id: string, member: string) => call<{ ok: true }>(`/api/teams/${id}/members/${encodeURIComponent(member)}`, { method: "DELETE" });
export const shareDeployment = (id: string, deploymentId: string) => post(`/api/teams/${id}/items`, { kind: "deployment", deploymentId });
export const removeItem = (id: string, itemId: string) => call<{ ok: true }>(`/api/teams/${id}/items/${itemId}`, { method: "DELETE" });
export const fetchItem = (id: string, itemId: string) => call<{ id: string; kind: "flow" | "deployment"; title: string; sharedBy: string; payload: unknown }>(`/api/teams/${id}/items/${itemId}`);

/** Shares what is on the canvas right now. */
export function shareCurrentFlow(teamId: string) {
  const s = useFlowStore.getState();
  const snapshot = {
    title: s.flowTitle,
    deployTarget: s.deployTarget,
    nodes: s.nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, data: n.data })),
    edges: s.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle, type: e.type, animated: e.animated, style: e.style })),
  };
  return post(`/api/teams/${teamId}/items`, { kind: "flow", snapshot });
}

/** Puts a shared flow where the builder picks it up when the home page loads (as an unsaved flow; "Save" makes it the person's own copy). */
export async function openSharedFlow(teamId: string, itemId: string): Promise<void> {
  const it = await fetchItem(teamId, itemId);
  const v = validateSnapshot(it.payload);
  if (!v.ok) throw new Error("That shared flow is damaged.");
  await localRepository.saveDraft(v.value as FlowSnapshot);
  window.localStorage.removeItem("afb.current.v1");
  window.location.href = "/";
}

export async function itemAsDeployment(teamId: string, itemId: string): Promise<NewDeployment> {
  const it = await fetchItem(teamId, itemId);
  return it.payload as NewDeployment;
}
