import type { FlowEdge, FlowNode, FlowNodeType } from "@/types/flow";
import type { SolFieldRow, SolInstrAccountRow, SolSeedRow } from "@/types/solana";
import { EXTRA_SOLANA_TEMPLATES } from "./templates-extra";
import { newAccountRow, solRowId } from "./defaults";

export interface SolanaTemplate {
  key: string;
  title: string;
  description: string;
  build: () => { nodes: FlowNode[]; edges: FlowEdge[] };
}

class B {
  nodes: FlowNode[] = [];
  edges: FlowEdge[] = [];
  private c = 0;
  add(type: FlowNodeType, data: Record<string, unknown>, parent?: string): string {
    this.c += 1;
    const id = `${type}-t${this.c}`;
    this.nodes.push({ id, type, position: { x: 0, y: 0 }, data: { label: "", ...data } } as unknown as FlowNode);
    if (parent) this.link(parent, id);
    return id;
  }
  link(source: string, target: string) {
    this.edges.push({ id: `e-${source}-${target}`, source, target, style: { strokeWidth: 2 } });
  }
}

const f = (name: string, type: string, maxLen?: string): SolFieldRow => ({ id: solRowId(), name, type, ...(maxLen ? { maxLen } : {}) });
const seed = (kind: SolSeedRow["kind"], value: string): SolSeedRow => ({ id: solRowId(), kind, value });
const acc = (over: Partial<SolInstrAccountRow>) => newAccountRow(over);
const sys = () => acc({ name: "system_program", kind: "system_program" });

function counter() {
  const b = new B();
  const p = b.add("sol-program", { label: "Program", name: "counter", programId: "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS", docs: "A per-user counter stored in a PDA." });
  const a = b.add("sol-account", { label: "Account", name: "Counter", fields: [f("authority", "Pubkey"), f("count", "u64"), f("bump", "u8")] }, p);
  const pda = b.add("sol-pda", { label: "PDA", seeds: [seed("const", "counter"), seed("account", "authority")] });
  b.link(a, pda);
  b.add("sol-instruction", {
    label: "Instruction", name: "initialize", args: [],
    accounts: [acc({ name: "authority", mut: true }), acc({ name: "counter", kind: "account", accountType: "Counter", init: true }), sys()],
    body: "let counter = &mut ctx.accounts.counter;\ncounter.authority = ctx.accounts.authority.key();\ncounter.count = 0;\ncounter.bump = ctx.bumps.counter;",
  }, p);
  const ev = b.add("sol-event", { label: "Event", name: "Incremented", fields: [f("authority", "Pubkey"), f("count", "u64")] }, p);
  void ev;
  b.add("sol-instruction", {
    label: "Instruction", name: "increment", args: [],
    accounts: [acc({ name: "authority", mut: false }), acc({ name: "counter", kind: "account", accountType: "Counter", mut: true, hasOne: "authority" })],
    body: "let counter = &mut ctx.accounts.counter;\ncounter.count = counter.count.checked_add(1).ok_or(CounterError::Overflow)?;\nemit!(Incremented { authority: counter.authority, count: counter.count });",
  }, p);
  b.add("sol-error", { label: "Errors", name: "CounterError", variants: [{ id: solRowId(), name: "Overflow", msg: "The counter overflowed" }] }, p);
  return b;
}

