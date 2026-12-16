import { NextRequest, NextResponse } from "next/server";
import { requireRole, withErrorHandler } from "@/lib/api-utils";
import { vaultRecordingProxyUrl } from "@/lib/call-vault-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CALL_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

/**
 * GET /api/manager/pilotage/brief/recording/:callId
 * Streams a call vault recording for the « Écouter » links of the morning
 * brief. MANAGER only; the vault key stays on the server.
 */
export const GET = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ callId: string }> }) => {
    await requireRole(["MANAGER"], request);
    const { callId } = await params;
    const url = CALL_ID_RE.test(callId) ? vaultRecordingProxyUrl(callId) : null;
    const key = process.env.VAULT_API_KEY;
    if (!url || !key) return NextResponse.json({ success: false, error: "Enregistrement indisponible" }, { status: 404 });

    const range = request.headers.get("range");
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}`, ...(range ? { Range: range } : {}) }, redirect: "follow", signal: AbortSignal.timeout(30_000) });
    if (!res.ok || !res.body) return NextResponse.json({ success: false, error: "Enregistrement indisponible" }, { status: res.status === 404 ? 404 : 502 });
    const headers = new Headers({ "Content-Type": res.headers.get("content-type") ?? "audio/mpeg", "Cache-Control": "private, max-age=300" });
    for (const h of ["content-length", "content-range", "accept-ranges"]) {
        const v = res.headers.get(h);
        if (v) headers.set(h, v);
    }
    return new NextResponse(res.body, { status: res.status, headers });
});
