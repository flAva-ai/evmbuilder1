"use client";

import { useCallback, useEffect, useState } from "react";
import { api, btn, card } from "./ui";

interface Item {
  _id: string;
  kind: "bug" | "idea" | "question" | "praise";
  message: string;
  contact: string | null;
  owner: string | null;
  page: string;
  family: string | null;
  userAgent: string;
  status: "new" | "done";
  createdAt: number;
}
const KIND: Record<Item["kind"], string> = { bug: "Bug", idea: "Idea", question: "Question", praise: "Praise" };

/** Messages from the feedback form. */
export function FeedbackTab({ who }: { who: (owner: string) => string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<"new" | "all">("new");
  const [kind, setKind] = useState<"all" | Item["kind"]>("all");
  const [asking, setAsking] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems((await api<{ feedback: Item[] }>("/api/admin/feedback")).feedback);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load feedback.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function act(run: () => Promise<unknown>) {
    try {
      await run();
      setAsking(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
  }
  const rows = (items ?? []).filter((i) => (show === "all" || i.status === "new") && (kind === "all" || i.kind === kind));
  const open = (items ?? []).filter((i) => i.status === "new").length;
  return (
    <div className="mt-5" data-testid="feedback-tab">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 className="text-[13px] font-semibold">
          Feedback <span className="font-normal text-[var(--text-tertiary)]" data-testid="feedback-open-count">{open} new</span>
        </h2>
        <select aria-label="Show" data-testid="feedback-show" value={show} onChange={(e) => setShow(e.target.value as "new" | "all")} className="bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1 text-[12px]">
          <option value="new">New only</option>
          <option value="all">All</option>
        </select>
        <select aria-label="Kind" data-testid="feedback-kind-filter" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="bg-[var(--bg-base)] border border-[var(--border-hairline)] rounded px-2 py-1 text-[12px]">
          <option value="all">All kinds</option>
          {Object.entries(KIND).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {error && <p role="alert" className="mb-2 text-[12px] text-[var(--danger-text)]">{error}</p>}
      <ul className="space-y-2">
        {rows.map((i) => (
          <li key={i._id} className={`${card} p-3`} data-testid={`fb-${i._id}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-tertiary)]">
              <span className="rounded px-1.5 py-0.5 border border-[var(--border-hairline)] text-[var(--text-primary)]">{KIND[i.kind]}</span>
              <span>{new Date(i.createdAt).toLocaleString()}</span>
              <span>
                page <span className="font-mono">{i.page}</span>
                {i.family ? ` · ${i.family}` : ""}
              </span>
              <span>{i.owner ? <span className="font-mono">{who(i.owner)}</span> : "signed out"}</span>
              {i.contact && (
                <a href={`mailto:${i.contact}`} className="underline text-[var(--accent-signal)]">
                  {i.contact}
                </a>
              )}
              {i.status === "done" && <span className="text-[var(--accent-signal)]">done</span>}
            </div>
            <p className="mt-1.5 text-[13px] text-[var(--text-primary)] whitespace-pre-wrap break-words">{i.message}</p>
            <p className="mt-1 text-[10.5px] text-[var(--text-tertiary)] truncate" title={i.userAgent}>
              {i.userAgent}
            </p>
            <div className="mt-2 flex items-center gap-3 text-[12px]">
              <button className={btn} data-testid={`fb-toggle-${i._id}`} onClick={() => void act(() => api("/api/admin/feedback", { method: "PATCH", body: { id: i._id, status: i.status === "new" ? "done" : "new" } }))}>
                {i.status === "new" ? "Mark done" : "Reopen"}
              </button>
              {asking === i._id ? (
                <span>
                  Delete for good?{" "}
                  <button className="underline text-[var(--danger-text)]" data-testid={`fb-del-yes-${i._id}`} onClick={() => void act(() => api("/api/admin/feedback", { method: "DELETE", body: { id: i._id } }))}>
                    Yes
                  </button>{" "}
                  <button className="underline" onClick={() => setAsking(null)}>
                    No
                  </button>
                </span>
              ) : (
                <button className="underline text-[var(--text-secondary)] hover:text-[var(--danger-text)]" data-testid={`fb-del-${i._id}`} onClick={() => setAsking(i._id)}>
                  Delete
                </button>
              )}
            </div>
          </li>
        ))}
        {items && rows.length === 0 && <li className="text-[12px] text-[var(--text-tertiary)]">Nothing here.</li>}
      </ul>
    </div>
  );
}