function vault() {
  const b = new B();
  const p = b.add("sol-program", { label: "Program", name: "sol_vault", programId: "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS", docs: "Each wallet gets its own SOL vault (a PDA) it can deposit into and withdraw from." });
  const a = b.add("sol-account", { label: "Account", name: "Vault", fields: [f("owner", "Pubkey"), f("bump", "u8")] }, p);
  const pda = b.add("sol-pda", { label: "PDA", seeds: [seed("const", "vault"), seed("account", "owner")] });
  b.link(a, pda);
  b.add("sol-instruction", {
    label: "Instruction", name: "create_vault", args: [],
    accounts: [acc({ name: "owner", mut: true }), acc({ name: "vault", kind: "account", accountType: "Vault", init: true }), sys()],
    body: "let vault = &mut ctx.accounts.vault;\nvault.owner = ctx.accounts.owner.key();\nvault.bump = ctx.bumps.vault;",
  }, p);
  b.add("sol-instruction", {
    label: "Instruction", name: "deposit", args: [f("amount", "u64")],
    accounts: [acc({ name: "owner", mut: true }), acc({ name: "vault", kind: "account", accountType: "Vault", mut: true, hasOne: "owner" }), sys()],
    body: "require!(amount > 0, VaultError::ZeroAmount);\nlet cpi = anchor_lang::system_program::Transfer {\n    from: ctx.accounts.owner.to_account_info(),\n    to: ctx.accounts.vault.to_account_info(),\n};\nanchor_lang::system_program::transfer(\n    CpiContext::new(ctx.accounts.system_program.to_account_info(), cpi),\n    amount,\n)?;\nemit!(Deposited { owner: ctx.accounts.owner.key(), amount });",
  }, p);
  b.add("sol-instruction", {
    label: "Instruction", name: "withdraw", args: [f("amount", "u64")],
    accounts: [acc({ name: "owner", mut: true }), acc({ name: "vault", kind: "account", accountType: "Vault", mut: true, hasOne: "owner" })],
    body: "require!(amount > 0, VaultError::ZeroAmount);\nlet vault_info = ctx.accounts.vault.to_account_info();\nlet rent_min = Rent::get()?.minimum_balance(vault_info.data_len());\nlet available = vault_info.lamports().saturating_sub(rent_min);\nrequire!(amount <= available, VaultError::InsufficientFunds);\n**vault_info.try_borrow_mut_lamports()? -= amount;\n**ctx.accounts.owner.to_account_info().try_borrow_mut_lamports()? += amount;\nemit!(Withdrawn { owner: ctx.accounts.owner.key(), amount });",
  }, p);
  b.add("sol-event", { label: "Event", name: "Deposited", fields: [f("owner", "Pubkey"), f("amount", "u64")] }, p);
  b.add("sol-event", { label: "Event", name: "Withdrawn", fields: [f("owner", "Pubkey"), f("amount", "u64")] }, p);
  b.add("sol-error", {
    label: "Errors", name: "VaultError",
    variants: [
      { id: solRowId(), name: "ZeroAmount", msg: "Amount must be greater than zero" },
      { id: solRowId(), name: "InsufficientFunds", msg: "The vault doesn't hold that much" },
    ],
  }, p);
  return b;
}

function notes() {
  const b = new B();
  const p = b.add("sol-program", { label: "Program", name: "notes", programId: "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS", docs: "Short notes stored on-chain, one PDA per author and id." });
  const a = b.add("sol-account", { label: "Account", name: "Note", fields: [f("author", "Pubkey"), f("id", "u64"), f("title", "String", "50"), f("body", "String", "280"), f("updated_at", "i64")] }, p);
  const pda = b.add("sol-pda", { label: "PDA", seeds: [seed("const", "note"), seed("account", "author"), seed("arg", "id")] });
  b.link(a, pda);
  b.add("sol-instruction", {
    label: "Instruction", name: "create_note", args: [f("id", "u64"), f("title", "String"), f("body", "String")],
    accounts: [acc({ name: "author", mut: true }), acc({ name: "note", kind: "account", accountType: "Note", init: true }), sys()],
    body: "require!(title.len() <= 50 && body.len() <= 280, NotesError::TooLong);\nlet note = &mut ctx.accounts.note;\nnote.author = ctx.accounts.author.key();\nnote.id = id;\nnote.title = title;\nnote.body = body;\nnote.updated_at = Clock::get()?.unix_timestamp;",
  }, p);
  b.add("sol-instruction", {
    label: "Instruction", name: "update_note", args: [f("id", "u64"), f("body", "String")],
    accounts: [acc({ name: "author", mut: true }), acc({ name: "note", kind: "account", accountType: "Note", mut: true, hasOne: "author" })],
    body: "require!(body.len() <= 280, NotesError::TooLong);\nlet note = &mut ctx.accounts.note;\nnote.body = body;\nnote.updated_at = Clock::get()?.unix_timestamp;",
  }, p);
  b.add("sol-instruction", {
    label: "Instruction", name: "delete_note", args: [f("id", "u64")],
    accounts: [acc({ name: "author", mut: true }), acc({ name: "note", kind: "account", accountType: "Note", hasOne: "author", close: "author" })],
    body: "",
  }, p);
  b.add("sol-error", { label: "Errors", name: "NotesError", variants: [{ id: solRowId(), name: "TooLong", msg: "Title or body is too long" }] }, p);
  return b;
}

