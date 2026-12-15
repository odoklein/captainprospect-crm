import { NextRequest, NextResponse } from "next/server";
import { autoValidateMeetings } from "@/lib/meetings/auto-validate";

// ============================================
// GET /api/cron/meeting-auto-validate (every 10 minutes)
// Validates the RDVs the SAS has not handled: 24 h after booking, or 2 h
// before the slot. Also run in-process by lib/jobs/meeting-jobs.ts.
// ============================================

export async function GET(request: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
        return NextResponse.json({ success: true, ...(await autoValidateMeetings()) });
    } catch (error) {
        console.error("Meeting auto-validate cron error:", error);
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
