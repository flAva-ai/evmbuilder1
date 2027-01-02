# Avalanche AI Flow Builder

A visual, node-based editor for Avalanche smart contracts, split into two
deliberately separate surfaces:

- **The canvas** is a deterministic visual programming tool. `Contract`,
  `Variable`, `Struct`, `Mapping`, `Function`, `Modifier`, and `Event` nodes
  compile straight to Solidity via a pure, non-AI compiler
  (`src/lib/compiler.ts`). Nothing on the canvas calls an LLM.
- **The AI Assistant** is a persistent chat panel next to the canvas. It's a
  copilot, not a node — you describe what you want, it proposes a batch of
  node/edge operations, and those get dropped onto the canvas for you to
  keep editing by hand.

## Stack

- **Next.js 15** (App Router, TypeScript)
- **React Flow** for the node canvas
- **Zustand** for canvas state (nodes/edges + the op-application bridge for the assistant) and wallet state
- **viem** for wallet connection (injected provider) and the deploy transaction — no wagmi/RainbowKit
- **solc** (real compiler, server-side) + **@openzeppelin/contracts** for import resolution — actual bytecode, not a stub
- **Claude (Anthropic API)**, used in exactly two places: the Assistant
  panel (via tool-calling) and the Audit action in the Code tab — never
  embedded in a canvas node
- **Tailwind CSS v4** for styling

## How the pieces fit together

```
┌────────────┬─────────────────────────────────────┬──────────────────┐
│  Palette   │  Canvas  |  Code  ← tabs              │  AI Assistant    │
│  (drag     │                                        │  (chat, calls    │
│  nodes in) │  Canvas tab: React Flow graph          │  /api/assistant, │
│            │  (Contract/Variable/Struct/Mapping/    │  proposes ops)   │
│            │  Function/Modifier/Event/Note nodes)   │                  │
│            │  — no AI calls here                    │                  │
│            │                                        │                  │
│            │  Code tab: full syntax-highlighted     │                  │
│            │  compiled Solidity, + Audit /           │                  │
│            │  Deploy-preview sub-tabs                │                  │
└────────────┴─────────────────────────────────────┴──────────────────┘
```

### Canvas → Solidity (deterministic, no AI)

- A `Contract` node is the root. Connect any other node type to it
  (`contract -> node` edge) to make it a member.
- Connect a `Modifier` node's output into a `Function` node's input
  (`modifier -> function` edge) to apply that modifier to the function.
- `src/lib/compiler.ts` walks the graph and emits real Solidity — imports
  for a few common OpenZeppelin parents (`ERC20`, `Ownable`,
  `AccessControl`, `ReentrancyGuard`, `Pausable`, …), structs, events,
  state variables, modifiers, and functions/constructor in order.

### AI Assistant → canvas ops (separate surface)

- `src/app/api/assistant/route.ts` sends the chat history plus a summary
  of the current graph to Claude with a `propose_canvas_changes` tool.
- Claude replies with normal chat text, and — only when asked to build or
  change something — a batch of ops: `add_node`, `add_edge`,
  `update_node`, `remove_node`.
- `useFlowStore.applyAssistantOps` (in `src/lib/flow-store.ts`) resolves
  temporary ids to real node ids, auto-lays-out new nodes near their
  parent, and applies the batch to the canvas.
- The assistant never emits raw Solidity as its answer — it always speaks
  in nodes, so anything it "writes" is inspectable and editable on the
  canvas afterward.

### Wallet connection + real deploy to Fuji

- **Connect Wallet** (top bar) connects an injected browser wallet
  (MetaMask, Core, etc. — anything exposing `window.ethereum`) via a thin
  `viem`-based store (`src/lib/wallet-store.ts`), no wagmi/RainbowKit
  needed. Shows a network badge and offers to switch/add Avalanche Fuji
  if you're on the wrong chain.
