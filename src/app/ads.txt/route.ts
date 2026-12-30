import { accountsConfigured } from "@/server/config";
import { getDb } from "@/server/mongo-db";
import { adsTxt } from "@/server/ads";
import { loadSettings } from "@/server/settings";

export const dynamic = "force-dynamic";

/** /ads.txt: lists your AdSense publisher ID so advertisers can check who may sell your space. Empty until you save one. */
export async function GET() {
  let body = "";
  if (accountsConfigured()) {
    try {
      body = adsTxt((await loadSettings(await getDb())).ads.google.publisherId);
    } catch {
      /* serve an empty file */
    }
  }
  return new Response(body || "# No ads configured\n", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
