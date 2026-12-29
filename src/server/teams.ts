import { randomBytes, randomUUID } from "node:crypto";
import { validateSnapshot } from "@/lib/flow-persistence";
import type { FlowDb, TeamDoc, TeamItemDoc, TeamMemberDoc, TeamRole } from "./flow-db";
import { HttpError } from "./flows-service";
import { TEAM_LIMITS, effectivePlan } from "./plans";
import { parseDeploymentInput } from "./deployments";

/** Best effort: a failed log line never blocks the action it describes. */
async function log(db: FlowDb, teamId: string, actor: string, text: string, now = Date.now()) {
  try {
    await db.addTeamEvent({ _id: randomUUID(), teamId, at: now, actor, text });
  } catch {
    /* ignore */
  }
}
const short = (a: string) => (a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-4)}` : a);

const RANK: Record<TeamRole, number> = { viewer: 1, editor: 2, admin: 3 };
export const isRole = (v: unknown): v is TeamRole => v === "admin" || v === "editor" || v === "viewer";

/** The caller's membership, or a 404 (so a stranger can't tell a team exists), or a 403 if their role is too low. */
export async function requireRole(db: FlowDb, teamId: string, owner: string, min: TeamRole): Promise<{ team: TeamDoc; me: TeamMemberDoc }> {
  const [team, me] = await Promise.all([db.getTeam(teamId), db.getMembership(teamId, owner)]);
  if (!team || !me) throw new HttpError(404, "That team doesn't exist, or you aren't in it.");
  if (RANK[me.role] < RANK[min]) throw new HttpError(403, min === "admin" ? "Only team admins can do that." : "Viewers can look but not change things.");
  return { team, me };
}

const cleanName = (v: unknown, what: string, max = 60) => {
  const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "";
  if (!s) throw new HttpError(400, `Give the ${what} a name.`);
  return s;
};

export async function createTeam(db: FlowDb, owner: string, body: unknown, now = Date.now()) {
  const name = cleanName((body as { name?: unknown })?.name, "team");
  const user = await db.upsertUser(owner, now, false);
  if (effectivePlan(user, now) !== "pro") throw new HttpError(402, "Creating a team is a Pro feature. You can join any team you're invited to for free.", "team_requires_pro");
  if ((await db.countTeamsCreatedBy(owner)) >= TEAM_LIMITS.createdPerPerson) throw new HttpError(409, `You can create up to ${TEAM_LIMITS.createdPerPerson} teams.`);
  const team: TeamDoc = { _id: randomUUID(), name, createdBy: owner, createdAt: now };
  await db.insertTeam(team, { _id: `${team._id}|${owner}`, teamId: team._id, member: owner, role: "admin", addedAt: now });
  await log(db, team._id, owner, "created the team", now);
  return team;
}

export async function listTeams(db: FlowDb, owner: string, now = Date.now()) {
  const user = await db.upsertUser(owner, now, false);
  const ms = await db.listMemberships(owner);
  const teams = await Promise.all(ms.map(async ({ team, role }) => ({ id: team._id, name: team.name, role, members: (await db.listMembers(team._id)).length, createdAt: team.createdAt })));
  return { teams, canCreate: effectivePlan(user, now) === "pro", limits: TEAM_LIMITS };
}

export async function teamDetail(db: FlowDb, owner: string, teamId: string, now = Date.now()) {
  const { team, me } = await requireRole(db, teamId, owner, "viewer");
  const [members, items, invites, activity] = await Promise.all([db.listMembers(teamId), db.listItems(teamId), me.role === "admin" ? db.listInvites(teamId, now) : Promise.resolve([]), db.listTeamEvents(teamId, 30)]);
  return {
    team: { id: team._id, name: team.name, createdAt: team.createdAt },
    role: me.role,
    you: owner,
    members: members.map((m) => ({ member: m.member, role: m.role, addedAt: m.addedAt })),
    items: items.map((i) => ({ id: i._id, kind: i.kind, title: i.title, sharedBy: i.sharedBy, createdAt: i.createdAt })),
    activity: activity.map((e) => ({ at: e.at, actor: e.actor, text: e.text })),
    invites: invites.map((i) => ({ code: i._id, role: i.role, expiresAt: i.expiresAt })),
    limits: TEAM_LIMITS,
  };
}

export async function deleteTeam(db: FlowDb, owner: string, teamId: string) {
  await requireRole(db, teamId, owner, "admin");
  await db.deleteTeam(teamId);
}

export async function createInvite(db: FlowDb, owner: string, teamId: string, body: unknown, now = Date.now()) {
  await requireRole(db, teamId, owner, "admin");
  const role = (body as { role?: unknown })?.role;
  if (!isRole(role)) throw new HttpError(400, "Choose a role: admin, editor or viewer.");
  if ((await db.listInvites(teamId, now)).length >= 20) throw new HttpError(409, "There are 20 open invitations already. Cancel some first.");
  await log(db, teamId, owner, `created a ${role} invitation`, now);
  const doc = { _id: randomBytes(18).toString("base64url"), teamId, role, createdBy: owner, createdAt: now, expiresAt: now + TEAM_LIMITS.inviteDays * 86_400_000 };
  await db.insertInvite(doc);
  return { code: doc._id, role, expiresAt: doc.expiresAt };
}

export async function joinTeam(db: FlowDb, owner: string, body: unknown, now = Date.now()) {
  const code = typeof (body as { code?: unknown })?.code === "string" ? (body as { code: string }).code.trim() : "";
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(code)) throw new HttpError(400, "That isn't an invitation code.");
  const inv = await db.takeInvite(code, now);
  if (!inv) throw new HttpError(404, "That invitation is invalid, expired or already used.");
  const team = await db.getTeam(inv.teamId);
  if (!team) throw new HttpError(404, "That team no longer exists.");
  const existing = await db.getMembership(inv.teamId, owner);
  if (existing) return { id: team._id, name: team.name, role: existing.role, already: true };
  if ((await db.listMembers(inv.teamId)).length >= TEAM_LIMITS.members) {
    await db.insertInvite(inv); // not the invitee's fault, keep the code usable
    throw new HttpError(409, `That team is full (${TEAM_LIMITS.members} members).`);
  }
  await db.putMember({ _id: `${inv.teamId}|${owner}`, teamId: inv.teamId, member: owner, role: inv.role, addedAt: now });
  await log(db, inv.teamId, owner, `joined as ${inv.role}`, now);
  return { id: team._id, name: team.name, role: inv.role, already: false };
}

export async function cancelInvite(db: FlowDb, owner: string, teamId: string, code: string) {
  await requireRole(db, teamId, owner, "admin");
  if (!(await db.deleteInvite(teamId, code))) throw new HttpError(404, "That invitation is already gone.");
  await log(db, teamId, owner, "cancelled an invitation");
}

async function adminCount(db: FlowDb, teamId: string) {
  return (await db.listMembers(teamId)).filter((m) => m.role === "admin").length;
}

export async function setMemberRole(db: FlowDb, owner: string, teamId: string, member: string, body: unknown) {
  await requireRole(db, teamId, owner, "admin");
  const role = (body as { role?: unknown })?.role;
  if (!isRole(role)) throw new HttpError(400, "Choose a role: admin, editor or viewer.");
  const target = await db.getMembership(teamId, member);
  if (!target) throw new HttpError(404, "That person isn't in the team.");
  if (target.role === "admin" && role !== "admin" && (await adminCount(db, teamId)) <= 1) throw new HttpError(409, "A team needs at least one admin. Make someone else an admin first.");
  await db.putMember({ ...target, role });
  await log(db, teamId, owner, `set ${short(member)} to ${role}`);
}

/** An admin removes someone, or anyone leaves for themselves. */
export async function removeMember(db: FlowDb, owner: string, teamId: string, member: string) {
  await requireRole(db, teamId, owner, owner === member ? "viewer" : "admin");
  const target = await db.getMembership(teamId, member);
  if (!target) throw new HttpError(404, "That person isn't in the team.");
  if (target.role === "admin" && (await adminCount(db, teamId)) <= 1) throw new HttpError(409, "You're the only admin. Make someone else an admin or delete the team.");
  await db.removeMember(teamId, member);
  await log(db, teamId, owner, owner === member ? "left the team" : `removed ${short(member)}`);
}

export async function shareItem(db: FlowDb, owner: string, teamId: string, body: unknown, now = Date.now()) {
  await requireRole(db, teamId, owner, "editor");
  if ((await db.countItems(teamId)) >= TEAM_LIMITS.items) throw new HttpError(409, `The team can hold ${TEAM_LIMITS.items} shared items. Remove some first.`);
  const b = (body ?? {}) as { kind?: unknown; snapshot?: unknown; deploymentId?: unknown };
  let doc: TeamItemDoc;
  if (b.kind === "flow") {
    const v = validateSnapshot(b.snapshot);
    if (!v.ok) throw new HttpError(400, v.error);
    doc = { _id: randomUUID(), teamId, kind: "flow", sharedBy: owner, title: v.value.title.slice(0, 120) || "Untitled flow", payload: v.value, createdAt: now };
  } else if (b.kind === "deployment") {
    if (typeof b.deploymentId !== "string") throw new HttpError(400, "Say which deployment to share.");
    const d = (await db.listDeployments(owner)).find((x) => x._id === b.deploymentId);
    if (!d) throw new HttpError(404, "That deployment isn't on your dashboard.");
    // Re-validated through the same parser, so nothing odd gets into a teammate's browser.
    const input = await parseDeploymentInput({ family: d.family, network: d.network, networkLabel: d.networkLabel, rpcUrl: d.rpcUrl, chainId: d.chainId, address: d.address, name: d.name, label: d.label, txHash: d.txHash, abi: d.abi });
    doc = { _id: randomUUID(), teamId, kind: "deployment", sharedBy: owner, title: (d.label ?? d.name).slice(0, 120), payload: input, createdAt: now };
  } else throw new HttpError(400, "Share a flow or a deployment.");
  await db.insertItem(doc);
  await log(db, teamId, owner, `shared the ${doc.kind} "${doc.title.slice(0, 60)}"`, now);
  return { id: doc._id };
}

export async function getItem(db: FlowDb, owner: string, teamId: string, itemId: string) {
  await requireRole(db, teamId, owner, "viewer");
  const it = await db.getItem(teamId, itemId);
  if (!it) throw new HttpError(404, "That item was removed.");
  return { id: it._id, kind: it.kind, title: it.title, sharedBy: it.sharedBy, payload: it.payload };
}

/** Admins can remove anything; editors only what they shared. */
export async function removeItem(db: FlowDb, owner: string, teamId: string, itemId: string) {
  const { me } = await requireRole(db, teamId, owner, "editor");
  const it = await db.getItem(teamId, itemId);
  if (!it) throw new HttpError(404, "That item was removed.");
  if (me.role !== "admin" && it.sharedBy !== owner) throw new HttpError(403, "Only an admin or whoever shared it can remove it.");
  await db.deleteItem(teamId, itemId);
  await log(db, teamId, owner, `removed the ${it.kind} "${it.title.slice(0, 60)}"`);
}