function poll() {
  const b = new B();
  const p = b.add("sol-program", { label: "Program", name: "poll", programId: "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS", docs: "Create a poll with up to 4 options; each wallet votes once." });
  const poll = b.add("sol-account", { label: "Account", name: "Poll", fields: [f("creator", "Pubkey"), f("id", "u64"), f("question", "String", "100"), f("votes", "[u64; 4]"), f("open", "bool")] }, p);
  const ppda = b.add("sol-pda", { label: "PDA", seeds: [seed("const", "poll"), seed("account", "creator"), seed("arg", "id")] });
  b.link(poll, ppda);
  const ballot = b.add("sol-account", { label: "Account", name: "Ballot", fields: [f("voter", "Pubkey"), f("choice", "u8")] }, p);
  const bpda = b.add("sol-pda", { label: "PDA", seeds: [seed("const", "ballot"), seed("account", "poll"), seed("account", "voter")] });
  b.link(ballot, bpda);
  b.add("sol-instruction", {
    label: "Instruction", name: "create_poll", args: [f("id", "u64"), f("question", "String")],
    accounts: [acc({ name: "creator", mut: true }), acc({ name: "poll", kind: "account", accountType: "Poll", init: true }), sys()],
    body: "let poll = &mut ctx.accounts.poll;\npoll.creator = ctx.accounts.creator.key();\npoll.id = id;\npoll.question = question;\npoll.votes = [0; 4];\npoll.open = true;",
  }, p);
  b.add("sol-instruction", {
    label: "Instruction", name: "vote", args: [f("choice", "u8")],
    accounts: [acc({ name: "voter", mut: true }), acc({ name: "poll", kind: "account", accountType: "Poll", mut: true, skipPda: true, constraint: "poll.open @ PollError::Closed" }), acc({ name: "ballot", kind: "account", accountType: "Ballot", init: true }), sys()],
    body: "require!((choice as usize) < 4, PollError::BadChoice);\nlet poll = &mut ctx.accounts.poll;\npoll.votes[choice as usize] += 1;\nlet ballot = &mut ctx.accounts.ballot;\nballot.voter = ctx.accounts.voter.key();\nballot.choice = choice;",
  }, p);
  b.add("sol-instruction", {
    label: "Instruction", name: "close_poll", args: [],
    accounts: [acc({ name: "creator", mut: false }), acc({ name: "poll", kind: "account", accountType: "Poll", mut: true, skipPda: true, hasOne: "creator" })],
    body: "ctx.accounts.poll.open = false;",
  }, p);
  b.add("sol-error", {
    label: "Errors", name: "PollError",
    variants: [{ id: solRowId(), name: "Closed", msg: "This poll is closed" }, { id: solRowId(), name: "BadChoice", msg: "Choice must be 0 to 3" }],
  }, p);
  return b;
}

export const BUILTIN_SOLANA_TEMPLATES: SolanaTemplate[] = [
  { key: "sol-counter", title: "Counter", description: "A per-wallet counter in a PDA, with an event and a custom error", build: counter },
  { key: "sol-vault", title: "SOL Vault", description: "Per-wallet PDA vault: create, deposit and withdraw SOL", build: vault },
  { key: "sol-notes", title: "On-chain Notes", description: "Strings with max_len, PDAs seeded by an argument, close to refund rent", build: notes },
  { key: "sol-poll", title: "Poll", description: "Polls and one-vote-per-wallet ballots with account-seeded PDAs", build: poll },
];

/** The hand-built templates first, then the ones generated from Anchor sources (scripts/sol-template-sources.ts). */
export const SOLANA_TEMPLATES: SolanaTemplate[] = [...BUILTIN_SOLANA_TEMPLATES, ...EXTRA_SOLANA_TEMPLATES];
