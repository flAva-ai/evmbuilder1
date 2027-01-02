import type { ReactNode } from "react";

const KEYWORDS = new Set(
  ("import export from default const let var function return if else for while switch case break continue new class extends " +
   "interface type enum async await try catch finally throw typeof instanceof in of as satisfies readonly void null undefined true false").split(" ")
);

const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d[\d_.]*n?\b)|([A-Za-z_$][\w$]*)/g;

/** Small TypeScript/TSX highlighter; returns React nodes, never raw HTML. */
export function highlightTs(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of code.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) out.push(code.slice(last, i));
    const [tok, comment, str, num, word] = m;
    const cls = comment ? "ts-comment" : str ? "ts-string" : num ? "ts-number"
      : word && KEYWORDS.has(word) ? "ts-keyword"
      : word && /^[A-Z]/.test(word) ? "ts-type" : "";
    out.push(cls ? <span key={k++} className={cls}>{tok}</span> : tok);
    last = i + tok.length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}
