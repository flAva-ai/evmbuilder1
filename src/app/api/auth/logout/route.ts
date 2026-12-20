import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME } from "@/server/config";
import { assertSameOrigin, jsonError } from "@/server/http";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const res = NextResponse.json({ ok: true });
    res.cookies.set({ name: COOKIE_NAME, value: "", path: "/", maxAge: 0 });
    return res;
  } catch (e) {
    return jsonError(e);
  }
}
