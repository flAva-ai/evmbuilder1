import type { FlowNodeData, FlowNodeType } from "@/types/flow";
import type {
  SolAccountNodeData,
  SolCustomNodeData,
  SolErrorNodeData,
  SolEventNodeData,
  SolInstrAccountRow,
  SolInstructionNodeData,
  SolPdaNodeData,
  SolProgramNodeData,
  SolTypeNodeData,
} from "@/types/solana";
import { DEFAULT_PROGRAM_ID } from "./anchor-compiler";

let n = 0;
export function solRowId(): string {
  n += 1;
  return `sr-${Date.now().toString(36)}-${n}`;
}

export function newAccountRow(over: Partial<SolInstrAccountRow> = {}): SolInstrAccountRow {
  return {
    id: solRowId(),
    name: "authority",
    kind: "signer",
    accountType: "",
    mut: false,
    init: false,
    payer: "",
    space: "",
    constraint: "",
    hasOne: "",
    close: "",
    skipPda: false,
    check: "",
    ...over,
  };
}

export const SOL_NODE_TYPES: FlowNodeType[] = [
  "sol-program", "sol-instruction", "sol-account", "sol-type", "sol-pda", "sol-event", "sol-error", "sol-custom",
];

export function isSolType(t: string | undefined): boolean {
  return typeof t === "string" && t.startsWith("sol-");
}

export function defaultSolData(type: FlowNodeType): FlowNodeData | null {
  switch (type) {
    case "sol-program":
      return { label: "Program", name: "my_program", programId: DEFAULT_PROGRAM_ID } satisfies SolProgramNodeData;
    case "sol-instruction":
      return {
        label: "Instruction",
        name: "initialize",
        args: [],
        accounts: [newAccountRow({ name: "signer", mut: true }), newAccountRow({ name: "system_program", kind: "system_program" })],
        body: 'msg!("Greetings from: {:?}", ctx.program_id);',
      } satisfies SolInstructionNodeData;
    case "sol-account":
      return { label: "Account", name: "MyAccount", fields: [{ id: solRowId(), name: "authority", type: "Pubkey" }] } satisfies SolAccountNodeData;
    case "sol-type":
      return { label: "Type", name: "MyType", fields: [{ id: solRowId(), name: "value", type: "u64" }] } satisfies SolTypeNodeData;
    case "sol-pda":
      return { label: "PDA", seeds: [{ id: solRowId(), kind: "const", value: "seed" }] } satisfies SolPdaNodeData;
    case "sol-event":
      return { label: "Event", name: "MyEvent", fields: [{ id: solRowId(), name: "value", type: "u64" }] } satisfies SolEventNodeData;
    case "sol-error":
      return {
        label: "Errors",
        name: "ErrorCode",
        variants: [{ id: solRowId(), name: "Unauthorized", msg: "You are not allowed to do this" }],
      } satisfies SolErrorNodeData;
    case "sol-custom":
      return { label: "Custom Rust", code: "// Any Rust the other nodes can't express", scope: "file" } satisfies SolCustomNodeData;
    default:
      return null;
  }
}
