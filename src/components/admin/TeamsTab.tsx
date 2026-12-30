"use client";

import { useCallback, useEffect, useState } from "react";
import { api, card, td, th } from "./ui";

interface Row {
  id: string;
  name: string;
  createdBy: string;
  createdAt: number;
  members: number;
  items: number;
}

/** Every team, with a way to delete one (members, invitations and shared items go with it). */
export function TeamsTab({ who }: { who: (owner: string) => string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows((await api<{ teams: Row[] }>("/api/admin/teams")).teams);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load teams.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function del(id: string) {
    try {
      await api("/api/admin/teams", { method: "DELETE", body: { id } });
      setAsking(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete the team.");
    }
  }
  return (
    <div className="mt-5" data-testid="teams-tab">
      <h2 className="text-[13px] font-semibold mb-2">Teams</h2>
      {error && <p role="alert" className="mb-2 text-[12px] text-[var(--danger-text)]">{error}</p>}
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full" data-testid="admin-teams">
          <thead>
            <tr className="border-b border-[var(--border-hairline)]">
              <th className={th}>Team</th>
              <th className={th}>Created by</th>
              <th className={th}>Members</th>
              <th className={th}>Shared items</th>
              <th className={th}>Created</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((t) => (
              <tr key={t.id} className="border-b border-[var(--border-hairline)] last:border-0">
                <td className={`${td} text-[var(--text-primary)]`}>{t.name}</td>
                <td className={`${td} font-mono`}>{who(t.createdBy)}</td>
                <td className={td}>{t.members}</td>
                <td className={td}>{t.items}</td>
                <td className={td}>{new Date(t.createdAt).toLocaleDateString()}</td>
                <td className={td}>
                  {asking === t.id ? (
                    <span>
                      Delete with everything in it?{" "}
                      <button data-testid={`team-del-yes-${t.name}`} onClick={() => void del(t.id)} className="underline text-[var(--danger-text)]">
                        Yes, delete
                      </button>{" "}
                      <button onClick={() => setAsking(null)} className="underline">
                        No
                      </button>
                    </span>
                  ) : (
                    <button data-testid={`team-del-${t.name}`} onClick={() => setAsking(t.id)} className="underline text-[var(--text-secondary)] hover:text-[var(--danger-text)]">
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows && rows.length === 0 && (
              <tr>
                <td className={td} colSpan={6}>
                  No teams yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
