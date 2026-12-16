import { NextRequest, NextResponse } from "next/server";
import { startMorningBrief } from "@/lib/manager-pilotage/brief/run";

// GET /api/cron/morning-brief — every 15 min, 06:00–09:45 UTC on weekdays
// (lib/instance/cron-jobs.ts). Starts the Pilotage « Brief du matin » from
// 08:00 Paris (winter and summer), once a day: the day's row is the lock and
// later ticks retry a failed day. The brief is written in the background; this
// request returns at once. Bearer CRON_SECRET, fail closed.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
    if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
        return NextResponse.json({ success: true, ...(await startMorningBrief({ trigger: "cron" })) });
    } catch (error) {
        console.error("[cron/morning-brief]", error);
        return NextResponse.json({ error: error instanceof Error ? error.message : "morning brief failed" }, { status: 500 });
    }
}
