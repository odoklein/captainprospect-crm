import { NextRequest, NextResponse } from "next/server";
import { runDueWatches } from "@/lib/sourcing/watch.server";

// ============================================
// GET /api/cron/sourcing-watches — re-runs the « veilles » whose week (or
// month) is up, five per call. Registry and Apollo searches are free or
// cheap; Google Maps is capped per run (WATCH_CREDIT_CAP).
// ============================================

export const maxDuration = 300;

export async function GET(request: NextRequest) {
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
        return NextResponse.json({ success: true, ...(await runDueWatches()) });
    } catch (e) {
        console.error("[cron/sourcing-watches]", e);
        return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Échec" }, { status: 500 });
    }
}
