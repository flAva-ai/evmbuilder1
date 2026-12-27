/** One-shot message that survives the Tools panel remounting (it remounts when the canvas contract changes). */
let pending = "";
let where = "token";
export const setToolsNotice = (m: string, at = "token") => {
  pending = m;
  where = at;
};
export const peekToolsNotice = () => pending;
/** Which tab (and sub-view, as "tab:view") should show the pending message. */
export const peekToolsWhere = () => (pending ? where : "");
export const takeToolsNotice = () => {
  const m = pending;
  pending = "";
  return m;
};
