"use client";

import { useState } from "react";
import { ExternalLink, Rocket } from "lucide-react";
import { deployToVercel, type VercelRun } from "@/lib/vercel";
import { Busy, Note, inputCls, label, primaryBtn } from "./parts";

export interface VercelSource {
  defaultName: string;
  /** Builds the app files and the public settings baked into it (NEXT_PUBLIC_*). */
  build: () => Promise<{ files: { path: string; content: string }[]; env: Record<string, string> }>;
}

const STEP: Record<VercelRun["state"], string> = { queued: "Queued on Vercel…", building: "Vercel is building the app…", ready: "Live.", error: "The build failed.", canceled: "The build was cancelled." };

/** Publishes the generated front end as a live Vercel site. The token goes through Flava's server once and is never stored. */
export function VercelDeploy({ source }: { source: VercelSource }) {
  const [token, setToken] = useState("");
  const [team, setTeam] = useState("");
  const [name, setName] = useState(source.defaultName);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<VercelRun | null>(null);
  const [err, setErr] = useState("");

  async function go() {
    setErr("");
    setRun(null);
    setBusy(true);
    try {
      const { files, env } = await source.build();
      await deployToVercel({ token: token.trim(), teamId: team.trim() || undefined, name: name.trim().toLowerCase(), files, env }, setRun);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] p-3.5" data-testid="vercel-deploy">
      <div className="text-[12.5px] text-[var(--text-primary)] font-medium">Publish on Vercel</div>
      <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">Builds this app on your Vercel account and gives you a live address. The token passes through Flava&apos;s server to talk to Vercel and is not stored or logged. Only public settings (the contract address or cluster) are added to the build.</p>
      <div>
        <div className={label}>Vercel token</div>
        <input className={inputCls + " w-full"} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Create one at vercel.com/account/tokens" data-testid="vd-token" />
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className={label}>Project name</div>
          <input className={inputCls + " w-full"} value={name} onChange={(e) => setName(e.target.value)} data-testid="vd-name" />
        </div>
        <div>
          <div className={label}>Team id (blank for your own account)</div>
          <input className={inputCls + " w-full"} value={team} onChange={(e) => setTeam(e.target.value)} placeholder="team_…" data-testid="vd-team" />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className={primaryBtn} disabled={busy || !token.trim() || !name.trim()} onClick={() => void go()} data-testid="vd-go"><Rocket size={13} /> Deploy to Vercel</button>
        {busy && <Busy>{run ? STEP[run.state] : "Preparing…"}</Busy>}
      </div>
      {run?.state === "ready" && run.url && (
        <Note tone="ok" testid="vd-ready">
          Live at{" "}
          <a className="underline font-mono" href={run.url} target="_blank" rel="noreferrer" data-testid="vd-url">{run.url.replace("https://", "")} <ExternalLink size={10} className="inline" /></a>. Vercel may also give it a shorter address in the project&apos;s settings.
        </Note>
      )}
      {run && (run.state === "error" || run.state === "canceled") && (
        <Note tone="error" testid="vd-failed">
          {STEP[run.state]}
          {run.log && run.log.length > 0 && <pre className="mt-1.5 text-[10.5px] font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto thin-scroll">{run.log.join("\n")}</pre>}
          {run.inspectorUrl && (
            <>
              {" "}
              <a className="underline" href={run.inspectorUrl} target="_blank" rel="noreferrer">Open in Vercel</a>
            </>
          )}
        </Note>
      )}
      {err && <Note tone="error" testid="vd-error">{err}</Note>}
    </div>
  );
}
