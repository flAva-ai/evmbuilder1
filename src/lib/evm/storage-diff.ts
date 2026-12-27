/**
 * Storage-layout comparison for upgradeable contracts. A proxy keeps its storage when the implementation changes, so the new
 * version must read every old variable from the same place. Reports what breaks that, what is merely suspicious, and what is fine.
 */

export interface LayoutVar {
  label: string;
  offset: number;
  slot: string;
  type: string;
}
export interface LayoutType {
  label: string;
  encoding?: string;
  numberOfBytes?: string;
  base?: string;
  key?: string;
  value?: string;
  members?: LayoutVar[];
}
export interface StorageLayout {
  storage: LayoutVar[];
  types: Record<string, LayoutType> | null;
}

export interface LayoutFinding {
  level: "problem" | "warning" | "ok";
  text: string;
}
export interface LayoutRow {
  slot: string;
  offset: number;
  name: string;
  type: string;
  status: "same" | "renamed" | "changed" | "removed" | "added" | "gap";
}
export interface LayoutDiff {
  findings: LayoutFinding[];
  rows: LayoutRow[];
  /** True when nothing would corrupt the proxy's existing data. */
  safe: boolean;
}

const isGap = (v: LayoutVar) => /^__gap/i.test(v.label);
const slotN = (v: LayoutVar) => Number(v.slot);
const bytesOf = (l: StorageLayout, v: LayoutVar) => Number(l.types?.[v.type]?.numberOfBytes ?? 32);
const endSlot = (l: StorageLayout, v: LayoutVar) => slotN(v) + Math.max(1, Math.ceil(bytesOf(l, v) / 32));
const nice = (l: StorageLayout, v: LayoutVar) => tname(l, v.type);
const tname = (l: StorageLayout, t: string) => (l.types?.[t]?.label ?? t.replace(/^t_/, "")).replace(/^(struct|enum|contract) \w+\./, "$1 ");
const norm = (s: string) => s.replace(/(struct|enum|contract) \w+\./g, "$1 ");
const where = (v: LayoutVar) => `slot ${v.slot}${v.offset ? `, byte ${v.offset}` : ""}`;

/** Why the new type can't replace the old one in place (null when it can). */
function typeProblem(o: StorageLayout, n: StorageLayout, ot: string, nt: string, inPlace: boolean, path: string, depth = 0): string | null {
  const a = o.types?.[ot];
  const b = n.types?.[nt];
  if (!a || !b) return ot === nt ? null : `its type changed from ${tname(o, ot)} to ${tname(n, nt)}`;
  if (depth > 8) return null;
  if (a.encoding !== b.encoding) return `its type changed from ${norm(a.label)} to ${norm(b.label)}`;
  if (a.encoding === "mapping") {
    if (a.key && b.key && norm(o.types?.[a.key]?.label ?? "") !== norm(n.types?.[b.key]?.label ?? "")) return `the key type of ${path} changed from ${tname(o, a.key)} to ${tname(n, b.key)}`;
    return a.value && b.value ? typeProblem(o, n, a.value, b.value, false, path, depth + 1) : null;
  }
  if (a.encoding === "dynamic_array") return a.base && b.base ? typeProblem(o, n, a.base, b.base, false, path, depth + 1) : null;
  if (a.encoding === "inplace" && (a.members || b.members)) {
    const am = a.members ?? [];
    const bm = b.members ?? [];
    for (let i = 0; i < am.length; i++) {
      const x = am[i];
      const y = bm[i];
      if (!y) return `the struct ${norm(a.label)} lost the member "${x.label}"`;
      if (x.slot !== y.slot || x.offset !== y.offset) return `the struct ${norm(a.label)} moved "${x.label}" (a member was inserted or reordered)`;
      if (x.label !== y.label) return `the struct ${norm(a.label)} renamed member "${x.label}" to "${y.label}"`;
      const inner = typeProblem(o, n, x.type, y.type, true, `${path}.${x.label}`, depth + 1);
      if (inner) return `in the struct ${norm(a.label)}, ${inner}`;
    }
    if (bm.length > am.length && inPlace) return `the struct ${norm(a.label)} grew in place (new member "${bm[am.length].label}"), which shifts everything after it`;
    return null;
  }
  if (a.numberOfBytes !== b.numberOfBytes) return `its size changed from ${norm(a.label)} (${a.numberOfBytes} bytes) to ${norm(b.label)} (${b.numberOfBytes} bytes)`;
  if (a.encoding === "inplace" && a.base && b.base) {
    const inner = typeProblem(o, n, a.base, b.base, true, path, depth + 1);
    if (inner) return inner;
  }
  const la = norm(a.label);
  const lb = norm(b.label);
  if (la === lb) return null;
  // address <-> contract types and enums keep their shape
  const soft = (l: string) => /^(address( payable)?|contract .*)$/.test(l) || /^enum /.test(l);
  if (soft(la) && soft(lb)) return null;
  return `its type changed from ${la} to ${lb}`;
}

