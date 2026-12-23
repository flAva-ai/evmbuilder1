/** One-shot message that survives the Tools panel remounting (it remounts when the canvas contract changes). */
let pending = "";
export const setToolsNotice = (m: string) => {
  pending = m;
};
export const peekToolsNotice = () => pending;
export const takeToolsNotice = () => {
  const m = pending;
  pending = "";
  return m;
};
