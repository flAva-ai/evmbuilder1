/** Node data for the Solana (Anchor) builder. Node types are prefixed `sol-`. */

export interface SolFieldRow {
  id: string;
  name: string;
  /** Rust type as written in the program, e.g. `u64`, `Pubkey`, `Vec<u8>`, `Option<Pubkey>`, `[u8; 32]`, or a Type/Account node name. */
  type: string;
  /** `#[max_len(..)]` for String / Vec fields (comma-separated for nested, e.g. "4, 20"). */
  maxLen?: string;
}

export interface SolProgramNodeData {
  label: string;
  /** Rust module name (snake_case). Also the crate name in the exported project. */
  name: string;
  /** Base58 program id used in `declare_id!`. */
  programId: string;
  docs?: string;
}

export interface SolAccountNodeData {
  label: string;
  /** PascalCase struct name. */
  name: string;
  fields: SolFieldRow[];
  docs?: string;
}

/** Plain data type (args and fields can refer to it by name). */
export interface SolTypeNodeData {
  label: string;
  name: string;
  fields: SolFieldRow[];
  docs?: string;
}

export type SolAccountKind = "signer" | "account" | "unchecked" | "system_program" | "token_program";

export interface SolInstrAccountRow {
  id: string;
  name: string;
  kind: SolAccountKind;
  /** For kind "account": the Account node (or any type) this is. */
  accountType: string;
  mut: boolean;
  init: boolean;
  /** Name of another account in this instruction that pays rent. Blank = the first signer. */
  payer: string;
  /** Blank = `8 + Type::INIT_SPACE`. */
  space: string;
  /** Extra `constraint = ...` expression. */
  constraint: string;
  /** `has_one = a, b` — field names on the account. */
  hasOne: string;
  /** Name of an account that receives the lamports when this one is closed. */
  close: string;
  /** Don't apply the Account node's PDA seeds here (the instruction doesn't have what they need). */
  skipPda: boolean;
  /** Rationale printed as `/// CHECK:` for unchecked accounts. */
  check: string;
}

export interface SolInstructionNodeData {
  label: string;
  /** snake_case. */
  name: string;
  args: SolFieldRow[];
  accounts: SolInstrAccountRow[];
  /** Rust statements inside the handler. `ctx` is in scope. */
  body: string;
  docs?: string;
}

export type SolSeedKind = "const" | "account" | "arg";

export interface SolSeedRow {
  id: string;
  kind: SolSeedKind;
  /** const: the literal text (b"…"); account: an instruction account name; arg: an instruction argument name. */
  value: string;
}

/** Connect an Account node into this to say its address is a PDA derived from these seeds. */
export interface SolPdaNodeData {
  label: string;
  seeds: SolSeedRow[];
  docs?: string;
}

export interface SolEventNodeData {
  label: string;
  name: string;
  fields: SolFieldRow[];
  docs?: string;
}

export interface SolErrorRow {
  id: string;
  name: string;
  msg: string;
}

export interface SolErrorNodeData {
  label: string;
  name: string;
  variants: SolErrorRow[];
  docs?: string;
}

export interface SolCustomNodeData {
  label: string;
  /** Raw Rust. "module" goes inside `pub mod` (after the instructions), "file" after the program module. */
  code: string;
  scope: "module" | "file";
}
