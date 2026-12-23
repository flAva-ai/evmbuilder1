import type { DappFile } from "./shared";

export async function zipFiles(files: DappFile[], root: string): Promise<Blob> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  for (const f of files) zip.file(`${root}/${f.path}`, f.content);
  return zip.generateAsync({ type: "blob" });
}
