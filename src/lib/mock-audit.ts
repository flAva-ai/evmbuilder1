import type { AuditResponse } from "@/types/flow";

function randDelay(min: number, max: number) {
  return min + Math.random() * (max - min);
}

export function getMockAuditResult(): { result: AuditResponse; delayMs: number } {
  const result: AuditResponse = {
    score: 94,
    summary:
      "Solid, well-structured contract. No critical or high-severity issues found — a couple of minor style and gas suggestions below.",
    findings: [
      {
        id: "f1",
        severity: "low",
        title: "Missing NatSpec on public functions",
        description:
          "Public and external functions don't have NatSpec comments, which makes generated documentation and IDE tooltips less useful.",
        recommendation: "Add /// @notice and /// @param comments above each public/external function.",
      },
      {
        id: "f2",
        severity: "info",
        title: "Consider explicit function ordering",
        description:
          "Solidity style guide recommends grouping functions by visibility (external, public, internal, private) for readability.",
        recommendation: "Reorder functions to follow the standard visibility grouping convention.",
      },
    ],
    gasFindings: [
      {
        id: "g1",
        title: "Use calldata instead of memory for external function parameters",
        description:
          "Parameters that are only read (not modified) in external functions can use calldata to avoid an unnecessary copy.",
        estimatedSavings: "~2,000 gas per call",
      },
    ],
  };

  return { result, delayMs: randDelay(1200, 2000) };
}
