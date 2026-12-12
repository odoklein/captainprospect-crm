import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Separate repository with its own toolchain:
    "lead-hub/**",
    "console/**",
    // Marketing site: standalone Next.js project with its own toolchain.
    "suzalink-site/**",
    // Tutorial video workspace (Remotion + capture scripts): own package.json, never bundled.
    "tutorials/**",
    // Archived notes and prototypes, scratch work, Claude Code worktrees:
    "docs/archive/**",
    "work/**",
    ".claude/**",
    "scripts/legacy/**",
  ]),
]);

export default eslintConfig;
