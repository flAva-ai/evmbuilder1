import { scaffoldFiles } from "./scaffold";
import { zipFiles } from "@/lib/dapp/zip";
import { downloadBlob } from "@/lib/export-project";
import type { GhFile } from "@/lib/github";

/** Generated files, optionally with package.json, tsconfig.json, next.config.ts and .gitignore around them. */
export function frontendProjectFiles(files: Record<string, string>, name: string, withScaffold = true): GhFile[] {
  const all = { ...(withScaffold ? scaffoldFiles(name) : {}), ...files };
  return Object.entries(all).map(([path, content]) => ({ path, content }));
}

export async function downloadFrontendProject(files: Record<string, string>) {
  downloadBlob(await zipFiles(frontendProjectFiles(files, "flava-app"), "flava-app"), "flava-app.zip");
}

/** CI for a generated app: typecheck and build on every push. */
export const FRONTEND_APP_CI = `name: CI
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - run: npm run typecheck
      - run: npm run build
`;
