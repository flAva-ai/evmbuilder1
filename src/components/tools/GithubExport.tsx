"use client";

import { useState } from "react";
import { ExternalLink, GitBranch } from "lucide-react";
import { GithubError, pushToGithub, validRepoName, type GhFile, type PushResult } from "@/lib/github";
import { Busy, Box, Note, inputCls, label, primaryBtn } from "./parts";

export interface GithubSource {
  /** Called when the person clicks push: builds the project files (may compile first). */
  build: (opts: { frontend: boolean; ci: boolean }) => Promise<GhFile[]>;
  defaultRepo: string;
  hasFrontend: boolean;
  /** Overrides the text of the front-end checkbox. */
  frontendLabel?: string;
  ciLabel: string;
}

export function GithubExport({ source }: { source: GithubSource }) {
  const [token, setToken] = useState("");
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState(source.defaultRepo);
  const [priv, setPriv] = useState(true);
  const [existing, setExisting] = useState(false);
  const [frontend, setFrontend] = useState(source.hasFrontend);
  const [ci, setCi] = useState(true);
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  const [res, setRes] = useState<PushResult | null>(null);

  async function push() {
    setErr("");
    setRes(null);
    try {
      setStep("Building the project…");
      const files = await source.build({ frontend, ci });
      setRes(await pushToGithub({ token, owner, repo: repo.trim(), isPrivate: priv, description: `Generated with Flava`, message: "Add project from Flava", files, allowExisting: existing }, setStep));
    } catch (e) {
      setErr(e instanceof GithubError ? e.message : e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setStep("");
    }
  }

  return (
    <div className="space-y-4 max-w-3xl" data-testid="gh-export">
      <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">Push the whole project (code, tests, README and optional front end) to a GitHub repository as one commit. Your browser talks to GitHub directly; the token never reaches Flava.</p>
      <div>
        <div className={label}>GitHub token</div>
        <input className={inputCls + " w-full"} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="ghp_… or github_pat_…" data-testid="gh-token" />
        <p className="text-[11px] text-[var(--text-tertiary)] mt-1">
          Create one at github.com/settings/tokens. Classic: tick <b>repo</b> (and <b>workflow</b> to add CI). Fine-grained: allow Contents and Workflows write, plus Administration write to create a repository. It is kept only on this page.
        </p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className={label}>Owner (blank for your account)</div>
          <input className={inputCls + " w-full"} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="my-organisation" data-testid="gh-owner" />
        </div>
        <div>
          <div className={label}>Repository name</div>
          <input className={inputCls + " w-full"} value={repo} onChange={(e) => setRepo(e.target.value)} data-testid="gh-repo" />
        </div>
      </div>
      <div className="space-y-2 text-[12px] text-[var(--text-primary)]">
        <label className="flex items-center gap-2"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} data-testid="gh-private" /> Private repository (if it is created)</label>
        {source.hasFrontend && <label className="flex items-center gap-2"><input type="checkbox" checked={frontend} onChange={(e) => setFrontend(e.target.checked)} data-testid="gh-frontend" /> {source.frontendLabel ?? <>Include the Next.js front end in <span className="font-mono">frontend/</span></>}</label>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={ci} onChange={(e) => setCi(e.target.checked)} data-testid="gh-ci" /> Add CI: {source.ciLabel}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={existing} onChange={(e) => setExisting(e.target.checked)} data-testid="gh-existing" /> The repository may already exist (add a commit to it)</label>
      </div>
      <button className={primaryBtn} disabled={!!step || !token.trim() || !validRepoName(repo.trim())} onClick={() => void push()} data-testid="gh-push">
        <GitBranch size={13} /> Push to GitHub
      </button>
      {step && <Busy>{step}</Busy>}
      {err && <Note tone="error" testid="gh-error">{err}</Note>}
      {res && (
        <Box testid="gh-done">
          <Note tone="ok">{res.created ? "Repository created and the project pushed." : "Project pushed as a new commit."}</Note>
          <a className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:underline mt-1" href={res.url} target="_blank" rel="noreferrer noopener" data-testid="gh-link">
            <ExternalLink size={11} /> {res.url}
          </a>
        </Box>
      )}
    </div>
  );
}
