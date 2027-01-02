# Flava: build timeline and tool status

Flava (flavatech.net) turns a visual flow into deployable code for **EVM chains** and **Solana/Anchor**.
This file is meant for the GitHub repo: milestones in the order they shipped, then what each tool is verified to do.

"Verified" means an automated test in a local harness (Hardhat node, mock Solana RPC, mock explorer/GitHub/Vercel).
**Nothing has been run against live services yet** (real Fuji deploy, Stripe, Vercel publish, explorer verify, webhooks).

## Timeline

| # | Milestone |
|---|-----------|
| 1 | Avalanche flow builder: nodes to Solidity, compile in the browser, deploy to Fuji, ABI viewer |
| 2 | Mainnet support, ABI download, Solidity importer (paste code, get a flow) |
| 3 | Saved flows, MongoDB accounts, wallet sign-in (EVM and Solana) |
| 4 | Platform for all EVM chains plus Solana; chain picker at start |
| 5 | Solana builder: Anchor program generation, Helius-backed RPC, devnet deploy, paste-code import |
| 6 | Usage metering, plans, quotas, admin page, Stripe billing, analytics (page views, deploys) |
| 7 | Light/dark theme |
| 8 | EVM tools: Lint, Interact, Tx decoder, security scanner, simulate-before-signing |
| 9 | Solana tools: Lint, Inspect (account, tx, PDA), token launcher, authority manager |
| 10 | EVM Tools tabs: Tests, Gas and size, Verify, Upgrade, Token launcher, dApp front end, GitHub export, Multi-chain, Safe handoff, Monitor |
| 11 | Monitoring and alerts (webhooks, scheduled checks), Publish on Vercel |
| 12 | NFT, vesting and airdrop launchers |
| 13 | Fuzz and invariant Foundry tests, Docs generator |
| 14 | Multisend, Storage-layout diff, 13 more templates (27 EVM, 7 Solana) |
| 15 | Per-deployment dashboard, Team workspaces |
| 16 | Cloud Anchor builds via a self-hosted builder (`builder/`) |
| 17 | One-click Watch on the dashboard, team activity log, Linea and Scroll, escrow and time-vault Solana templates, `/guide` first-time walkthrough |
| 18 | Interactive guided tour on the canvas: build and deploy a first contract (EVM) or program (Solana), with spotlight and "Do it for me" |
| 19 | Email sign-in (one-time link, no wallet until deploy), Pro codes (days of Pro), admin Settings (site controls, plan limits, chains/RPC), account search, make-admin and suspend, team admin |
| 20 | Feedback form (signed in or out) with an admin inbox |
| 21 | Ads for free accounts: house ads and Google AdSense from an admin Ads tab, inline and pop-up placements, never on deploy/signing screens, Pro sees none |
| 22 | Solana safety and assets: Squads handoff checks, verify-build, priority fees, NFT and collections, Token-2022 launcher, token multisend (encodings cross-checked against the Squads, Metaplex and SPL SDKs) |
| 23 | EVM extras: Sourcify verification, approvals check and revoke, Slither workflow in exports |
| 24 | Frontend builder at `/frontend`: Next.js app as typed TypeScript from nodes (pages, layouts, API routes, components, hooks, utilities, types), connections become imports, live syntax check, zip download and GitHub push |

## Tool status

Legend: **Tested** = automated test passes. **Mock only** = tested against a stand-in for the real service.

### EVM
| Tool | Status | Notes |
|---|---|---|
| Flow to Solidity, compile, Code tab | Tested | OpenZeppelin 5.6.1, solc 0.8.36 |
| Solidity importer | Tested | Round-trips all templates |
| Deploy (Fuji, mainnet, custom RPC) | Tested on Hardhat | Real Fuji not run |
| ABI viewer / download | Tested | |
| Lint and security scanner | Tested | |
| Interact, Tx decoder, simulate before signing | Tested | |
| Tests generator (+ fuzz/invariant) | Tested | Generated tests run in real Foundry |
| Docs generator | Tested | |
| Gas and size | Tested | |
| Verify on explorer | Mock only | Mock Etherscan-style API |
| Upgrade (proxy) | Tested | |
| Storage layout diff | Tested | 21 unit cases plus UI |
| Token, NFT, vesting, airdrop launchers | Tested | 10 behaviour suites on Hardhat |
| Multisend | Tested | Batches, refusal handling, ERC-20 approval |
| Multi-chain, Safe handoff | Tested | |
| dApp front end generator | Tested | |
| GitHub export | Mock only | Mock GitHub API |
| Publish on Vercel | Mock only | Mock Vercel API |
| Monitor and alerts | Tested | Webhook is a local receiver; scheduled route needs `CRON_SECRET` |
| 27 templates | Tested | |
| Linea, Scroll (and the 7 existing chain families) | Config only | Picker and chain list tested; no live deploy on any chain |

### Solana
| Tool | Status | Notes |
|---|---|---|
| Flow to Anchor program, project zip | Tested | 9 templates pass `cargo check` |
| Paste-code import | Tested | |
| Lint, Inspect (account/tx/PDA), size | Tested | |
| Deploy, upgrade authority, make immutable, close | Tested | Mock devnet that enforces loader rules; real devnet not run |
| Token launcher | Tested | |
| Ship (GitHub / Vercel) | Mock only | |
| Cloud build ("Build it for me") | Mock only | Stand-in `anchor` command; real `anchor build` and Dockerfile not run |

### Platform
| Area | Status |
|---|---|
| Accounts, wallet sign-in (EVM, Solana) | Tested (in-memory DB) |
| Plans, quotas, admin | Tested |
| Stripe checkout, portal, webhooks | Mock only |
| Analytics | Tested |
| Deployment dashboard (incl. Watch) | Tested |
| Team workspaces (incl. activity log) | Tested |
| First-time guide (/guide) | Tested |
| Guided tour on the canvas (EVM and Solana) | Tested | By hand and by assist; stops at the wallet and the deploy button (it never sends a transaction) |
| Light/dark theme | Tested |
| Frontend builder (/frontend): generated apps pass `tsc --strict` and `next build`; canvas, zip and push (stand-in GitHub) tested | Tested | Push not run against github.com; type errors need `npm run typecheck` in the generated app (in-app check is syntax only) |

## Before announcing

0a. Apply for AdSense, publish Google's consent message, add the publisher ID and ad units in Admin > Ads, and check a real ad loads (tested only with a stand-in Google script).
0. Set `RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL` on Vercel and send one real sign-in email (the send path was only tested against a stand-in for Resend).
1. Deploy the current build and set `CRON_SECRET` in Vercel.
2. One real Fuji deploy, explorer verify, webhook alert and Vercel publish.
3. One real `anchor build` through `builder/` (in a locked-down container).
4. Rotate the MongoDB password that was pasted into chat earlier.
