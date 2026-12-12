#!/usr/bin/env node
// Runs every *.test.ts / *.test.mjs of the app with node:test through tsx.
//
//   npm test                 every test file
//   npm test -- lib/dialer   only files whose path contains "lib/dialer"
//
// *-integration.test.ts files need a real database (DATABASE_URL) and are skipped unless
// RUN_DB_TESTS=1. PGlite tests (*.pglite.test.ts) need nothing and always run.
//
// The per-feature `test:*` scripts in package.json still work; this one is what CI runs,
// so a new test file is picked up without editing package.json.
// Files run in batches (Windows limits a command line to ~32k characters).

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const ROOTS = ["app", "components", "lib", "hooks", "prisma", "scripts", "worker", "workers"];
const SKIP_DIRS = new Set(["node_modules", ".next", "legacy", "generated"]);
const TEST_RE = /\.test\.(ts|tsx|mts|mjs)$/;
const BATCH = 60;

function walk(dir, out) {
    let entries;
    try {
        entries = readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const e of entries) {
        if (e.isDirectory()) {
            if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name), out);
        } else if (TEST_RE.test(e.name)) {
            out.push(relative(ROOT, join(dir, e.name)).split(sep).join("/"));
        }
    }
}

const filters = process.argv.slice(2);
const files = [];
for (const r of ROOTS) walk(join(ROOT, r), files);
files.sort();
const runDb = process.env.RUN_DB_TESTS === "1";
const skipped = runDb ? [] : files.filter((f) => /integration\.test\./.test(f));
const runnable = files.filter((f) => !skipped.includes(f));
const selected = filters.length ? runnable.filter((f) => filters.some((p) => f.includes(p))) : runnable;
if (skipped.length) console.log(`Skipping ${skipped.length} database integration test file(s); set RUN_DB_TESTS=1 to run them.`);

if (selected.length === 0) {
    console.error(`No test files match ${filters.join(", ") || "(all)"}.`);
    process.exit(1);
}

const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
let failedBatches = 0;
for (let i = 0; i < selected.length; i += BATCH) {
    const batch = selected.slice(i, i + BATCH);
    console.log(`\n# tests ${i + 1}-${i + batch.length} of ${selected.length}`);
    const r = spawnSync(process.execPath, [tsxCli, "--test", ...batch], { stdio: "inherit", env: process.env });
    if (r.status !== 0) failedBatches++;
}

if (failedBatches) {
    console.error(`\n${failedBatches} batch(es) had failing tests.`);
    process.exit(1);
}
console.log(`\nAll ${selected.length} test files passed.`);