export function diffStorageLayout(oldL: StorageLayout, newL: StorageLayout): LayoutDiff {
  const findings: LayoutFinding[] = [];
  const rows: LayoutRow[] = [];
  const problem = (text: string) => findings.push({ level: "problem", text });
  const warn = (text: string) => findings.push({ level: "warning", text });
  const okf = (text: string) => findings.push({ level: "ok", text });

  const used = new Set<LayoutVar>();
  const gaps = oldL.storage.filter(isGap).map((g) => [slotN(g), endSlot(oldL, g)] as const);
  const oldEnd = oldL.storage.reduce((m, v) => Math.max(m, endSlot(oldL, v)), 0);
  const posKey = (v: LayoutVar) => `${v.slot}:${v.offset}`;
  const newAt = new Map(newL.storage.map((v) => [posKey(v), v]));

  for (const ov of oldL.storage) {
    const nv = newAt.get(posKey(ov));
    if (isGap(ov)) {
      // A gap is reserved room. Variables may use its front as long as everything after it stays where it was.
      const gapEnd = endSlot(oldL, ov);
      const cand = newL.storage.find((v) => isGap(v) && endSlot(newL, v) === gapEnd && slotN(v) >= slotN(ov));
      if (cand) {
        used.add(cand);
        const eaten = slotN(cand) - slotN(ov);
        rows.push({ slot: cand.slot, offset: cand.offset, name: cand.label, type: nice(newL, cand), status: "gap" });
        if (eaten > 0) okf(`${eaten} slot${eaten === 1 ? "" : "s"} of "${ov.label}" were used for new variables, and the gap was shortened to match. That is the intended way to add variables.`);
      } else if (!nv || isGap(nv)) {
        if (!nv) problem(`The reserved gap "${ov.label}" (${where(ov)}) was removed or resized so that its end moved. Variables after it shift.`);
        else {
          used.add(nv);
          problem(`The reserved gap "${ov.label}" changed size from ${bytesOf(oldL, ov) / 32} to ${bytesOf(newL, nv) / 32} slots without the end staying put. Variables after it shift.`);
        }
      } else problem(`The reserved gap "${ov.label}" (${where(ov)}) was replaced by "${nv.label}" with a different extent.`);
      continue;
    }
    const sameNameElsewhere = nv && nv.label !== ov.label && newL.storage.some((v) => v.label === ov.label && !used.has(v));
    if (nv && !isGap(nv) && !used.has(nv) && !sameNameElsewhere) {
      used.add(nv);
      const tp = typeProblem(oldL, newL, ov.type, nv.type, true, ov.label);
      if (nv.label === ov.label) {
        if (tp) {
          problem(`"${ov.label}" (${where(ov)}): ${tp}. Existing data would be read wrongly.`);
          rows.push({ slot: nv.slot, offset: nv.offset, name: nv.label, type: nice(newL, nv), status: "changed" });
        } else rows.push({ slot: nv.slot, offset: nv.offset, name: nv.label, type: nice(newL, nv), status: "same" });
      } else if (!tp) {
        warn(`"${ov.label}" is now called "${nv.label}" (${where(ov)}). The data stays put, but make sure that is a rename and not a different variable. Keep the old name in a comment so it can be audited.`);
        rows.push({ slot: nv.slot, offset: nv.offset, name: nv.label, type: nice(newL, nv), status: "renamed" });
      } else {
        problem(`"${ov.label}" (${where(ov)}) was replaced by a different variable "${nv.label}": ${tp}.`);
        rows.push({ slot: nv.slot, offset: nv.offset, name: nv.label, type: nice(newL, nv), status: "changed" });
      }
      continue;
    }
    const moved = newL.storage.find((v) => v.label === ov.label && !used.has(v));
    if (moved) {
      used.add(moved);
      problem(`"${ov.label}" moved from ${where(ov)} to ${where(moved)}. A variable was inserted before it or the inheritance order changed, so existing data is read from the wrong place.`);
      rows.push({ slot: moved.slot, offset: moved.offset, name: moved.label, type: nice(newL, moved), status: "changed" });
    } else {
      problem(`"${ov.label}" (${where(ov)}) was removed. Its slot still holds data. Keep the variable (rename it to something like _unused) instead of deleting it.`);
      rows.push({ slot: ov.slot, offset: ov.offset, name: ov.label, type: nice(oldL, ov), status: "removed" });
    }
  }

  for (const nv of newL.storage) {
    if (used.has(nv)) continue;
    if (gaps.some(([a, b]) => slotN(nv) >= a && endSlot(newL, nv) <= b)) {
      rows.push({ slot: nv.slot, offset: nv.offset, name: nv.label, type: nice(newL, nv), status: "added" });
    } else if (slotN(nv) >= oldEnd) {
      okf(`New variable "${nv.label}" was added at the end (${where(nv)}). That is safe.`);
      rows.push({ slot: nv.slot, offset: nv.offset, name: nv.label, type: nice(newL, nv), status: "added" });
    } else {
      problem(`New variable "${nv.label}" (${where(nv)}) sits among existing variables, which pushes them out of place. Add new variables at the end (or inside a reserved gap).`);
      rows.push({ slot: nv.slot, offset: nv.offset, name: nv.label, type: nice(newL, nv), status: "added" });
    }
  }

  rows.sort((a, b) => Number(a.slot) - Number(b.slot) || a.offset - b.offset);
  const bad = findings.some((f) => f.level === "problem");
  if (!bad && !findings.length) okf("The storage layout is identical.");
  else if (!bad) okf("Every existing variable is still where it was.");
  return { findings, rows, safe: !bad };
}
