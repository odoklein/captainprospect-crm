// Push a « Nouveautés » entry to a CRM instance (PUT /api/instance/changelog), signed like the Console.
// Contract: docs/CONSOLE_CHANGELOG.md · signature: lib/instance/auth.ts
//
//   $env:CRM_URL = "https://crm.example.fr"; $env:INSTANCE_ADMIN_SECRET = "..."
//   node scripts/changelog/push.mjs scripts/changelog/entries/<file>.json
//   node scripts/changelog/push.mjs --delete <externalId>      (retract an entry)

import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const base = process.env.CRM_URL?.replace(/\/+$/, "");
const secret = process.env.INSTANCE_ADMIN_SECRET;
if (!base || !secret) {
    console.error("Set CRM_URL and INSTANCE_ADMIN_SECRET first.");
    process.exit(1);
}

const [arg1, arg2] = process.argv.slice(2);
let method, path, body;
if (arg1 === "--delete" && arg2) {
    method = "DELETE";
    path = `/api/instance/changelog/${encodeURIComponent(arg2)}`;
    body = "";
} else if (arg1) {
    method = "PUT";
    path = "/api/instance/changelog";
    body = JSON.stringify(JSON.parse(readFileSync(arg1, "utf8")));
} else {
    console.error("Usage: node scripts/changelog/push.mjs <entry.json> | --delete <externalId>");
    process.exit(1);
}

const timestamp = Math.floor(Date.now() / 1000);
const bodyHash = createHash("sha256").update(body).digest("hex");
const signature = createHmac("sha256", secret).update(`${timestamp}.${method}.${path}.${bodyHash}`).digest("hex");

const res = await fetch(base + path, {
    method,
    headers: {
        "Content-Type": "application/json",
        "X-Instance-Timestamp": String(timestamp),
        "X-Instance-Signature": `v1=${signature}`,
    },
    body: body || undefined,
});
const text = await res.text();
console.log(res.status, text);
process.exit(res.ok ? 0 : 1);
