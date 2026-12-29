"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Copy, Trash2 } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useAuthStore } from "@/lib/auth-store";
import { addDeployment, fetchDeployments, type DeploymentRecord } from "@/lib/deployments";
import * as T from "@/lib/teams";

const card = "rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4";
const input = "bg-[var(--bg-void)] border border-[var(--border-hairline)] rounded-md px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-avax)] min-w-0";
const btn = "inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] disabled:opacity-40 transition-colors";
const short = (a: string) => (a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-4)}` : a);
const ROLES: T.TeamRole[] = ["admin", "editor", "viewer"];
const roleHelp: Record<T.TeamRole, string> = { admin: "manage people and everything", editor: "share and remove their own items", viewer: "look and copy only" };

function TeamPanel({ id, onGone, onError }: { id: string; onGone: () => void; onError: (m: string) => void }) {
  const [d, setD] = useState<T.TeamDetail | null>(null);
  const [role, setRole] = useState<T.TeamRole>("editor");
  const [mine, setMine] = useState<DeploymentRecord[]>([]);
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    try {
      setD(await T.fetchTeam(id));
      onError("");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't load the team.");
    }
  }, [id, onError]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    const t = setTimeout(() => void fetchDeployments().then((r) => { setMine(r.deployments); setPick(r.deployments[0]?._id ?? ""); }).catch(() => undefined), 0);
    return () => clearTimeout(t);
  }, [id]);
  const act = (p: Promise<unknown>, msg = "") => p.then(() => { setNote(msg); return load(); }).catch((e) => onError(e instanceof Error ? e.message : "Something went wrong."));
  if (!d) return <p className="text-[12px] text-[var(--text-tertiary)]">Loading…</p>;
  const admin = d.role === "admin";
  const canShare = d.role !== "viewer";
  const link = (code: string) => `${window.location.origin}/teams?code=${code}`;
  return (
    <div className="space-y-4" data-testid="team-panel">
      <div className="flex items-center gap-3 flex-wrap">
        <h2 className="text-[15px] font-semibold" data-testid="team-title">{d.team.name}</h2>
        <span className="text-[11px] px-2 py-0.5 rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)]" data-testid="team-role">{d.role}</span>
        <div className="flex-1" />
        {admin ? (
          <button className={btn} data-testid="team-delete" onClick={() => { if (window.confirm(`Delete "${d.team.name}" for everyone? Its shared items go too.`)) void T.deleteTeam(id).then(onGone).catch((e) => onError(e.message)); }}><Trash2 size={11} /> Delete team</button>
        ) : (
          <button className={btn} data-testid="team-leave" onClick={() => { if (window.confirm("Leave this team?")) void T.removeMember(id, d.you).then(onGone).catch((e) => onError(e.message)); }}>Leave team</button>
        )}
      </div>
      {note && <p className="text-[12px] text-[var(--accent-signal)]" data-testid="team-note">{note}</p>}

      <section className={card}>
        <h3 className="text-[12.5px] font-semibold mb-2">Shared with the team</h3>
        {d.items.length === 0 ? <p className="text-[12px] text-[var(--text-tertiary)]" data-testid="team-no-items">Nothing shared yet.</p> : (
          <ul className="divide-y divide-[var(--border-hairline)]" data-testid="team-items">
            {d.items.map((it) => (
              <li key={it.id} className="py-2 flex items-center gap-2 text-[12px]" data-testid={`team-item-${it.title}`}>
                <span className="text-[10.5px] uppercase tracking-wide text-[var(--text-tertiary)] w-16">{it.kind}</span>
                <span className="flex-1 min-w-0 truncate">{it.title}</span>
                <span className="text-[var(--text-tertiary)]">by {it.sharedBy === d.you ? "you" : short(it.sharedBy)}</span>
                {it.kind === "flow" ? (
                  <button className={btn} data-testid="item-open" onClick={() => void T.openSharedFlow(id, it.id).catch((e) => onError(e.message))}>Open on canvas</button>
                ) : (
                  <button className={btn} data-testid="item-add" onClick={() => void T.itemAsDeployment(id, it.id).then((p) => addDeployment(p)).then(() => setNote("Added to your deployments.")).catch((e) => onError(e.message))}>Add to my deployments</button>
                )}
                {(admin || it.sharedBy === d.you) && d.role !== "viewer" && (
                  <button className={btn} aria-label="Remove" data-testid="item-remove" onClick={() => void act(T.removeItem(id, it.id))}><Trash2 size={11} /></button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canShare && (
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <select className={input} value={pick} onChange={(e) => setPick(e.target.value)} data-testid="share-dep-pick" aria-label="Deployment to share">
              {mine.length === 0 && <option value="">No deployments on your dashboard</option>}
              {mine.map((m) => <option key={m._id} value={m._id}>{m.label ?? m.name} ({m.networkLabel})</option>)}
            </select>
            <button className={btn} disabled={!pick} data-testid="share-dep" onClick={() => void act(T.shareDeployment(id, pick), "Deployment shared.")}>Share deployment</button>
            <span className="text-[11px] text-[var(--text-tertiary)]">To share a flow, use Flows → Share with a team in the builder.</span>
          </div>
        )}
      </section>

      <section className={card}>
        <h3 className="text-[12.5px] font-semibold mb-2">People ({d.members.length} of {d.limits.members})</h3>
        <ul className="divide-y divide-[var(--border-hairline)]" data-testid="team-members">
          {d.members.map((m) => (
            <li key={m.member} className="py-2 flex items-center gap-2 text-[12px]" data-testid={`member-${m.member}`}>
              <span className="font-mono flex-1">{short(m.member)}{m.member === d.you ? " (you)" : ""}</span>
              {admin ? (
                <select className={input} value={m.role} aria-label="Role" data-testid="member-role" onChange={(e) => void act(T.setRole(id, m.member, e.target.value as T.TeamRole))}>
                  {ROLES.map((r) => <option key={r}>{r}</option>)}
                </select>
              ) : <span className="text-[var(--text-secondary)]">{m.role}</span>}
              {admin && m.member !== d.you && <button className={btn} data-testid="member-remove" onClick={() => void act(T.removeMember(id, m.member))}>Remove</button>}
            </li>
          ))}
        </ul>
        {admin && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <select className={input} value={role} onChange={(e) => setRole(e.target.value as T.TeamRole)} data-testid="invite-role" aria-label="Role for the invitation">
                {ROLES.map((r) => <option key={r} value={r}>{r}: {roleHelp[r]}</option>)}
              </select>
              <button className={btn} data-testid="invite-create" onClick={() => void act(T.createInvite(id, role))}>Create invitation link</button>
            </div>
            {d.invites.map((i) => (
              <div key={i.code} className="flex items-center gap-2 text-[11.5px]" data-testid="invite-row">
                <code className="flex-1 min-w-0 truncate font-mono text-[var(--text-secondary)]" data-testid="invite-link">{link(i.code)}</code>
                <span className="text-[var(--text-tertiary)]">{i.role}, once, until {new Date(i.expiresAt).toLocaleDateString()}</span>
                <button className={btn} aria-label="Copy link" onClick={() => void navigator.clipboard?.writeText(link(i.code))}><Copy size={11} /></button>
                <button className={btn} data-testid="invite-cancel" onClick={() => void act(T.cancelInvite(id, i.code))}>Cancel</button>
              </div>
            ))}
            <p className="text-[11px] text-[var(--text-tertiary)]">Each link works once and expires after {d.limits.inviteDays} days. Send it only to the person you mean.</p>
          </div>
        )}
      </section>
      <section className={card}>
        <h3 className="text-[12.5px] font-semibold mb-2">Recent activity</h3>
        <ul className="space-y-1" data-testid="team-activity">
          {d.activity.map((a, i) => (
            <li key={i} className="text-[12px] text-[var(--text-secondary)]">
              <span className="text-[var(--text-tertiary)]">{new Date(a.at).toLocaleString()} · </span>
              <span className="font-mono">{a.actor === d.you ? "You" : short(a.actor)}</span> {a.text}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function TeamsView() {
  const { configured, address, ready, init } = useAuthStore();
  const [list, setList] = useState<T.TeamList | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [info, setInfo] = useState("");
  const reload = useCallback(async () => {
    try {
      const l = await T.fetchTeams();
      setList(l);
      setSel((s) => (s && l.teams.some((t) => t.id === s) ? s : l.teams[0]?.id ?? null));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your teams.");
    }
  }, []);
  useEffect(() => { void init(); }, [init]);
  useEffect(() => {
    if (!ready || !configured || !address) return;
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [ready, configured, address, reload]);
  useEffect(() => {
    const t = setTimeout(() => { const c = new URLSearchParams(window.location.search).get("code"); if (c) setCode(c); }, 0);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="min-h-screen bg-[var(--bg-void)] text-[var(--text-primary)]">
      <header className="flex items-center gap-3 px-4 sm:px-6 h-12 border-b border-[var(--border-hairline)]">
        <Link href="/" className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><ArrowLeft size={13} /> Back to the builder</Link>
        <div className="flex-1" />
        <ThemeToggle />
      </header>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4" data-testid="teams">
        <h1 className="text-[18px] font-semibold">Teams</h1>
        {!ready ? <p className="text-[12px] text-[var(--text-tertiary)]">Loading…</p> : !configured || !address ? (
          <div className={card} data-testid="teams-signin">
            <p className="text-[12.5px] text-[var(--text-secondary)]">{configured ? "Sign in to create or join a team." : "Accounts aren't enabled on this server, so there are no teams."}</p>
            <Link href="/" className={`${btn} mt-3`}>Go to sign in</Link>
          </div>
        ) : (
          <>
            {error && <p role="alert" className="text-[12px] text-[var(--accent-critical)]" data-testid="teams-error">{error}</p>}
            {info && <p className="text-[12px] text-[var(--accent-signal)]" data-testid="teams-info">{info}</p>}
            <div className="grid sm:grid-cols-2 gap-3">
              <form className={`${card} space-y-2`} onSubmit={(e) => { e.preventDefault(); setError(""); void T.joinTeam(code.trim().replace(/^.*[?&]code=/, "")).then((r) => { setInfo(r.already ? `You're already in ${r.name}.` : `Joined ${r.name} as ${r.role}.`); setCode(""); setSel(r.id); return reload(); }).catch((x) => setError(x.message)); }}>
                <label className="text-[12px] font-semibold block">Join with an invitation</label>
                <input className={`${input} w-full font-mono`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste the code or the whole link" data-testid="join-code" />
                <button className={btn} type="submit" disabled={!code.trim()} data-testid="join-submit">Join</button>
              </form>
              <form className={`${card} space-y-2`} onSubmit={(e) => { e.preventDefault(); setError(""); void T.createTeam(name).then((r) => { setName(""); setSel(r.id); return reload(); }).catch((x) => setError(x.message)); }}>
                <label className="text-[12px] font-semibold block">Create a team {list && !list.canCreate && <span className="font-normal text-[var(--text-tertiary)]">(Pro)</span>}</label>
                <input className={`${input} w-full`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Team name" maxLength={60} data-testid="create-name" />
                <button className={btn} type="submit" disabled={!name.trim()} data-testid="create-submit">Create</button>
              </form>
            </div>
            {list && list.teams.length === 0 && <p className={`${card} text-[12.5px] text-[var(--text-secondary)]`} data-testid="teams-empty">You aren&apos;t in a team yet. Create one, or paste an invitation above.</p>}
            {list && list.teams.length > 0 && (
              <div className="flex gap-2 flex-wrap" data-testid="team-tabs">
                {list.teams.map((t) => (
                  <button key={t.id} className={`${btn} ${sel === t.id ? "!text-[var(--text-primary)] !border-[var(--accent-avax)]" : ""}`} onClick={() => setSel(t.id)} data-testid={`team-tab-${t.name}`}>{t.name} <span className="text-[var(--text-tertiary)]">{t.members}</span></button>
                ))}
              </div>
            )}
            {sel && <TeamPanel key={sel} id={sel} onGone={() => { setSel(null); void reload(); }} onError={setError} />}
          </>
        )}
      </main>
    </div>
  );
}
