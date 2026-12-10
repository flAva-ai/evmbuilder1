import { create } from "zustand";

/**
 * Open/closed state and draft text for the "Import Solidity" dialog.
 *
 * The draft lives here (not in the dialog) so that closing the dialog by
 * accident, or opening it from a paste or a file drop elsewhere in the app,
 * never loses what the user was working on.
 */
interface ImportState {
  open: boolean;
  source: string;
  /** Name of the file the source came from, if it was uploaded or dropped. */
  fileName: string | null;

  openDialog: (prefill?: { source?: string; fileName?: string | null }) => void;
  closeDialog: () => void;
  setSource: (source: string, fileName?: string | null) => void;
  clearDraft: () => void;
}

export const useImportStore = create<ImportState>((set) => ({
  open: false,
  source: "",
  fileName: null,

  openDialog: (prefill) =>
    set((s) => ({
      open: true,
      source: prefill?.source !== undefined ? prefill.source : s.source,
      fileName: prefill?.source !== undefined ? (prefill.fileName ?? null) : s.fileName,
    })),
  closeDialog: () => set({ open: false }),
  setSource: (source, fileName) =>
    set((s) => ({ source, fileName: fileName === undefined ? s.fileName : fileName })),
  clearDraft: () => set({ source: "", fileName: null }),
}));

/** Largest source the dialog will take. Bigger than any real single-file contract. */
export const MAX_IMPORT_BYTES = 1_500_000;

/** Cheap check used to decide whether pasted text is worth offering to import. */
export function looksLikeSolidity(text: string): boolean {
  if (text.length < 20 || text.length > MAX_IMPORT_BYTES) return false;
  const hasPragma = /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*pragma\s+solidity\b/m.test(text);
  const hasDeclaration = /\b(contract|interface|library)\s+[A-Za-z_$][\w$]*[^{;]*\{/.test(text);
  return hasDeclaration && (hasPragma || /\bfunction\s+[A-Za-z_$][\w$]*\s*\(/.test(text));
}
