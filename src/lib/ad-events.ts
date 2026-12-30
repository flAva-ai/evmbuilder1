export const ACTION_EVENT = "afb:action-done";

/** Work that involves signing, sending or publishing: never trigger an ad from these. */
const NEVER = /\/(compile|deploy|send|sign|publish|ship|broadcast|upgrade|authority|transfer|billing|auth|redeem|feedback|teams?|ads|admin)\b/i;

let doneCount = 0;
/** How many server actions have finished successfully since this page loaded. */
export const actionsDone = () => doneCount;

/** Called when a metered action (compile, audit, simulate, ...) finishes. Ads listen for it. */
export function notifyActionDone(url: string) {
  if (typeof window === "undefined" || NEVER.test(url)) return;
  doneCount++;
  window.dispatchEvent(new CustomEvent(ACTION_EVENT, { detail: { count: doneCount } }));
}