- The **Deploy** sub-tab (in the Code tab) is a real three-step flow:
  1. **Compile** — `/api/compile` runs the actual `solc` compiler
     (Node.js, server-side) against the graph's compiled Solidity,
     resolving `@openzeppelin/*` imports straight from `node_modules`.
     Returns a real ABI and bytecode — this isn't illustrative.
  2. **Constructor arguments** — a form generated from the compiled ABI's
     constructor inputs (plus a value field if it's payable).
  3. **Deploy** — signs and sends the deployment transaction from your
     connected wallet via `walletClient.deployContract`, waits for the
     receipt, and links the tx and the new contract address on Snowtrace
     (Fuji).
- Real deploy is **Fuji-only** by design — there's no mainnet deploy
  button, only the mainnet option in the Hardhat script preview (still
  available via "Show Hardhat deploy script instead" further down the
  same tab) for anyone who wants to deploy via their own tooling.

### Solidity → canvas (import)

The reverse of the compiler. **Import** in the top bar (or paste anywhere on the canvas, or drop a `.sol` file onto the window) opens a dialog that turns Solidity into nodes.

- Runs in the browser with `@solidity-parser/parser`; nothing is uploaded and no AI is involved.
- Contracts, interfaces, libraries and abstract contracts become Contract nodes with their variables, mappings, structs, events, modifiers and functions attached. Function and modifier bodies are copied exactly as written.
- Anything the node types can't express (enums, custom errors, `using for`, file-level declarations, comments) is kept verbatim in **Custom code** nodes, so nothing is dropped.
- OpenZeppelin 4 import paths are rewritten to v5; pragma vs. the bundled solc is checked; syntax errors point at the line (click to jump).
- Choose **Add below** the existing canvas or **Replace** it (replace asks for a second click).
- **Verify with compiler** compiles your source and the regenerated code with solc and compares every contract's ABI and storage layout (`/api/import-verify`).
- Files with several deployable contracts get a **Deploy** picker in the Code tab; Deploy and Save to ZIP use the chosen contract.
- Nodes now have a visible delete button (also Delete / Backspace).

### Networks and ABI

The Deploy tab has a **Fuji testnet / Avalanche mainnet** switch. The wallet must be on the chosen network (a Switch button adds/switches it); explorer links and the Hardhat deploy script follow the choice. Mainnet needs an explicit "real AVAX, can't be undone" confirmation each time. After **Compile with solc** the full **ABI** is shown with Copy and Download (`<Contract>.abi.json`).

### Other Code-tab utility actions

- **Run audit** — sends the compiled Solidity to Claude for a scored
  security + gas review (`/api/audit`).

### Save to ZIP

**Save to ZIP** (Code tab → Compiled code, next to Copy) downloads a
complete, ready-to-run Hardhat project — not just the `.sol` file:
`contracts/{Name}.sol`, `scripts/deploy.ts`, `hardhat.config.ts` (Fuji +
mainnet networks pre-wired, Solidity version auto-matched to your
contract's pragma), `package.json`, `.env.example`, `.gitignore`, and a
`README.md`. If the constructor takes arguments, the README calls that
out explicitly so it's not a silent deploy failure. Built client-side
with `jszip` — no server round-trip.

### Demo mode (for recording, presenting, offline use)

The **Demo** toggle in the top bar (or `?demo=1` in the URL, persisted via
localStorage) swaps out the AI Assistant and Audit for scripted, canned
responses — same UI, same loading states and realistic delays, zero API
calls:

- The Assistant recognizes the three suggestion chips verbatim (staking
  contract, withdraw + reentrancy guard, indexed Transfer event) and
  builds the matching nodes; anything else gets a graceful generic reply
  with no ops.
- Audit always returns the same polished, believable result (score 94,
  a couple of low/info findings, one gas suggestion).
- Everything else — the canvas, the compiler, wallet connect, real
  `solc` compile, real Fuji deploy, ZIP export — stays completely real;
  only the two AI Anthropic-backed actions are mocked.
- A small "demo" badge shows in the Assistant header and Code tab while
  it's on, so it's never ambiguous during editing. Turn it off before
  publishing if you don't want that badge on camera.

## Getting started

```bash
npm install
cp .env.local.example .env.local
# then edit .env.local and set ANTHROPIC_API_KEY
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Pick a **Template**
(top-right dropdown, or the empty-canvas grid) for a ready-made contract,
or drag nodes in from the left panel and connect them yourself. Try asking
the Assistant something like *"add a withdraw function with a reentrancy
guard modifier"*.

## Starter templates

`src/lib/templates.ts` ships six ready-made graphs, each a fully wired
node set you can load, inspect, and keep editing:

| Template | Pattern |
|---|---|
| **Staking Token** | ERC20 + 30-day lock-to-stake, custom `unlocked` modifier |
| **ERC20 Token** | Mintable/burnable token, owner-gated `mint` via `onlyOwner` |
| **NFT Collection** | ERC721 with sequential owner-only minting |
| **Simple Voting** | Struct-backed proposals, one vote per address |
| **Escrow** | Buyer/seller/arbiter release-or-refund pattern |
| **ETH Vesting Wallet** | Linear vesting with `vestedAmount`/`releasable`/`release` |

All six compile cleanly (verified against the compiler directly, not just
visually) and demonstrate the two fields that make inheritance actually
work: a contract's `baseConstructorCalls` (for parent constructors like
`ERC20("Name","SYM")`) and a function's `extraModifiers` (for inherited
modifiers like `onlyOwner` that don't need their own Modifier node).

## Saved flows

The **Flows** menu in the top bar saves and reopens flows without an account.

- **Save** (Ctrl/Cmd+S) stores the flow in this browser's localStorage; **Save as a new copy**, rename and delete are in the same menu. The top bar shows whether the open flow is saved or has unsaved changes.
- **Export / Open from a file** reads and writes `<name>.flow.json`. Files are validated on load (unknown node types, duplicate ids and files from other apps are rejected; connections to missing nodes are skipped with a notice). Use this to back up, move between browsers or share a flow.
- **Draft autosave:** the canvas is saved as a draft a moment after each change and restored on the next visit.
- Browser storage can be cleared by the user or the browser, so export anything you can't afford to lose.

Storage sits behind the `FlowRepository` interface in `src/lib/flow-persistence.ts`. Browser storage is the default; once a user signs in, `getRepository()` returns the account-backed repository instead (see below).

## Accounts and cloud flows (MongoDB)

Optional. Without the settings below the app works exactly as before, with flows kept in the browser.

1. Create a MongoDB database (Atlas or self-hosted) and set, in `.env.local`:
   - `MONGODB_URI`: the connection string
   - `MONGODB_DB`: database name (default `avalanche_flow_builder`)
   - `AUTH_SECRET`: a random string of at least 32 characters (`openssl rand -base64 48`)
2. Start the app. The **Flows** menu now shows **Sign in with wallet to sync**.

How it works:
- **Sign-in is a wallet signature**, no password and no fee. The **Sign in** window asks whether you use an EVM wallet or a Solana wallet (Phantom, Solflare, Backpack); EVM users also pick the chain to start on. The server issues a one-time nonce (valid 5 minutes, deleted on first use), the wallet signs the message, the server verifies it and sets an HTTP-only, SameSite=Lax session cookie (30 days, `Secure` in production). Solana signatures are verified as Ed25519 against the wallet's public key; EVM ones with viem. Accounts are keyed by address: `0x…` for EVM (unchanged from before) and `sol:<public key>` for Solana, so the two never collide. Smart-contract wallets that can't produce a plain signature aren't supported yet.
- **Flows** live in the `flows` collection, always queried by owner address, so one user can't read or change another's flows even by guessing an id. Limits: 200 flows per account, 5 MB per request. Mutating requests must come from the same origin.
- **Browser flows** can be copied into the account once from the Flows menu. The draft autosave always stays in the browser.
- Indexes (`flows: owner + updatedAt`, a TTL on `authNonces`) are created on first connection.
- For local development without a database, set `AFB_DEV_MEMORY_DB=1` (ignored in production). Flows then live in server memory and vanish on restart.

The routes are `/api/auth/{session,nonce,verify,logout}` and `/api/flows[/id]`; the logic is in `src/server/`, with MongoDB isolated in `src/server/mongo-db.ts`.

## Usage logging, plans and admin

With accounts enabled, the server features that cost something to run need a signed-in account, and every call is logged against it. Without accounts configured (local development) they run open and unlogged.

- **Gated and metered:** `compile`, `audit` (AI), `assistant` (AI), `verify` (import check), `deploy_preview`, `solana_overview`, `solana_cost`. The canvas, code view, importer and flow saving stay free. `solana_tx` (a transaction sent through the RPC proxy) is logged but never limited. Other RPC reads aren't logged.
- **Users** are created on first sign-in (`users` collection: account key, family, plan, `planUntil`, created, last sign-in, sign-in count).
- **Usage log** is the `usage` collection: one row per call (account, feature, time, HTTP status, duration). Only 2xx calls count toward a quota, so failed or invalid requests are free. Rows are kept until you delete them.
- **Plans** are `free` and `pro`, with monthly limits (the month is UTC) in `src/server/plans.ts`, which is where to change the numbers. A user hitting a limit gets HTTP 402 (`code: "quota_exceeded"`) and a "Monthly limit reached" notice; an ended session gets 401 (`code: "signin_required"`) and returns to the sign-in screen with the canvas kept. Counting isn't atomic, so a burst of simultaneous calls can overshoot a limit by a few.
- **Users see** their own usage under **Flows menu → Usage this month** (`GET /api/usage`).
- **Admin:** set `ADMIN_ACCOUNTS` to a comma-separated list of wallet addresses (EVM or Solana) or email addresses. Those accounts get **Admin: usage, settings and codes** in the Flows menu (more admins can be made from the admin page; see "Admin settings" below), which opens `/admin`: totals, per-account usage per feature, the latest calls, CSV exports (summary, or the raw call log) and a **Give Pro (30 days)** button. The same switch is `POST /api/admin/plan` with `{ owner, plan, days? }`; a payment webhook will call this later. A pro plan past `planUntil` counts as free.

### AI cost, payments and the pricing page

- **Models:** the audit and assistant use `claude-sonnet-5-5` by default. Set `AI_MODEL_AUDIT` / `AI_MODEL_ASSISTANT` to change either (a cheaper model suits the assistant). Requests are capped (audit: 60,000 characters; assistant: 40 messages, 8,000 characters each, 120,000 characters of canvas) so one call can't cost far more than the pricing table assumes. The assistant's fixed instructions are marked cacheable.
- **Cost per account:** every AI call logs its model, token counts and an estimated dollar cost (`AI_PRICES` in `src/server/plans.ts`; update it when prices change). `/admin` shows estimated AI cost per account and in total, and the CSV exports include it. Users never see these figures.
- **Limits** (free / pro per month): 100 / 5,000 compiles, 3 / 40 audits, 15 / 300 assistant messages, plus the others in `src/server/plans.ts`.
- **Payments (Stripe, optional):** create a recurring monthly Price, set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_PRO` and `STRIPE_WEBHOOK_SECRET`, and point a webhook at `/api/stripe/webhook` for `checkout.session.completed` and `customer.subscription.created/updated/deleted`. Without them the site runs and the Upgrade button says payments aren't switched on. Checkout and the billing portal are Stripe-hosted pages; no card data touches this app. The webhook verifies Stripe's signature, ignores out-of-order older events, and sets Pro to the end of the paid period plus 3 days of grace so a missed renewal event doesn't cut someone off. Cancelling keeps Pro until the period ends.
- **`/pricing`** lists both plans from the live limits, upgrades through Stripe Checkout, and shows Manage billing to subscribers. The usage meter and the "limit reached" notice link to it.

## Email sign-in (no wallet needed)

People without a wallet can sign in with an email address: Flava emails a one-time link (works once, expires in 10 minutes). They can build, read the generated code, use templates and take the tour. They connect or create a wallet only when they want to deploy (the guide has a "Get a wallet" step). Flava does not create or hold wallets or keys for anyone.

- Needs `RESEND_API_KEY`, `EMAIL_FROM` (a verified sender, e.g. `Flava <login@yourdomain>`) and `APP_URL` (e.g. `https://flavatech.net`) on the server. `RESEND_API_URL` can override the endpoint (must be public https). Without these the email box is hidden.
- The link goes to `/?signin=<token>`; the page then POSTs the token, so mail scanners that only open links cannot use it up. Only a hash of the token is stored. The reply never reveals whether an address already has an account. Limits: 3 links per address per 10 minutes and 10 per IP per hour.
- An email account is `mail:<address>`. After signing in it picks EVM or Solana on the start screen like anyone else. On a local dev server with the in-memory database and no email key, the link is shown on screen instead of emailed (never in production).

## Admin settings, Pro codes and accounts

`/admin` (for admins) has four tabs.

- **Overview:** usage and accounts as before, plus an account search and per-account **Make admin / Remove admin** and **Suspend / Unsuspend**. A suspended account is signed out and refused by the server. Accounts in `ADMIN_ACCOUNTS` can't be demoted or suspended, and you can't remove your own admin rights or suspend yourself, so you can't lock everyone out.
- **Settings:** (1) site controls: new sign-ups on/off, maintenance mode (server features refuse everyone except admins and a notice shows on every page), and an announcement banner; (2) plan limits per feature for Free and Pro (empty = unlimited), monitors kept and deployments kept; (3) chains: switch a chain off (hidden from pickers; new monitors and dashboard entries refused) or replace its RPC / explorer address (https and public only). Changes reach everyone within about 10 seconds. Only values that differ from the built-in defaults are stored. API: `GET/PUT /api/admin/settings`, public `GET /api/site`.
- **Pro codes:** make one custom code (e.g. `LAUNCH30`) or up to 100 generated ones (`FLAVA-XXXX-XXXX-XXXX`) with days of Pro, total uses and an optional expiry; switch codes off. People enter a code under **Have a Pro code?** on the pricing page or the usage meter (`POST /api/redeem`). Days stack on any Pro time left; a person can use a code once; use counts are enforced atomically; people with an active subscription are told to keep the code. Admin API: `/api/admin/codes`.
- **Teams:** every team with member and item counts, and delete.
- **Feedback:** the inbox for the feedback form (below): filter by new/all and kind, mark done or reopen, delete.

## Feedback form

A **Feedback** button (top bar on wide screens, and the header of the guide and pricing pages) opens a form: kind (something broken, an idea, a question, something liked), a message of 5 to 2,000 characters, and an optional email for a reply (prefilled for email accounts). It works signed in or out and needs the database, so it is hidden when accounts aren't configured. Saved with each message: the page path (no query string), the chain type, the browser's user-agent text (200 characters), and the account if signed in. Limits: 6 messages per IP per hour and 15 per account per day, with a hidden honeypot field for bots. Admins read and triage messages in the **Feedback** tab on `/admin` (`GET/PATCH/DELETE /api/admin/feedback`); the form posts to `POST /api/feedback`.

## More Solana tools

- **Authority > Squads handoff:** paste a Squads v4 multisig address and Flava checks it, finds the vault and fills it in. Before any transfer Flava also looks at the new authority: it refuses the program's own address, a Squads multisig account (which can never sign) and the current authority, and asks for a second tick on an address nothing has ever happened at (a typo, usually).
- **Verify build:** compares a `.so` file with the code on chain by hash, then writes the exact `solana-verify` commands for your public repository. Flava can't run a verified (Docker) build for you, and the cloud build isn't reproducible.
- **Priority fee:** an optional fee on deploys, upgrades, authority changes and the launchers, with the cost shown and a hard ceiling of 10,000,000 micro-lamports per unit.
- **NFT:** one-of-one NFTs and sized collections with Metaplex Token Metadata, royalty, optional lock, and adding an NFT to a collection you control (checked before anything is minted).
- **Token launcher > Token Extensions:** Token-2022 tokens with a transfer fee, non-transferable ("soulbound") tokens and name/symbol stored on the token. Collecting withheld fees isn't built yet.
- **Send tokens:** pays a list of `address, amount` lines in batches of as many recipients as fit one transaction (about 5 to 8), creating token accounts as needed. Works with standard and Token-2022 tokens. It stops at the first failed batch and lets you put the unsent ones back in the list.

## More EVM tools

- **Verify > Sourcify:** a free, key-less source registry that many explorers and wallets read. Flava sends your standard-JSON source and Sourcify works out the constructor arguments from the deployment. Override the server with `AFB_SOURCIFY_API` (public https).
- **Approvals:** paste `token, spender` lines, see each allowance (None, a number, or Unlimited), and revoke with one click (sets it to zero after a simulation). It can't list every approval you ever made; that needs a log-indexing service.
- **Slither:** Flava can't run it (it's a Python tool), so exported EVM projects include `.github/workflows/slither.yml` using the `crytic/slither-action`, which runs on every push and fails on high-severity findings.

Already built and not repeated: governance (Governor, Governance Token, Timelock), staking and yield farm, ERC-4626 vault templates, CREATE2 in Multichain.

## Frontend builder

`/frontend` (linked as **Frontend** in the toolbar) designs a Next.js app as a graph of nodes and writes typed, strict TypeScript. No wallet or account is needed.

- Nodes: Page, Layout, API route, Component, Hook, Utility and Type (interface, alias, enum). Props, params, state and fields are typed rows. Dynamic routes (`[slug]`, `[...rest]`, `[[...rest]]`, `(group)`) get typed `params`.
- A line from one node's right handle to another's left handle becomes an import (`@/…`). Only sensible connections are allowed. Empty JSX boxes render the connected components with placeholder props that compile. `"use client"` is added for state, hooks and event handlers.
- Problems show on the node: invalid names, bad routes, duplicate files, circular imports. The real TypeScript parser (`/api/frontend-check`, rate limited) shows syntax errors on the node that wrote the file. It does not type-check; run `npm run typecheck` in the generated app for that. Nodes with errors are left out of the output.
- **Download** gives a zip with `package.json`, `tsconfig.json`, `next.config.ts` and `.gitignore` around the code. **Push to GitHub** uses the same exporter as the other tools (your token stays in the browser), with an optional CI workflow that typechecks and builds.
- The canvas autosaves in the browser (`afb.frontend.flow.v1`). It is not saved to your account or teams.
- Code: `src/lib/frontend/` (compiler, store, scaffold), `src/components/frontend/`, `src/types/frontend.ts`.

## Ads (free accounts only)

People on a free account see ads; **Pro accounts never do**. Everything is controlled from **Admin > Ads**.

**Where ads appear:** under a tool after it finishes an action, at the bottom of the dashboard, the guide, the pricing page and some tool tabs (tests, docs, gas, storage, dapp, GitHub, verify, size), plus an occasional full-screen pop-up. The pop-up only shows after the second finished action, at most once per 10 minutes and 3 per visit (both adjustable), and closes with Esc or its Close button.

**Never shown:** during Deploy, compile, wallet or signing screens, sign-in, the guided tour, the admin area, or while any dialog is open. Every ad is labelled "Sponsored" or "Advertisement" and links to "Remove ads with Pro".

**Your own (house) ads:** title, text, button, https link and optional https image, which places to show in, weight, start/end dates and an on/off switch. The table counts views and clicks. Clicks go through `/api/ads/click/<id>` and open the saved link.

**Per-place switches:** master switch, then each place on/off and what to show there (your ads then Google, Google then yours, yours only, Google only).

**Google ads (AdSense):**
1. Create and get approved for an AdSense account for your domain.
2. In AdSense create one display ad unit per place; copy the publisher ID (`ca-pub-...`) and each unit's ID.
3. In AdSense > Privacy & messaging, publish Google's consent message (needed for visitors in the UK, EEA and Switzerland).
4. In Admin > Ads enter the publisher ID and unit IDs, tick "I have published Google's consent message" and switch Google on. Google's script only loads once all of that is set.
5. `/ads.txt` is generated from the publisher ID.

Google ads only appear in the inline slots, never inside the pop-up (Google does not allow its ads in custom overlays), so the pop-up shows your own ads only.

## Start screen

Flava opens on a start screen: choose **EVM** or **Solana** first. With accounts enabled (see above) nothing else is shown until the user signs in with a wallet of that type; EVM users also pick the chain to start on. Choosing Solana opens the Solana builder. Without accounts configured there is nothing to sign in to, so the choice is just remembered in the browser (**Flows menu → Change** goes back). Signing out clears the canvas and returns to the start screen.

## Chains

**EVM:** Avalanche (Fuji, mainnet), Ethereum (Sepolia, mainnet), Base, Arbitrum, Optimism, Polygon, BNB Chain, Linea and Scroll, each with a testnet and mainnet, defined in `src/lib/chains.ts`. Avalanche stays one click away in the Deploy tab; the rest are under **More chains**. Mainnets need the confirmation checkbox. The deploy script, Hardhat config and explorer links all come from the same registry, and the exported project includes every network. Add a chain by adding one line there, or use **Add your L1** below for any EVM chain with an RPC.

Contracts compile for the **Cancun** EVM version (OpenZeppelin 5.x needs it for ERC-1155 and some utilities). All listed chains support it as of this release; if you target an older chain, check its EVM version first.

**Solana:** the Solana tools (below) work for everyone. With accounts enabled you sign in with a Solana wallet; without accounts you connect a wallet or paste any address (read-only). Visual Solana program building and deployment are not part of this builder yet.

## Solana tools (Helius)

All Solana calls go through TypeScript route handlers that talk to [Helius](https://www.helius.dev); the API key stays on the server and never reaches the browser or any error message.

Configure it in `.env.local`:

```dotenv
SOLANA_DEFAULT_NETWORK=devnet
SOLANA_DEVNET_RPC_URL=https://api.devnet.solana.com
SOLANA_TESTNET_RPC_URL=https://api.testnet.solana.com
SOLANA_MAINNET_RPC_URL=https://api.mainnet-beta.solana.com
HELIUS_API_KEY=
```

- `SOLANA_DEFAULT_NETWORK` is the network the Solana page opens on (`devnet`, `testnet` or `mainnet`; anything else means devnet).
- `SOLANA_*_RPC_URL` is the endpoint for each network. The values above are Solana's public RPCs: fine for development, heavily rate limited.
- `HELIUS_API_KEY` (create one at dashboard.helius.dev) sends **devnet and mainnet** through Helius instead, which adds priority-fee estimates and token/NFT lookups and raises the limits. Helius has no testnet, so testnet always uses `SOLANA_TESTNET_RPC_URL`. A `*.helius-rpc.com` URL placed in any `SOLANA_*_RPC_URL` also switches the Helius features on. `HELIUS_RPC_URL_<NETWORK>` is an explicit override that beats everything (dedicated node, tests).
- On a non-Helius RPC the asset count shows "n/a" and priority fees fall back to percentiles of recent network fees.

**Mainnet needs Helius.** Mainnet is only offered while Helius is configured (`HELIUS_API_KEY`, or a `helius-rpc.com` URL) and answering a health check (one credit, cached 60 s when healthy and 15 s when not, so it recovers by itself). Otherwise only devnet and testnet are available: the Mainnet button is disabled with the reason, the API answers 403 for mainnet, and `SOLANA_DEFAULT_NETWORK=mainnet` falls back to devnet.

What a Solana user gets, with a Devnet / Testnet / Mainnet switch:
- **Wallet:** SOL balance, token and NFT count (Helius DAS), and priority-fee levels (`getPriorityFeeEstimate`, or percentiles of recent fees on the public RPC).
- **Deploy cost estimator:** enter a compiled program size and get rent for the program and program-data accounts, the refundable upload buffer, network fees, the total, and the balance the wallet needs at the peak. Rent is read **live from the network** for each account size instead of being hard-coded, so it follows any change to the rent rate (a 10x reduction has been proposed). Fees assume the base fee per transaction and about 1 KB of program per write; priority fees are extra.

Routes (with accounts enabled they need a Solana session, same-origin, 60 requests a minute per account. Without accounts, `config`, `overview` and `deploy-cost` serve public chain data to anyone at 30 requests a minute per IP, and `rpc` answers 401):
- `GET /api/solana/config` (no sign-in; reports the default network and which provider serves each one, never a URL)
- `GET /api/solana/overview?cluster=devnet|testnet|mainnet`
- `GET /api/solana/deploy-cost?cluster=&programBytes=&maxLenBytes=`
- `POST /api/solana/rpc`: a pass-through limited to the methods a wallet-side deploy needs (blockhash, simulate, send, status, fee and rent lookups). Not an open proxy.

The rate limiter is in memory per server instance; behind several instances use a shared store.

### What it costs to run

Helius plans (from helius.dev/pricing, checked 14 Dec 2026, so confirm before relying on them): Free $0 for 1M credits a month at 10 RPC requests per second and 2 DAS per second; Developer $49 for 10M credits, 50 RPC and 10 DAS per second; Business $499 for 100M credits; Professional $999 for 200M. A standard RPC call costs 1 credit, a DAS call 10, a Priority Fee API call 1.

In this app one wallet-panel load is about 12 credits (balance 1, fee estimate 1, asset count 10) and is cached for 10 seconds per account. One deploy-cost quote is 3 credits. So the Free plan covers roughly 80,000 panel loads a month, and the Developer plan ten times that. DAS is the expensive call; remove the asset count if credits get tight. Hosting and MongoDB are separate costs.

## Solana program builder (Anchor)

Choose **Solana** on the start screen and the canvas becomes an Anchor program builder. Connect nodes to a **Program** node:

| Node | Becomes |
|---|---|
| Program | `declare_id!` + `#[program] pub mod` |
| Instruction | a handler `pub fn`, its `#[derive(Accounts)]` struct and its arguments |
| Account | an `#[account]` struct with `#[derive(InitSpace)]` (size shown on the node) |
| PDA | `seeds = [...], bump` for the Account node it is connected to (text, account and argument seeds) |
| Data type / Event / Error codes | `AnchorSerialize` struct / `#[event]` / `#[error_code]` enum |
| Custom Rust | raw Rust, inside the program module or after it |

The **Code** tab shows `lib.rs`, the IDL (Anchor 0.30+ format, spec 0.1.0), a discriminators table (first 8 bytes of SHA-256 of `global:<ix>`, `account:<Name>` and `event:<Name>`), `client/` (a typed TypeScript client), `Cargo.toml`, `Anchor.toml` and a test stub, and downloads an **Anchor project (.zip)**. Problems (bad names, unknown account types, missing `max_len`, init without a payer or System Program, seeds that point at nothing…) show on the node and in the Code tab. **Import** reads an existing `lib.rs` back into nodes; anything it can't express is kept as Custom Rust. Four templates: Counter, SOL Vault, On-chain Notes, Poll.

Code lives in `src/lib/solana/` (`anchor-compiler.ts`, `anchor-import.ts`, `rust-types.ts`, `anchor-project.ts`, `templates.ts`, `layout.ts`). Targets Anchor 0.31.1. The client (`client/idl.ts`, `client/index.ts`) has typed instruction builders, PDA helpers (`findCounterAddress(authority)`), account fetchers, event subscriptions and a custom-error lookup; it type-checks under `strict` and its PDAs, instruction data and account encoding were checked against the real `@coral-xyz/anchor` 0.31.1 runtime. It generates code; it does not compile or deploy it (run `anchor build` / `anchor test` yourself), and the generated IDL is a prediction that `anchor build` should reproduce.


### Importing an existing Anchor program

Paste your `lib.rs` anywhere on the Solana canvas (or press the Import button, drop a `.rs` file on the window, or upload one). A live preview shows the nodes it becomes as you type. Instruction bodies are kept exactly as written, an Accounts struct shared by several instructions is copied into each one, and anything the nodes can't express is kept as Custom Rust. **Check import** reads the Rust a second, independent way and confirms every instruction, account, event and error code made it into the nodes, then re-imports the generated code to confirm it round-trips. It is not a compile; run `anchor build` for that. Everything runs in the browser.

### Deploying to devnet / testnet (Deploy tab)

The **Deploy** tab uploads a compiled Anchor program (`target/deploy/<name>.so`, built with `anchor build`) to devnet or testnet using your own wallet.

1. Pick the network, upload the `.so`, and upload the program keypair (or "Generate new", which downloads `<name>-keypair.json` and sets the Program ID in the diagram). Re-deploying to an existing Program ID upgrades it and needs only your wallet (the upgrade authority).
2. Connect your wallet. "Get test SOL" requests an airdrop. A live cost quote shows rent (recoverable) and fees.
3. Deploy. The binary is written to a buffer account in chunks, verified byte for byte, then deployed. An interrupted upload can be resumed, or the buffer closed to refund its rent.

Your wallet signs every transaction in the browser; the RPC key never leaves the server (calls go through `/api/solana/rpc`). Mainnet is not offered from this tab.

## Inspect, interact and lint tools

**EVM (Code panel tabs)**
- **Lint**: a rule-based first pass over the generated Solidity (tx.origin, reentrancy, unchecked calls, delegatecall, selfdestruct, missing access control, weak randomness, old compilers and more). It runs in the browser, is free and unmetered, and is not an audit.
- **Interact**: call any function of the compiled or deployed contract (or a pasted ABI) at any address. Reads, simulation before sending, and writes via your wallet with decoded events. Mainnet and real-funds networks need an explicit confirmation.
- **Tx**: paste a transaction hash to see the decoded call, events, status and, for reverts, the reason (custom errors included). Runs in the browser against the network's RPC.

**Solana**
- **Code > Lint**: Anchor-specific checks (missing signer or `has_one`, arbitrary CPI, unchecked accounts, `init_if_needed`, unchecked close, arithmetic, `remaining_accounts`, `unwrap`, narrowing casts).
- **Inspect tab**: *Account* (balance, owner, rent, parsed token data, Anchor accounts decoded with your IDL or a pasted one, hex dump, list every account of one type); *Transaction* (instructions with names and accounts, inner calls, SOL and token changes, events, logs, error explanation); *PDA* (derive an address from seeds, locally).
- Account and transaction lookups go through `/api/solana/account`, `/api/solana/tx` and `/api/solana/program-accounts` and count against the `solana_inspect` and `solana_decode` monthly quotas (free 300 / 200, pro 10000 / 5000).

## Light and dark theme

Everyone can choose Light, Dark or Match device. Dark is the default. The choice is a small button in the builder's top bar (it steps through the three), a three-way switch on the sign-in/start screen, `/pricing` and `/admin`, and it is remembered in the browser (`afb.theme`). It is applied by a tiny inline script before the page paints, so there is no dark flash on a light-theme reload, and it still works when browser storage is blocked (for that visit). All colours are tokens in `src/app/globals.css`; the light values are in the `:root[data-theme="light"]` block, so a new component only needs to use the `var(--…)` tokens to follow the theme.

## Analytics (page views and deployments)

With MongoDB configured, the app records page views and deployments in an `events` collection, and `/admin` shows them under "Traffic and deployments": page views, unique and returning visitors, views per day, top pages, referrers, deployments per day and per network (confirmed and failed), the latest deployments, and a CSV export (`/api/admin/analytics?days=30&format=csv`).

- **Privacy:** no IP address, user agent or cookie is stored. A visitor is a random id the browser keeps in `localStorage` (`afb.vid`). Browsers sending Do Not Track or Global Privacy Control are not counted, and known bots are ignored. A signed-in account is attached by the server from the session, never taken from the request.
- **Deployments** are reported by the browser after a confirmed deploy (or a failure that wasn't a wallet rejection) for both EVM and Solana, so treat them as analytics, not proof. The collection endpoint `POST /api/analytics/event` is public, same-site only, rate limited per IP and validates every field; it always answers 204.
- Without MongoDB nothing is stored. Days are UTC. A very busy range reads at most the newest 200,000 events and says so on the page.

## Developer tools (Tools tab)

Both builders have a **Tools** tab (EVM: in the Code panel; Solana: next to Inspect).

**EVM**
- **Tests**: Hardhat (TypeScript) and Foundry tests generated from the compiled ABI and the source (deploy, reads, Ownable, Pausable, ERC-20/721 behaviour, access-control reverts, events). Calls use sample arguments and skip with a printed reason if the contract refuses them. The project zip includes them.
- **Gas and size**: deployed and init-code size against the 24,576 / 49,152 byte limits, per-function gas estimates, tips.
- **Verify**: publishes source to an explorer. Etherscan family (one key, chain id sent to the v2 API), Snowtrace (no key) or any Etherscan-style API. The standard-json input is rebuilt on the server with the same settings as deploys (verified to give identical bytecode). The key is used for one request and never stored. Custom API addresses must be public https (checked server-side). Metered as `explorer_verify`; status polling is not metered. Env overrides for testing: `AFB_ETHERSCAN_API`, `AFB_SNOWTRACE_API`, `AFB_SNOWTRACE_TESTNET_API`.
- **Upgrade**: readiness check (constructors, immutables, initial values, selfdestruct, delegatecall, non-upgradeable OpenZeppelin imports), deploy a UUPS or Transparent proxy for a deployed implementation, read a proxy (type, implementation, admin, owner), upgrade, transfer ownership. `@openzeppelin/contracts-upgradeable` is installed so upgradeable code compiles and imports.
- **Token launcher**: ERC-20 with mintable / burnable / pausable / permit / cap options; puts the code on the canvas.
- **dApp front end**: a Next.js app (viem) listing every function; **GitHub**: one-commit push (see below).

**Solana**
- **Tests**: an Anchor TypeScript suite generated from the IDL (instructions in order, derived accounts left to Anchor, extra signers funded). It type-checks against the real Anchor types, but needs `anchor test` to run, which can't run in this build environment: expect to adjust sample values.
- **Size and cost**: choose `target/deploy/<name>.so` to see program-data rent, peak balance needed, fees, headroom; rent per account type from the IDL.
- **Authority**: read who can upgrade a program; transfer the upgrade authority (e.g. to a Squads vault), make it immutable, or close it. Typed confirmation for each.
- **Token launcher**: SPL mint + token account + supply + Metaplex metadata, with optional revoking of mint/freeze authority.
- **dApp front end** (Next.js + Anchor, generic over the IDL) and **GitHub**.

**GitHub export** pushes the project (and optional `frontend/`, CI workflows) as a single commit straight from the browser to api.github.com with the person's own token; the token never reaches Flava's servers. Classic tokens need `repo` (+ `workflow` for CI).

Not verified against live services: Etherscan/Snowtrace, GitHub, Metaplex on a real cluster, `anchor test`, Foundry (compile-checked only). Each is covered by local mocks in the test scripts.

### Security scan

The Lint tab (EVM) and Lint view (Solana) are a free, in-browser, rule-based security scan. Besides the basics it
checks unchecked ERC-20 return values, strict balance comparisons, `msg.value` in loops, signatures with no replay
protection, ether sent to caller-supplied addresses, shadowed variables, unprotected upgradeable implementations,
uncapped owner minting, and for Anchor: token accounts with no mint/owner check, the same account type passed
twice, and caller-supplied bumps. **Download report** saves `SECURITY-REPORT.md`; the same file is included in
every exported project and GitHub push. The Deploy tab warns when a high-severity finding exists (it never blocks).
It is a first pass, not an audit.

### Simulation before signing

Nothing risky reaches your wallet unchecked. **EVM:** deploys run the constructor against the chain first
(`estimateGas`) and Interact writes run `simulateContract`; if it would revert, the revert reason is shown and
nothing is sent unless you click again. The **Simulate** buttons show gas and a fee estimate without sending.
**Solana:** every transaction (program deploy, token launch, authority changes) is run through
`simulateTransaction` first; a failing one is stopped with a plain-English reason, and the token and authority
tools have **Simulate** buttons showing compute units, base fee and program logs. If an RPC can't simulate, the
check is skipped quietly. A simulation reflects the chain state right now and can differ from the real result.

### Multi-chain deploy and Safe handoff

**Multi-chain** (EVM Tools tab) deploys one contract to several chains at the **same address** through the standard
CREATE2 factory (`0x4e59…956C`). The address depends only on the salt, the code and the constructor arguments, so it is
shown before you deploy. Flava checks each chain first: a chain without the factory is skipped, a chain where the
address already has code is left alone, and a constructor that would revert is caught by a simulation before any
signing. Because the factory creates the contract, `msg.sender` in the constructor is the factory, so Flava warns when
a constructor assigns ownership to `msg.sender`; pass the owner as an argument instead.

**Safe handoff** moves a contract under a Safe multisig. It confirms the address really is a Safe on the selected
network (reads owners and threshold, warns on a 1-signature Safe), then either sends `transferOwnership` from the
owner's wallet or downloads a JSON file for the Safe app's Transaction Builder (also for `acceptOwnership` on
Ownable2Step contracts). The Safe address differs per chain unless it was created identically.

### Monitoring and alerts

The **Monitor** tab (EVM and Solana Tools) sends a message to a Slack, Discord or custom webhook when something
changes. EVM: new events (optionally only named ones, with the ABI), an implementation, proxy admin or `owner()`
change, or the native balance crossing a level. Solana: a program's upgrade authority changing or the program being
redeployed, a balance crossing a level, or new (optionally only failed) transactions. Each monitor remembers what it
last saw, so it alerts on changes, not on every check, and a balance alert re-arms once the balance recovers.
**Send test** checks the webhook first, **Check now** runs one monitor immediately, and the last 50 alerts (with
delivery status) are listed. Free accounts get 3 monitors, Pro 50 (`MONITOR_LIMITS` in `src/server/plans.ts`).
Monitoring needs accounts (MongoDB and `AUTH_SECRET`).

The scheduled check is `/api/monitor/run`. Set `CRON_SECRET` (16+ characters) in Vercel. `vercel.json` runs it
**once a day** because that works on every Vercel plan; for checks every few minutes either change the schedule to
`*/5 * * * *` (needs a paid Vercel plan) or call the URL from any scheduler such as cron-job.org with the header
`Authorization: Bearer <CRON_SECRET>`. Webhook and custom RPC addresses must be public https addresses.

### Publish on Vercel

The dApp front end tab (EVM and Solana) has **Publish on Vercel**: paste a Vercel token (vercel.com/account/tokens),
optionally a team id, and Flava builds the generated Next.js app on your account and shows the live address. The
request goes through `/api/vercel-deploy` so the token reaches Vercel from the server; it is used for that request
only and is never stored or logged. Only public `NEXT_PUBLIC_*` settings (contract address, cluster, app name) are
added to the build, and build errors are shown with the last log lines. Counted as `vercel_deploy` (free 10 / pro 300 a
month). For tests, `AFB_VERCEL_API` points the server at a mock (ignored in production).

## NFT, vesting and airdrop launchers

Tools tab "NFT, vesting, airdrop" (works even when the canvas is empty or has errors):

- **NFT collection**: ERC-721 with paid public mint, supply cap, per-wallet limit, sale toggle, ERC-2981 royalties, base URI, optional burnable and enumerable.
- **Vesting wallet**: OpenZeppelin VestingWallet with optional cliff. The page converts a start date and months into the constructor arguments. Fund the wallet after deploying (its constructor is not payable).
- **Merkle airdrop**: paste a CSV of `address,amount`, get the root, per-wallet proofs (JSON download) and a claim contract with a deadline and a sweep after it.

Each generator can put its contract on the canvas, ready to compile, simulate and deploy. Generated contracts are starting points: review them (the Lint tab) before mainnet.

## Fuzz and invariant tests

The Tests tab also generates Foundry fuzz and invariant tests (`test/<Name>.fuzz.t.sol`, `test/<Name>.invariant.t.sol`) and includes them in the project zip.

- **Fuzz**: every function is called with random arguments and callers. A Solidity panic (failed assert, division by zero, bad array index) fails the test; ordinary reverts do not. Owner-only functions must reject strangers. ERC-20s also get transfer, allowance and "cannot overspend" properties.
- **Invariants**: a handler calls every state-changing function at random from several accounts. It fails if any call panics, if tracked balances exceed total supply, or (for tokens with no mint/burn) if supply changes.
- Overflow and underflow revert safely in Solidity 0.8, so they are ignored; set `STRICT_ARITHMETIC = true` in the files to fail on them too.
- Run: `forge install foundry-rs/forge-std`, then `forge test` (`--fuzz-runs 5000` to search harder). A failure prints the exact arguments that broke it.

## Documentation generator

Tools tab "Docs": a Markdown reference (`docs/<Name>.md`, also in the project zip) with constructor, functions, public variables, events, errors, who can call what, and inherited functions (after a compile). A second file is your source with NatSpec added where it is missing (undescribable names get a TODO). Your own NatSpec is kept and used.

## Multisend

Tools → **Multisend**. Send ETH/AVAX or an ERC-20 to many addresses from a CSV (`address,amount`) in batches. The
contract is stateless (no owner, exact `msg.value`, total checked before any send, `SendFailed(index, to)` if a
recipient refuses). It is deployed once per chain from the page and remembered in this browser. Every batch is
simulated before the wallet is asked; ERC-20 sends need an approval first. Balance shortfalls block the send.

## Storage layout diff

Tools → **Storage layout**. Save the deployed version as a baseline, paste the new one, and get a verdict from
solc's `storageLayout`: appended variables and use of `__gap` are fine; inserting, moving, removing or retyping a
variable, changing a struct, array length, mapping key or inheritance order is a **problem**; renames are warnings.

## More starter templates

27 EVM templates (10 new: payment splitter, crowdfunding, subscription, token faucet, soulbound badge, English
auction, timelock queue, tip jar, ERC-4626 vault, governance token) and 9 Solana ones (5 new: guestbook, crowdfund,
tip jar, arbiter escrow, time-locked vault). They are generated: edit `scripts/template-sources.ts` / `scripts/sol-template-sources.ts`, then
`npm run gen:templates`, which imports each source with the real importers and rewrites `templates-extra.ts`.

## Deployment dashboard

`/dashboard` (link in the Flows menu). Contracts and programs deployed while signed in are added automatically (or
add one by hand). Each card reads the network live from the browser: balance, `owner()`, ERC-20 name/symbol/supply,
EIP-1967 proxy target, Solana upgrade authority and size, and how many monitors watch it. Limits: 25 (free) / 500
(Pro) per account. Custom networks need a public https RPC address. **Watch this** on a card creates a monitor in two clicks (ownership/upgrade changes, all events if the ABI was saved, or Solana program changes); the webhook address is remembered in the browser.

## Team workspaces

`/teams` (link in the Flows menu). **Creating** a team is Pro (up to 3 each, 10 members, 100 shared items);
**joining** is free. Roles: *admin* (people, invitations, delete the team, remove anything), *editor* (share, remove
their own), *viewer* (look and copy). Invitations are single-use links (144 random bits) that expire after 7 days.
What is shared are **copies**: a flow (Flows menu → "Share a copy with a team…", opened on a teammate's canvas as
an unsaved flow) or a deployment record (added to a teammate's dashboard on request). Personal flows are never
exposed. A team always keeps at least one admin. People are shown by wallet address (no emails are stored). A **Recent activity** list (latest 200 kept) shows who joined, changed roles, shared or removed things; it never contains invitation codes.

## Guided tour (build and deploy, on the real canvas)

The **Tour** button in the top bar (also the welcome banner, the empty-canvas screen and links on `/guide`) runs an
interactive walkthrough with a spotlight on the real controls. EVM: add a Contract, Variable and Function, name them,
connect them, read the Solidity, connect a wallet, simulate and deploy. Solana: add a Program, Instruction and
Account, connect them, read the Anchor code, then build and deploy to devnet. Each action step waits for the person
to do it (and moves on by itself) or does it for them with **Do it for me**; Back, Skip and Esc always work.
Steps live in `src/lib/tour-steps.ts` and point at elements tagged `data-tour="…"`; keep those tags when changing
the UI (`harness/tour-ui.js` follows the whole tour by hand and by assist). The tour starts from an empty canvas and
offers to clear it first.

## First-time walkthrough

`/guide` (also the **Guide** button in the top bar, and a one-time "New here?" banner) walks through every tool in
plain language: what it does, where to find it, the steps, and what to be careful about. It has tick-boxes (kept in
the browser) and an EVM / Solana filter. The text lives in `src/lib/guide-content.ts`; when you add a tool tab, add
its entry there (the guide test checks that every tool tab name appears).

## Cloud builds for Anchor programs (optional)

Vercel can't run the Rust/Solana toolchain, so **Deploy → Build it for me** talks to a builder you host. Set
`ANCHOR_BUILDER_URL` (public https) and `ANCHOR_BUILDER_TOKEN`; without them the button is hidden. `builder/` has a
dependency-free reference server, a Dockerfile and a README that you must read first: compiling untrusted Rust runs
its code, so the builder belongs in a disposable, locked-down container. Flava only forwards `Anchor.toml`,
`Cargo.toml`, `Cargo.lock` and `programs/<name>/src/**.rs`, requires a Solana sign-in, counts builds against a
monthly quota (free 3 / Pro 100) and caps the returned program at 3 MB. Tested with a stand-in `anchor` command;
a real `anchor build` and the Dockerfile have not been run.

## Avalanche L1s

In the Deploy tab, **Add your L1** takes a name, RPC URL, chain ID, gas-token symbol and an optional explorer URL. Details are validated (https RPC, or http for localhost; no credentials in the URL; chain IDs of the built-in networks are refused), kept in this browser, and the L1 appears next to Fuji and Mainnet. **Test RPC** checks the endpoint answers with the chain ID you typed (some RPCs block browsers, in which case the wallet can still use it).

Selecting the L1 uses the same flow as the other networks: the wallet is asked to switch, or to add the chain if it doesn't know it, and the deploy runs from your wallet. L1s are treated as real funds by default (untick the box for a test L1), which requires the confirmation checkbox before deploying. If the L1 has no explorer URL the result shows the transaction hash and address as plain text. The generated deploy script includes the Hardhat network entry to add for your L1.

## API routes

Also: `POST /api/verify-contract` (metered, explorer submit) and `POST /api/verify-contract/status` (poll).

- `POST /api/assistant` — `{ messages, graph }` → `{ reply, ops }`. The
  only route that can add/change canvas nodes, and only because the user
  asked in chat.
- `POST /api/audit` — `{ code }` → `{ score, summary, findings, gasFindings }`
- `POST /api/compile` — `{ code, contractName }` → `{ abi, bytecode, warnings }`, real `solc` compilation
- `GET|POST /api/deployments`, `PATCH|DELETE /api/deployments/:id` — dashboard records
- `/api/teams` (+ `/join`, `/:id`, `/:id/invites`, `/:id/members/:member`, `/:id/items`, `/:id/items/:itemId`) — teams
- `POST /api/storage-layout` — storage layout of two versions (metered as a compile)
- `GET|POST /api/solana/build`, `GET /api/solana/build/:id` — cloud build start / poll
- `POST /api/deploy-preview` — `{ code, contractName, network, constructorArgs? }` → `{ deployScript, abiPreview, notes }` (Hardhat script text, no compilation)

## What's stubbed / not wired up yet

- **No wallet-agnostic connect UI.** Wallet connection uses the raw
  injected-provider API (`window.ethereum`) directly — works with
  MetaMask, Core, and most browser wallets, but there's no WalletConnect
  / mobile-wallet support and no multi-wallet picker.
- **No mainnet deploy.** Real signed deployment is Fuji-only by design;
  mainnet is preview-script-only.
- **No persistence.** Flows and chat history live in memory and reset on
  reload; deployed-contract history isn't saved anywhere either.
- **Single contract per canvas.** The compiler takes the first `Contract`
  node it finds; multi-contract graphs (and cross-contract calls) aren't
  supported yet.
- **No struct-typed function params.** The compiler auto-adds `memory`
  for `string`/`bytes`/array parameter types, but doesn't know your
  custom struct names, so a struct-typed parameter needs `memory` added
  by hand in its type field (e.g. `Proposal memory`).
