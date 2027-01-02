/** Files that turn the generated folders into a runnable Next.js + TypeScript app. */

export const SCAFFOLD_VERSIONS = {
  next: "^16.0.0",
  react: "^19.0.0",
  "react-dom": "^19.0.0",
  typescript: "^5.6.0",
  "@types/node": "^20",
  "@types/react": "^19",
  "@types/react-dom": "^19",
} as const;

export function scaffoldFiles(projectName = "my-next-app"): Record<string, string> {
  const pkg = {
    name: projectName,
    version: "0.1.0",
    private: true,
    scripts: { dev: "next dev", build: "next build", start: "next start", typecheck: "tsc --noEmit" },
    dependencies: {
      next: SCAFFOLD_VERSIONS.next,
      react: SCAFFOLD_VERSIONS.react,
      "react-dom": SCAFFOLD_VERSIONS["react-dom"],
    },
    devDependencies: {
      typescript: SCAFFOLD_VERSIONS.typescript,
      "@types/node": SCAFFOLD_VERSIONS["@types/node"],
      "@types/react": SCAFFOLD_VERSIONS["@types/react"],
      "@types/react-dom": SCAFFOLD_VERSIONS["@types/react-dom"],
    },
  };
  const tsconfig = {
    compilerOptions: {
      target: "ES2017",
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
      jsx: "react-jsx",
      incremental: true,
      plugins: [{ name: "next" }],
      paths: { "@/*": ["./*"] },
    },
    include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
    exclude: ["node_modules"],
  };
  return {
    "package.json": JSON.stringify(pkg, null, 2) + "\n",
    "tsconfig.json": JSON.stringify(tsconfig, null, 2) + "\n",
    "next.config.ts": 'import type { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {};\n\nexport default nextConfig;\n',
    ".gitignore": "node_modules\n.next\nout\nnext-env.d.ts\n*.tsbuildinfo\n.env*.local\n.vercel\n",
  };
}
