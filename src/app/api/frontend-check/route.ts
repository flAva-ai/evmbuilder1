import type { NextRequest } from "next/server";
import ts from "typescript";
import { allow } from "@/server/rate-limit";
import { clientIp } from "@/server/http";

export const runtime = "nodejs";

interface Issue { line: number; column: number; message: string }

const MAX_FILES = 200;
const MAX_BYTES = 600_000;

/**
 * Syntax check for the generated files: the real TypeScript parser, so a typo in a JSX box
 * shows up on its node right away. It does not type-check (that needs the project's packages).
 */
export async function POST(req: NextRequest) {
  if (!allow(`fcheck:${clientIp(req)}`, 240, 60_000)) return Response.json({ error: "Too many requests. Wait a minute." }, { status: 429 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const files = (body as { files?: unknown })?.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) {
    return Response.json({ error: "files must be an object of path → source" }, { status: 400 });
  }
  const entries = Object.entries(files as Record<string, unknown>);
  if (entries.length > MAX_FILES) return Response.json({ error: "Too many files" }, { status: 413 });
  let bytes = 0;
  for (const [, v] of entries) bytes += typeof v === "string" ? v.length : 0;
  if (bytes > MAX_BYTES) return Response.json({ error: "Too much code" }, { status: 413 });

  const results: Record<string, Issue[]> = {};
  for (const [path, code] of entries) {
    if (typeof code !== "string" || !/\.tsx?$/.test(path)) continue;
    const out = ts.transpileModule(code, {
      fileName: path,
      reportDiagnostics: true,
      compilerOptions: {
        jsx: ts.JsxEmit.Preserve,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        isolatedModules: true,
      },
    });
    const issues: Issue[] = [];
    for (const dgn of out.diagnostics ?? []) {
      const pos = dgn.file && dgn.start !== undefined ? dgn.file.getLineAndCharacterOfPosition(dgn.start) : { line: 0, character: 0 };
      issues.push({ line: pos.line + 1, column: pos.character + 1, message: ts.flattenDiagnosticMessageText(dgn.messageText, "\n") });
    }
    if (issues.length) results[path] = issues.slice(0, 5);
  }
  return Response.json({ results });
}
