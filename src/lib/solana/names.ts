/** Identifier helpers for Rust / Anchor. */

const RUST_KEYWORDS = new Set([
  "as", "break", "const", "continue", "crate", "else", "enum", "extern", "false", "fn", "for", "if", "impl",
  "in", "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return", "self", "Self", "static",
  "struct", "super", "trait", "true", "type", "unsafe", "use", "where", "while", "async", "await", "dyn",
  "abstract", "become", "box", "do", "final", "macro", "override", "priv", "typeof", "unsized", "virtual",
  "yield", "try",
]);

export function isRustKeyword(s: string): boolean {
  return RUST_KEYWORDS.has(s);
}

export function isIdent(s: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && s !== "_";
}

export function isSnakeCase(s: string): boolean {
  return /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(s);
}

export function isPascalCase(s: string): boolean {
  return /^[A-Z][A-Za-z0-9]*$/.test(s);
}

/** `InitializeCounter` / `initializeCounter` / `initialize-counter` → `initialize_counter` (matches Anchor's own conversion for plain names). */
export function toSnake(s: string): string {
  return s
    .replace(/[-\s]+/g, "_")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/_+/g, "_")
    .toLowerCase();
}

/** `initialize_counter` → `InitializeCounter`. */
export function toPascal(s: string): string {
  return s
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("");
}

/** `initialize_counter` → `initializeCounter`. */
export function toCamel(s: string): string {
  const p = toPascal(s);
  return p.charAt(0).toLowerCase() + p.slice(1);
}

/** Rust string-literal body (no surrounding quotes). */
export function rustEscape(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}
