import { useAuthStore } from "@/lib/auth-store";
import { useUsageStore, type QuotaNotice } from "@/lib/usage-store";
import { notifyActionDone } from "@/lib/ad-events";

/**
 * fetch for the metered server features. It still hands back the response so each caller shows its own
 * error text; on top of that, an ended session sends the user back to sign in, and a used-up allowance
 * opens the "limit reached" notice.
 */
export async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 401 || res.status === 402) {
    const j = (await res.clone().json().catch(() => null)) as (Partial<QuotaNotice> & { code?: string; error?: string }) | null;
    if (j?.code === "signin_required") useAuthStore.getState().sessionEnded();
    else if (j?.code === "quota_exceeded") {
      useUsageStore.getState().showQuota({ message: j.error ?? "You've reached your monthly limit.", feature: j.feature ?? "", limit: j.limit ?? 0, used: j.used ?? 0, plan: j.plan ?? "free", resetsAt: j.resetsAt ?? 0 });
      void useUsageStore.getState().refresh();
    }
  }
  if (res.ok) {
    void useUsageStore.getState().refresh();
    notifyActionDone(typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url);
  }
  return res;
}
