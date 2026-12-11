import { NextRequest, NextResponse } from "next/server";
import { syncKavkomCdr } from "@/lib/kavkom/cdr-sync";

// GET /api/cron/kavkom-cdr-sync — every minute (lib/instance/cron-jobs.ts).
// Reads Kavkom's call log back onto the CRM's call rows (lib/kavkom/cdr-sync.ts).
// Bearer CRON_SECRET, fail closed.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
    if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
        return NextResponse.json(await syncKavkomCdr());
    } catch (error) {
        console.error("[cron/kavkom-cdr-sync]", error);
        return NextResponse.json({ error: error instanceof Error ? error.message : "sync failed" }, { status: 502 });
    }
}
