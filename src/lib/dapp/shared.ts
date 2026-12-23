export interface DappFile {
  path: string;
  content: string;
}

export const dappPackageName = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "my"}-dapp`;

export const NEXT_CONFIG = `import type { NextConfig } from "next";

const config: NextConfig = {};

export default config;
`;

export const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2020",
      lib: ["dom", "dom.iterable", "esnext"],
      allowJs: false,
      skipLibCheck: true,
      strict: true,
      noEmit: true,
      esModuleInterop: true,
      module: "esnext",
      moduleResolution: "bundler",
      resolveJsonModule: true,
      isolatedModules: true,
      jsx: "preserve",
      incremental: true,
      plugins: [{ name: "next" }],
      paths: { "@/*": ["./*"] },
    },
    include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
    exclude: ["node_modules"],
  },
  null,
  2,
);

export const GITIGNORE = `node_modules
.next
.env.local
next-env.d.ts
`;

export const GLOBALS_CSS = `:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; background: #0b0d12; color: #e8eaf0; font: 14px/1.5 system-ui, sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 32px 16px 80px; }
h1 { font-size: 22px; margin: 0 0 4px; }
h2 { font-size: 13px; margin: 0 0 8px; font-family: ui-monospace, monospace; }
.muted { color: #8b93a7; font-size: 12px; }
.bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 16px 0; }
.card { border: 1px solid #252a38; background: #12151d; border-radius: 10px; padding: 14px; margin: 12px 0; }
label { display: block; font-size: 11px; color: #8b93a7; margin: 8px 0 3px; }
input { width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid #252a38; background: #0b0d12; color: inherit; font: 13px ui-monospace, monospace; }
button { padding: 8px 14px; border-radius: 8px; border: 1px solid #3a4157; background: #1b2030; color: inherit; cursor: pointer; font-size: 13px; margin-top: 10px; }
button.primary { background: #e84142; border-color: #e84142; color: #fff; }
button:disabled { opacity: .5; cursor: default; }
pre { white-space: pre-wrap; word-break: break-all; background: #0b0d12; border-radius: 8px; padding: 8px 10px; margin: 8px 0 0; font-size: 12px; }
.err { color: #ff8a8a; } .ok { color: #7ee2a8; }
a { color: #8ab4ff; }
`;

export const LAYOUT = (title: string) => `import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: ${JSON.stringify(title)} };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;
