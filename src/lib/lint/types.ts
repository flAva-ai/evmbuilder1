export type Severity = "high" | "medium" | "low" | "info";
export const SEVERITIES: Severity[] = ["high", "medium", "low", "info"];

export interface LintFinding {
  /** Stable per rule + place, so a list can be keyed and de-duplicated. */
  id: string;
  rule: string;
  severity: Severity;
  title: string;
  description: string;
  recommendation: string;
  /** 1-based line in the code that was linted. */
  line?: number;
  snippet?: string;
  /** The function, struct or contract the finding belongs to. */
  scope?: string;
}

export interface RuleInfo {
  id: string;
  title: string;
}

export interface LintReport {
  language: "solidity" | "anchor";
  findings: LintFinding[];
  counts: Record<Severity, number>;
  /** How many rules were checked, so "no findings" can say what that means. */
  rulesChecked: number;
  /** Set when the code couldn't be read; the findings are then empty. */
  parseError?: string;
}

export function buildReport(language: LintReport["language"], findings: LintFinding[], rules: RuleInfo[], parseError?: string): LintReport {
  const seen = new Set<string>();
  const unique = findings.filter((f) => (seen.has(f.id) ? false : (seen.add(f.id), true)));
  unique.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.line ?? 0) - (b.line ?? 0));
  const counts: Record<Severity, number> = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of unique) counts[f.severity]++;
  return { language, findings: unique, counts, rulesChecked: rules.length, ...(parseError ? { parseError } : {}) };
}

export const lineSnippet = (source: string, line: number | undefined): string | undefined => {
  if (!line) return undefined;
  const text = source.split("\n")[line - 1];
  return text === undefined ? undefined : text.trim().slice(0, 160);
};
