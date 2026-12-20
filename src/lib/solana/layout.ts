import type { FlowEdge, FlowNode } from "@/types/flow";

/** Rendered widths at zoom 1 (match the node components). */
export const SOL_WIDTH: Record<string, number> = {
  "sol-program": 280,
  "sol-instruction": 340,
  "sol-account": 290,
  "sol-type": 270,
  "sol-pda": 260,
  "sol-event": 270,
  "sol-error": 290,
  "sol-custom": 330,
  note: 260,
};

const row = (d: Record<string, unknown>, k: string) => (Array.isArray(d[k]) ? (d[k] as unknown[]).length : 0);

/** Height guess used until React Flow has measured the node. */
export function solEstimateHeight(node: FlowNode): number {
  const d = node.data as unknown as Record<string, unknown>;
  switch (node.type) {
    case "sol-program": return 250;
    case "sol-instruction": return 400 + row(d, "args") * 26 + row(d, "accounts") * 62;
    case "sol-account": return 250 + row(d, "fields") * 26;
    case "sol-type": return 190 + row(d, "fields") * 26;
    case "sol-pda": return 190 + row(d, "seeds") * 26;
    case "sol-event": return 215 + row(d, "fields") * 26;
    case "sol-error": return 190 + row(d, "variants") * 26;
    case "sol-custom": return 260;
    default: return 180;
  }
}

const h = (n: FlowNode) => (typeof n.height === "number" && n.height > 0 ? n.height : solEstimateHeight(n));
const w = (n: FlowNode) => (typeof n.width === "number" && n.width > 0 ? n.width : SOL_WIDTH[n.type as string] ?? 280);

/**
 * Program on the left; instructions in a column next to it; account nodes after that with
 * their PDA node beside them; types, events, errors and custom code in a last column.
 */
export function solanaLayout(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[] {
  const GAP = 28;
  const COL = 70;
  const pos = new Map<string, { x: number; y: number }>();
  const placeColumn = (list: FlowNode[], x: number, y0: number): number => {
    let y = y0;
    let width = 0;
    for (const n of list) {
      pos.set(n.id, { x, y });
      y += h(n) + GAP;
      width = Math.max(width, w(n));
    }
    return width;
  };

  let blockY = 40;
  for (const program of nodes.filter((n) => n.type === "sol-program")) {
    const members = nodes.filter((n) => edges.some((e) => e.source === program.id && e.target === n.id) && !pos.has(n.id));
    const of = (t: string) => members.filter((n) => n.type === t);
    const x0 = 40;
    pos.set(program.id, { x: x0, y: blockY });
    let x = x0 + w(program) + 110;

    const ix = of("sol-instruction");
    if (ix.length) x += placeColumn(ix, x, blockY) + COL;

    // accounts, each followed (to the right) by its PDA node
    const accts = of("sol-account");
    let y = blockY;
    let acctW = 0;
    let pdaW = 0;
    for (const a of accts) {
      pos.set(a.id, { x, y });
      acctW = Math.max(acctW, w(a));
      const pdaNodes = nodes.filter((n) => n.type === "sol-pda" && edges.some((e) => e.source === a.id && e.target === n.id) && !pos.has(n.id));
      let pdaY = y;
      for (const p of pdaNodes) {
        pos.set(p.id, { x: x + w(a) + 50, y: pdaY });
        pdaY += h(p) + GAP;
        pdaW = Math.max(pdaW, w(p));
      }
      y += Math.max(h(a), pdaY - y - GAP) + GAP;
    }
    if (accts.length) x += acctW + (pdaW ? 50 + pdaW : 0) + COL;

    const rest = [...of("sol-type"), ...of("sol-event"), ...of("sol-error"), ...of("sol-custom")];
    const restW = placeColumn(rest, x, blockY);
    void restW;

    const bottoms = nodes.filter((n) => pos.has(n.id)).map((n) => pos.get(n.id)!.y + h(n));
    blockY = Math.max(...bottoms) + 80;
  }

  // anything not placed (unconnected nodes, notes) goes in a row below
  let ox = 40;
  for (const n of nodes) {
    if (pos.has(n.id)) continue;
    pos.set(n.id, { x: ox, y: blockY });
    ox += w(n) + 50;
  }
  return nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position }));
}
