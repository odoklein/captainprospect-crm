// The sas part of a meeting's history (manager « Historique » tab): every
// decision attempt, the SDR's completions, the appeal, the follow-up. Pure.

import type { SasMeetingReview } from "@/lib/sas/service";

export type SasHistoryTone = "success" | "warning" | "danger" | "info" | "neutral";
export type SasHistoryEntry = { time: string; actor: string; description: string; tone: SasHistoryTone };

const VERDICT_TONE: Record<string, SasHistoryTone> = { VALIDATED: "success", TO_COMPLETE: "warning", NOT_VALIDATED: "danger" };

export function sasHistoryEntries(data: Pick<SasMeetingReview, "reviews" | "appeal" | "followUp" | "meeting">): SasHistoryEntry[] {
    const out: SasHistoryEntry[] = [];
    const perRound = (round: number) => data.reviews.filter((r) => r.round === round).length;
    for (const r of data.reviews) {
        const listening = r.round === 2 ? "Seconde écoute" : "Sas";
        const attempt = perRound(r.round) > 1 ? `, décision ${r.attempt}` : "";
        out.push({
            time: r.createdAt,
            actor: r.reviewer?.name ?? "Chef de mission",
            description: `${listening}${attempt} : ${r.verdictLabel.toLowerCase()}${r.reasonLabel ? ` (${r.reasonLabel})` : ""}`,
            tone: VERDICT_TONE[r.verdict] ?? "neutral",
        });
        if (r.completedAt) {
            out.push({
                time: r.completedAt,
                actor: data.meeting.sdr.name,
                description: `Complété${r.completionNote ? ` : « ${r.completionNote} »` : ""}`,
                tone: "info",
            });
        }
    }
    if (data.appeal) {
        out.push({ time: data.appeal.requestedAt, actor: data.meeting.sdr.name, description: "Seconde écoute demandée", tone: "info" });
    }
    if (data.followUp?.at) {
        out.push({ time: data.followUp.at, actor: data.followUp.by?.name ?? "Chef de mission", description: `Suite : ${data.followUp.label.toLowerCase()}`, tone: "neutral" });
    }
    return out.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
}
