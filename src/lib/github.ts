/**
 * Pushes a set of files to a GitHub repository as one commit, straight from the browser to api.github.com with the
 * person's own token. The token is never sent to Flava's servers.
 */

export interface GhFile {
  path: string;
  content: string;
}

export interface PushInput {
  token: string;
  /** User or organisation. Empty means the token's own account. */
  owner: string;
  repo: string;
  isPrivate: boolean;
  description: string;
  message: string;
  files: GhFile[];
  /** Allow adding a commit to a repository that already exists. */
  allowExisting: boolean;
}

export interface PushResult {
  url: string;
  commit: string;
  created: boolean;
}

export class GithubError extends Error {}

const API = () => (typeof window !== "undefined" && (window as { __GH_API__?: string }).__GH_API__) || "https://api.github.com";

async function gh<T>(token: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(API() + path, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GithubError("Couldn't reach GitHub. Check your connection.");
  }
  const text = await res.text();
  let data = {} as T;
  try {
    data = text ? (JSON.parse(text) as T) : data;
  } catch {
    /* not JSON */
  }
  return { status: res.status, data };
}

export function explainGithub(status: number, message: string, stage: string): string {
  const m = message.toLowerCase();
  if (status === 401) return "GitHub didn't accept that token. Check it is copied in full and hasn't expired.";
  if (status === 403 && m.includes("workflow")) return "The token can't create workflow files. Turn off \"Add CI\", or give the token the \"workflow\" scope (classic) or Workflows write permission (fine-grained).";
  if (status === 403 || status === 404) return `GitHub refused ${stage}. The token needs permission to create repositories and write contents${status === 404 ? ", and the owner name must be right" : ""}.`;
  if (status === 422 && m.includes("name already exists")) return "A repository with that name already exists on that account.";
  if (status === 422) return `GitHub rejected the request: ${message}`;
  return `GitHub said: ${message || "HTTP " + status}`;
}

export const validRepoName = (n: string) => /^[A-Za-z0-9._-]{1,100}$/.test(n) && n !== "." && n !== "..";

export async function pushToGithub(i: PushInput, step?: (s: string) => void): Promise<PushResult> {
  if (!i.token.trim()) throw new GithubError("Paste a GitHub token first.");
  if (!validRepoName(i.repo)) throw new GithubError("The repository name can only use letters, digits, dots, dashes and underscores.");
  const t = i.token.trim();
  step?.("Checking your token…");
  const me = await gh<{ login?: string; message?: string }>(t, "GET", "/user");
  if (me.status !== 200 || !me.data.login) throw new GithubError(explainGithub(me.status, me.data.message ?? "", "your account"));
  const owner = i.owner.trim() || me.data.login;
  const full = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(i.repo)}`;

  step?.("Looking for the repository…");
  let repo = await gh<{ default_branch?: string; html_url?: string; message?: string }>(t, "GET", full);
  let created = false;
  if (repo.status === 404) {
    step?.("Creating the repository…");
    const makeAt = owner.toLowerCase() === me.data.login.toLowerCase() ? "/user/repos" : `/orgs/${encodeURIComponent(owner)}/repos`;
    repo = await gh(t, "POST", makeAt, { name: i.repo, private: i.isPrivate, description: i.description.slice(0, 300), auto_init: true });
    if (repo.status !== 201) throw new GithubError(explainGithub(repo.status, repo.data.message ?? "", "creating the repository"));
    created = true;
  } else if (repo.status === 200) {
    if (!i.allowExisting) throw new GithubError("That repository already exists. Tick the box to add a commit to it (files with the same names are replaced).");
  } else throw new GithubError(explainGithub(repo.status, repo.data.message ?? "", "reading the repository"));

  const branch = repo.data.default_branch ?? "main";
  step?.("Reading the latest commit…");
  let ref = await gh<{ object?: { sha: string }; message?: string }>(t, "GET", `${full}/git/ref/heads/${branch}`);
  // A brand new repo can take a moment to have its first commit.
  for (let n = 0; n < 5 && ref.status === 404 && created; n++) {
    await new Promise((r) => setTimeout(r, 800));
    ref = await gh(t, "GET", `${full}/git/ref/heads/${branch}`);
  }
  if (ref.status !== 200 || !ref.data.object) throw new GithubError(explainGithub(ref.status, ref.data.message ?? "", "reading the branch"));
  const parent = ref.data.object.sha;
  const parentCommit = await gh<{ tree?: { sha: string }; message?: string }>(t, "GET", `${full}/git/commits/${parent}`);
  if (parentCommit.status !== 200 || !parentCommit.data.tree) throw new GithubError(explainGithub(parentCommit.status, parentCommit.data.message ?? "", "reading the commit"));

  step?.("Uploading files…");
  const tree = await gh<{ sha?: string; message?: string }>(t, "POST", `${full}/git/trees`, {
    base_tree: parentCommit.data.tree.sha,
    tree: i.files.map((f) => ({ path: f.path, mode: "100644", type: "blob", content: f.content })),
  });
  if (tree.status !== 201 || !tree.data.sha) throw new GithubError(explainGithub(tree.status, tree.data.message ?? "", "uploading the files"));

  step?.("Committing…");
  const commit = await gh<{ sha?: string; message?: string }>(t, "POST", `${full}/git/commits`, { message: i.message || "Add project from Flava", tree: tree.data.sha, parents: [parent] });
  if (commit.status !== 201 || !commit.data.sha) throw new GithubError(explainGithub(commit.status, commit.data.message ?? "", "committing"));
  const upd = await gh<{ message?: string }>(t, "PATCH", `${full}/git/refs/heads/${branch}`, { sha: commit.data.sha });
  if (upd.status !== 200) throw new GithubError(explainGithub(upd.status, upd.data.message ?? "", "updating the branch"));
  return { url: repo.data.html_url ?? `https://github.com/${owner}/${i.repo}`, commit: commit.data.sha, created };
}

/* ---------------- CI workflows ---------------- */

export const EVM_CI = `name: CI
on:
  push:
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - run: npx hardhat compile
      - run: npx hardhat test
`;

/** Slither (Trail of Bits) can't run inside Flava, so exported projects get a workflow that runs it on every push. */
export const EVM_SLITHER = `name: Slither
on:
  push:
  pull_request:
jobs:
  analyze:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: crytic/slither-action@v0.4.0
        with:
          fail-on: high
`;

export const SOLANA_CI = `name: CI
on:
  push:
  pull_request:
env:
  SOLANA_VERSION: 2.1.21
  ANCHOR_VERSION: 0.31.1
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: dtolnay/rust-toolchain@stable
      - name: Install Solana
        run: |
          sh -c "$(curl -sSfL https://release.anza.xyz/v\${SOLANA_VERSION}/install)"
          echo "$HOME/.local/share/solana/install/active_release/bin" >> $GITHUB_PATH
      - name: Install Anchor
        run: |
          cargo install --git https://github.com/coral-xyz/anchor --tag v\${ANCHOR_VERSION} anchor-cli --locked
      - run: npm install
      - run: solana-keygen new --no-bip39-passphrase --silent --outfile ~/.config/solana/id.json
      - run: anchor test
`;

export const FRONTEND_CI = `name: Frontend
on:
  push:
    paths: ["frontend/**"]
jobs:
  build:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: frontend
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - run: npm run build
`;
