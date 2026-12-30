"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, FolderOpen, Save, FilePlus2, Download, Upload, Pencil, Trash2, Check, X } from "lucide-react";
import { useFlowStore } from "@/lib/flow-store";
import { useSavedFlowsStore } from "@/lib/saved-flows-store";
import { useAuthStore, familyOf, displayAddress, isEmailAccount } from "@/lib/auth-store";
import { UsageMeter } from "@/components/auth/UsageMeter";
import { fetchTeams, shareCurrentFlow, type TeamSummary } from "@/lib/teams";

function timeAgo(ts: number) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ts).toLocaleDateString();
}

export function FlowsMenu() {
  const [open, setOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [shareTeams, setShareTeams] = useState<TeamSummary[] | null>(null);
  const [shareMsg, setShareMsg] = useState("");

  const nodeCount = useFlowStore((s) => s.nodes.length);
  const flows = useSavedFlowsStore((s) => s.flows);
  const currentId = useSavedFlowsStore((s) => s.currentId);
  const dirty = useSavedFlowsStore((s) => s.dirty);
  const init = useSavedFlowsStore((s) => s.init);
  const save = useSavedFlowsStore((s) => s.save);
  const saveAs = useSavedFlowsStore((s) => s.saveAs);
  const openFlow = useSavedFlowsStore((s) => s.open);
  const rename = useSavedFlowsStore((s) => s.rename);
  const remove = useSavedFlowsStore((s) => s.remove);
  const newFlow = useSavedFlowsStore((s) => s.newFlow);
  const exportFile = useSavedFlowsStore((s) => s.exportFile);
  const importFile = useSavedFlowsStore((s) => s.importFile);

  const authConfigured = useAuthStore((s) => s.configured);
  const account = useAuthStore((s) => s.address);
  const authError = useAuthStore((s) => s.error);
  const isAdmin = useAuthStore((s) => s.admin);
  const chosenFamily = useAuthStore((s) => s.chosenFamily);
  const chooseFamily = useAuthStore((s) => s.chooseFamily);
  const signOut = useAuthStore((s) => s.signOut);
  const pendingLocal = useSavedFlowsStore((s) => s.pendingLocal);
  const copyLocal = useSavedFlowsStore((s) => s.copyBrowserFlowsToAccount);

  // Find out whether the user is signed in first, so the right storage is used from the start.
  useEffect(() => {
    void useAuthStore.getState().init().then(() => init());
  }, [init]);

  // Ctrl/Cmd+S saves instead of opening the browser's "save page" dialog.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (useFlowStore.getState().nodes.length > 0) void save();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function guardDiscard() {
    return !dirty || window.confirm("You have unsaved changes on the canvas. Replace them?");
  }

  async function handleOpen(id: string) {
    if (id !== currentId && !guardDiscard()) return;
    await openFlow(id);
    setOpen(false);
  }

  function handleNew() {
    if (!guardDiscard()) return;
    newFlow();
    setOpen(false);
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    if (!guardDiscard()) return;
    await importFile(file);
    setOpen(false);
  }

  async function commitRename() {
    if (renamingId && renameDraft.trim()) await rename(renamingId, renameDraft.trim());
    setRenamingId(null);
  }

  const btn =
    "w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] disabled:opacity-40 disabled:hover:bg-transparent transition-colors";

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Saved flows"
        title="Save, open and export flows (Ctrl/Cmd+S saves)"
        className="flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 sm:px-3 py-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
      >
        <FolderOpen size={12} />
        <span className="hidden sm:inline">Flows</span>
        {dirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-label="Unsaved changes" />}
        <ChevronDown size={11} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            role="menu"
            className="fixed inset-x-3 top-[3.75rem] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+6px)] z-50 sm:w-80 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_12px_32px_-8px_var(--shadow-pop)] overflow-hidden"
          >
            <div className="py-1.5">
              <button role="menuitem" className={btn} disabled={nodeCount === 0} onClick={async () => { await save(); setOpen(false); }}>
                <Save size={13} className="text-[var(--accent-signal)]" />
                <span className="flex-1">{currentId ? "Save" : account ? "Save to your account" : "Save in this browser"}</span>
                <kbd className="text-[10px] text-[var(--text-tertiary)]">Ctrl S</kbd>
              </button>
              {currentId && (
                <button role="menuitem" className={btn} disabled={nodeCount === 0} onClick={async () => { await saveAs(); setOpen(false); }}>
                  <Save size={13} className="text-[var(--text-tertiary)]" />
                  Save as a new copy
                </button>
              )}
              {authConfigured && account && (
                <button
                  role="menuitem"
                  className={btn}
                  disabled={nodeCount === 0}
                  data-testid="share-team-open"
                  onClick={() => {
                    setShareMsg("");
                    if (shareTeams) return setShareTeams(null);
                    void fetchTeams().then((l) => { const ts = l.teams.filter((t) => t.role !== "viewer"); setShareTeams(ts); if (ts.length === 0) setShareMsg("You aren't in a team you can share to. Open Teams to create or join one."); }).catch((e) => setShareMsg(e.message));
                  }}
                >
                  <Upload size={13} className="text-[var(--text-tertiary)] rotate-0" />
                  Share a copy with a team…
                </button>
              )}
              {shareTeams && shareTeams.length > 0 && (
                <div className="px-3.5 pb-1.5 flex flex-wrap gap-1.5" data-testid="share-team-list">
                  {shareTeams.map((t) => (
                    <button key={t.id} className="text-[11px] px-2 py-1 rounded-md border border-[var(--border-hairline)] hover:bg-[var(--bg-raised)]" data-testid={`share-team-${t.name}`} onClick={() => void shareCurrentFlow(t.id).then(() => { setShareMsg(`Shared with ${t.name}.`); setShareTeams(null); }).catch((e) => setShareMsg(e.message))}>
                      {t.name}
                    </button>
                  ))}
                </div>
              )}
              {shareMsg && <p className="px-3.5 pb-1.5 text-[11px] text-[var(--text-secondary)]" role="status" data-testid="share-team-msg">{shareMsg}</p>}
              <button role="menuitem" className={btn} onClick={handleNew}>
                <FilePlus2 size={13} className="text-[var(--text-tertiary)]" />
                New empty flow
              </button>
            </div>

            {authConfigured && account && (
              <div className="border-t border-[var(--border-hairline)] px-3.5 py-2.5 text-[11.5px]">
                <div className="flex items-center gap-2">
                  <span className="flex-1 min-w-0 text-[var(--text-secondary)] truncate">
                    {isEmailAccount(account) ? "Signed in as" : `Synced to ${familyOf(account) === "solana" ? "Solana" : "EVM"}`}{" "}
                    <span className="font-mono text-[var(--text-primary)]">{displayAddress(account)}</span>
                  </span>
                  <button onClick={() => void signOut()} className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline">
                    Sign out
                  </button>
                </div>
                {authError && <p role="alert" className="mt-1.5 text-[11px] text-[var(--danger-text)]">{authError}</p>}
                <UsageMeter />
                <a href="/dashboard" className="mt-2 mr-3 inline-block text-[11px] text-[var(--accent-signal)] hover:underline" data-testid="dashboard-link">
                  Your deployments
                </a>
                <a href="/teams" className="mt-2 mr-3 inline-block text-[11px] text-[var(--accent-signal)] hover:underline" data-testid="teams-link">
                  Teams
                </a>
                {isAdmin && (
                  <a href="/admin" className="mt-2 inline-block text-[11px] text-[var(--accent-signal)] hover:underline">
                    Admin: usage, settings and codes
                  </a>
                )}
                {pendingLocal > 0 && (
                  <button onClick={() => void copyLocal()} className="mt-2 text-[11px] text-[var(--accent-signal)] hover:underline">
                    Copy {pendingLocal} flow{pendingLocal === 1 ? "" : "s"} saved in this browser to your account
                  </button>
                )}
              </div>
            )}
            {!authConfigured && chosenFamily && (
              <div className="border-t border-[var(--border-hairline)] px-3.5 py-2.5 text-[11.5px] flex items-center gap-2">
                <span className="flex-1 text-[var(--text-secondary)]">Chain type: EVM</span>
                <button onClick={() => chooseFamily(null)} className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline">
                  Change
                </button>
              </div>
            )}
            <div className="border-t border-[var(--border-hairline)] px-3.5 py-2 text-[10px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
              {account ? "In your account" : "Saved in this browser"}
            </div>
            <div className="max-h-[260px] overflow-y-auto thin-scroll pb-1.5">
              {flows.length === 0 && (
                <p className="px-3.5 py-3 text-[11.5px] text-[var(--text-tertiary)] leading-snug">
                  Nothing saved yet. Build something and choose Save.{account ? "" : " Flows stay in this browser; export a file to move or back one up."}
                </p>
              )}
              {flows.map((f) => (
                <div
                  key={f.id}
                  data-testid="saved-flow"
                  className={`group flex items-center gap-2 px-3.5 py-2 hover:bg-[var(--bg-raised)] ${f.id === currentId ? "bg-[var(--bg-raised)]" : ""}`}
                >
                  {renamingId === f.id ? (
                    <>
                      <input
                        autoFocus
                        aria-label="Flow name"
                        value={renameDraft}
                        maxLength={120}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void commitRename();
                          if (e.key === "Escape") { e.stopPropagation(); setRenamingId(null); }
                        }}
                        className="flex-1 min-w-0 bg-[var(--bg-base)] border border-[var(--border-strong)] rounded px-2 py-1 text-[12px] text-[var(--text-primary)] outline-none"
                      />
                      <button aria-label="Confirm rename" onClick={() => void commitRename()} className="p-1 text-[var(--accent-signal)]"><Check size={13} /></button>
                      <button aria-label="Cancel rename" onClick={() => setRenamingId(null)} className="p-1 text-[var(--text-tertiary)]"><X size={13} /></button>
                    </>
                  ) : confirmDeleteId === f.id ? (
                    <>
                      <span className="flex-1 text-[11.5px] text-[var(--text-secondary)] truncate">Delete “{f.title}”?</span>
                      <button
                        onClick={async () => { await remove(f.id); setConfirmDeleteId(null); }}
                        className="text-[11px] font-medium px-2 py-1 rounded bg-red-500/15 text-[var(--danger-text)] hover:bg-red-500/25"
                      >
                        Delete
                      </button>
                      <button onClick={() => setConfirmDeleteId(null)} className="text-[11px] px-2 py-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                        Keep
                      </button>
                    </>
                  ) : (
                    <>
                      <button role="menuitem" onClick={() => void handleOpen(f.id)} className="flex-1 min-w-0 text-left">
                        <div className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                          {f.title}
                          {f.id === currentId && <span className="ml-1.5 text-[10px] font-normal text-[var(--accent-signal)]">open</span>}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-tertiary)]">
                          {f.nodeCount} node{f.nodeCount === 1 ? "" : "s"} · {timeAgo(f.updatedAt)}
                        </div>
                      </button>
                      <button
                        aria-label={`Rename ${f.title}`}
                        onClick={() => { setRenamingId(f.id); setRenameDraft(f.title); }}
                        className="p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        aria-label={`Delete ${f.title}`}
                        onClick={() => setConfirmDeleteId(f.id)}
                        className="p-1 text-[var(--text-tertiary)] hover:text-[var(--danger-text)] sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-[var(--border-hairline)] py-1.5">
              <button role="menuitem" className={btn} disabled={nodeCount === 0} onClick={() => { exportFile(); setOpen(false); }}>
                <Download size={13} className="text-[var(--text-tertiary)]" />
                Export to a file (.flow.json)
              </button>
              <button role="menuitem" className={btn} onClick={() => fileRef.current?.click()}>
                <Upload size={13} className="text-[var(--text-tertiary)]" />
                Open from a file
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                aria-label="Open flow file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void handleFile(f);
                }}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Small live-region toast for save/open/export results and errors. */
export function FlowsToast() {
  const notice = useSavedFlowsStore((s) => s.notice);
  const error = useSavedFlowsStore((s) => s.error);
  const dismiss = useSavedFlowsStore((s) => s.dismissMessages);

  useEffect(() => {
    if (!notice && !error) return;
    const t = setTimeout(dismiss, error ? 8000 : 3500);
    return () => clearTimeout(t);
  }, [notice, error, dismiss]);

  const text = error ?? notice;
  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] px-3 w-full flex justify-center">
      {text && (
        <div
          className={`pointer-events-auto max-w-md flex items-start gap-3 rounded-lg border px-3.5 py-2.5 text-[12px] shadow-lg ${
            error
              ? "border-red-400/40 bg-[var(--danger-bg)] text-[var(--danger-text)]"
              : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
          }`}
        >
          <span className="flex-1">{text}</span>
          <button onClick={dismiss} aria-label="Dismiss" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"><X size={13} /></button>
        </div>
      )}
    </div>
  );
}
