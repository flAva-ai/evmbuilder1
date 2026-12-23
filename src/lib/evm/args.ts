/** Turns text typed into a form field into the value viem expects for an ABI type. */
export function parseArgValue(type: string, raw: string): unknown {
  const t = type.trim();
  if (t.startsWith("uint") || t.startsWith("int")) return BigInt(raw.trim() || "0");
  if (t === "bool") return raw.trim() === "true" || raw.trim() === "1";
  if (t.endsWith("]") || t === "tuple") return JSON.parse(raw);
  return raw.trim();
}
