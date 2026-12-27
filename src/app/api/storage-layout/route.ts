import { NextRequest, NextResponse } from "next/server";
import { withMetered } from "@/server/http";
import { runSolc } from "@/lib/solc-server";

export const runtime = "nodejs";

interface Body {
  oldCode?: string;
  oldName?: string;
  newCode?: string;
  newName?: string;
}

function layoutOf(code: string, name: string, which: string) {
  const { errors, contracts } = runSolc(code, ["storageLayout"]);
  if (errors.length) return { error: `The ${which} version doesn't compile: ${errors[0].formattedMessage.split("\n")[0]}` };
  const c = contracts[name];
  if (!c) return { error: `The ${which} version has no contract called "${name}". Found: ${Object.keys(contracts).join(", ") || "none"}.` };
  return { layout: c.storageLayout ?? { storage: [], types: null } };
}

export const POST = (req: NextRequest) =>
  withMetered(req, "compile", async () => {
    try {
      const b = (await req.json()) as Body;
      if (!b?.oldCode || !b?.newCode || !b?.oldName || !b?.newName) return NextResponse.json({ error: "Missing required fields: oldCode, oldName, newCode, newName" }, { status: 400 });
      if (b.oldCode.length > 300_000 || b.newCode.length > 300_000) return NextResponse.json({ error: "That source is too large." }, { status: 413 });
      const o = layoutOf(b.oldCode, b.oldName, "old");
      if ("error" in o) return NextResponse.json({ error: o.error }, { status: 400 });
      const n = layoutOf(b.newCode, b.newName, "new");
      if ("error" in n) return NextResponse.json({ error: n.error }, { status: 400 });
      return NextResponse.json({ oldLayout: o.layout, newLayout: n.layout });
    } catch {
      return NextResponse.json({ error: "Couldn't read the layout." }, { status: 500 });
    }
  });
