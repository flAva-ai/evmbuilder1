import fs from "node:fs";
import path from "node:path";
// solc's published types don't cover the callback-based compile() overload well,
// so we treat the module loosely and validate its output shape ourselves below.
import solc from "solc";

/**
 * Server-only helpers around solc-js. Shared by the compile and import-verify
 * API routes and by the test harness, so they all resolve imports the same way.
 */

export { SOLC_VERSION } from "./solc-version";

const OZ_PACKAGE_ROOT = path.join(process.cwd(), "node_modules", "@openzeppelin");

/**
 * Resolves `@openzeppelin/...` imports from node_modules and nothing else.
 * Imports come from user-supplied source, so the resolved path is checked to
 * stay inside the OpenZeppelin package — otherwise `import "@openzeppelin/../../.env"`
 * would let compiler error messages echo arbitrary server files.
 */
export function findImports(importPath: string): { contents: string } | { error: string } {
  const notFound = { error: `File not found: ${importPath}` };
  try {
    const prefix = "@openzeppelin/";
    if (!importPath.startsWith(prefix)) return notFound;
    const resolved = path.resolve(OZ_PACKAGE_ROOT, importPath.slice(prefix.length));
    if (!resolved.startsWith(OZ_PACKAGE_ROOT + path.sep) || !resolved.endsWith(".sol")) {
      return notFound;
    }
    return { contents: fs.readFileSync(resolved, "utf8") };
  } catch {
    return notFound;
  }
}

export interface SolcMessage {
  severity: "error" | "warning" | "info";
  formattedMessage: string;
}

export interface SolcContract {
  abi: unknown[];
  evm?: {
    bytecode?: { object: string };
    deployedBytecode?: { object: string };
    gasEstimates?: { creation?: { codeDepositCost?: string; executionCost?: string; totalCost?: string }; external?: Record<string, string>; internal?: Record<string, string> };
    methodIdentifiers?: Record<string, string>;
  };
  storageLayout?: {
    storage: { label: string; offset: number; slot: string; type: string }[];
    types: Record<string, { label: string; encoding?: string; numberOfBytes?: string; base?: string; key?: string; value?: string; members?: { label: string; offset: number; slot: string; type: string }[] }> | null;
  };
}

export interface SolcRun {
  errors: SolcMessage[];
  warnings: SolcMessage[];
  /** Contracts defined in the submitted file (imports excluded). */
  contracts: Record<string, SolcContract>;
}

export const SOURCE_NAME = "Contract.sol";

export function runSolc(
  code: string,
  selection: string[] = ["abi", "evm.bytecode.object"]
): SolcRun {
  const input = {
    language: "Solidity",
    sources: { [SOURCE_NAME]: { content: code } },
    settings: {
      outputSelection: { "*": { "*": selection } },
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
  const messages: SolcMessage[] = output.errors ?? [];
  return {
    errors: messages.filter((m) => m.severity === "error"),
    warnings: messages.filter((m) => m.severity === "warning"),
    contracts: output.contracts?.[SOURCE_NAME] ?? {},
  };
}

/* ------------------------------------------------------------------ */
/* Round-trip verification: does the generated code mean the same      */
/* thing as the source that was imported?                              */
/* ------------------------------------------------------------------ */

export interface ContractComparison {
  contract: string;
  abi: "identical" | "different" | "missing";
  storage: "identical" | "different";
}

export interface VerifyResult {
  originalErrors: string[];
  generatedErrors: string[];
  comparison: ContractComparison[];
  /** "identical" = both compile and every contract's ABI + storage layout match. */
  verdict: "identical" | "different" | "error";
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeys(v)])
    );
  }
  return value;
}

export function canonicalAbi(abi: unknown[]): string {
  return JSON.stringify(
    abi
      .map((item) => JSON.stringify(sortKeys(item)))
      .sort()
  );
}

export function canonicalStorage(contract: SolcContract): string {
  const layout = contract.storageLayout;
  if (!layout) return "[]";
  return JSON.stringify(
    layout.storage.map((s) => ({
      label: s.label,
      slot: s.slot,
      offset: s.offset,
      type: layout.types?.[s.type]?.label ?? s.type,
    }))
  );
}

export function verifyRoundTrip(original: string, generated: string): VerifyResult {
  const selection = ["abi", "storageLayout"];
  const a = runSolc(original, selection);
  const b = runSolc(generated, selection);

  const originalErrors = a.errors.map((e) => e.formattedMessage);
  const generatedErrors = b.errors.map((e) => e.formattedMessage);
  if (originalErrors.length || generatedErrors.length) {
    return { originalErrors, generatedErrors, comparison: [], verdict: "error" };
  }

  const comparison: ContractComparison[] = Object.keys(a.contracts)
    .sort()
    .map((name) => {
      const left = a.contracts[name];
      const right = b.contracts[name];
      if (!right) return { contract: name, abi: "missing", storage: "different" } as const;
      return {
        contract: name,
        abi: canonicalAbi(left.abi) === canonicalAbi(right.abi) ? "identical" : "different",
        storage:
          canonicalStorage(left) === canonicalStorage(right) ? "identical" : "different",
      } as const;
    });

  // Contracts that only exist in the generated code also count as a difference.
  const extra = Object.keys(b.contracts).filter((name) => !a.contracts[name]);
  const allGood =
    comparison.every((c) => c.abi === "identical" && c.storage === "identical") &&
    extra.length === 0;

  return {
    originalErrors,
    generatedErrors,
    comparison: [
      ...comparison,
      ...extra.map((name) => ({ contract: name, abi: "missing", storage: "different" }) as const),
    ],
    verdict: allGood ? "identical" : "different",
  };
}

/* ------------------------------------------------------------------ */
/* Explorer verification: the exact standard-json input we compile    */
/* ------------------------------------------------------------------ */

export interface VerificationInput {
  /** Standard JSON input (all sources, including the OpenZeppelin files the contract imports). */
  standardJson: string;
  /** "Contract.sol:Name" */
  contractName: string;
  /** e.g. "v0.8.36+commit.8a079791" */
  compilerVersion: string;
}

/** Collects every file the compiler read so an explorer can recompile to identical bytecode. */
export function buildVerificationInput(code: string, contractName: string): VerificationInput | { error: string } {
  const used: Record<string, { content: string }> = {};
  const collecting = (p: string) => {
    const r = findImports(p);
    if ("contents" in r) used[p] = { content: r.contents };
    return r;
  };
  const settings = { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode", "evm.deployedBytecode", "metadata"] } } };
  const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { [SOURCE_NAME]: { content: code } }, settings }), { import: collecting }));
  const errors = (out.errors ?? []).filter((m: SolcMessage) => m.severity === "error");
  if (errors.length) return { error: errors.map((e: SolcMessage) => e.formattedMessage).join("\n") };
  if (!out.contracts?.[SOURCE_NAME]?.[contractName]) return { error: `Contract "${contractName}" not found in the compiled output.` };
  const sources = { [SOURCE_NAME]: { content: code }, ...used };
  const commit = /commit\.([0-9a-f]+)/.exec(solc.version())?.[1] ?? "";
  return {
    standardJson: JSON.stringify({ language: "Solidity", sources, settings }),
    contractName: `${SOURCE_NAME}:${contractName}`,
    compilerVersion: `v${solc.version().split("+")[0]}+commit.${commit}`,
  };
}
