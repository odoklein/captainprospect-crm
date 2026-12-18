// Prepares the dev database before the app starts (service `setup` in docker-compose.dev.yml).
// Safe to re-run: each step does nothing when there is nothing to do.

import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

function run(title, script) {
    console.log(`\n[setup] ${title}`);
    const { status } = spawnSync("npx", ["tsx", script], { stdio: "inherit" });
    if (status !== 0) {
        console.error(`[setup] failed: ${title}`);
        process.exit(status ?? 1);
    }
}

// Not `prisma migrate deploy`: the migration history cannot build an empty database.
run("updating the database schema", "prisma/migrate-instance.ts");
run("seeding reference data", "prisma/seed-instance.ts");

// The demo seed adds its companies again on each run, so only use it on a database with no users.
const db = new PrismaClient();
const users = await db.user.count();
await db.$disconnect();
if (users === 0) run("seeding demo data", "prisma/seed.ts");

console.log("\n[setup] ready");
