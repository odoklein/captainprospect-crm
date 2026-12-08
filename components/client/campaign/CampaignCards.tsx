"use client";

import { Badge, Button, ButtonLink } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { openClientSupport } from "@/lib/support/events";
import type { MissionBrief } from "@/lib/onboarding/self-service-schema";
import { cn } from "@/lib/utils";

/** One row of GET /api/client/missions. */
export type CampaignMission = Pick<MissionBrief, "name" | "objective" | "channels" | "targetMeetings"> & {
    id: string;
    startDate: string | null;
    endDate: string | null;
    status: string;
    isActive: boolean;
    brief: MissionBrief | null;
};

/** Still the client's to edit: the agency has not taken it over. */
export const isDraft = (m: CampaignMission) => m.status === "DRAFT" && !m.isActive;

const STATUS: Record<string, { label: string; tone: "default" | "success" | "warning" | "primary" }> = {
    DRAFT: { label: "En préparation", tone: "primary" },
    ACTIVE: { label: "En cours", tone: "success" },
    PAUSED: { label: "En pause", tone: "warning" },
    COMPLETED: { label: "Terminée", tone: "default" },
    ARCHIVED: { label: "Archivée", tone: "default" },
};
const CHANNEL: Record<string, string> = { CALL: "Appels", EMAIL: "Emails", LINKEDIN: "LinkedIn" };
const day = (value: string) => new Date(value).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function MissionCard({ mission, landing }: { mission: CampaignMission; landing?: boolean }) {
    const status = STATUS[mission.status] ?? { label: mission.status, tone: "default" as const };
    const facts = ([
        ["Période", mission.startDate && mission.endDate ? `Du ${day(mission.startDate)} au ${day(mission.endDate)}` : null],
        ["Objectif", mission.targetMeetings ? `${mission.targetMeetings} rendez-vous` : null],
        ["Moyens", (mission.channels ?? []).map((c) => CHANNEL[c] ?? c).join(", ") || null],
    ] as const).filter(([, v]) => v);
    return (
        // MissionStudio waits for this attribute before it plays the landing of the brief.
        <section data-mission-id={mission.id} aria-label={mission.name} className={cn(BOARD_CARD, "p-5")} style={landing ? { viewTransitionName: "ms-brief" } : undefined}>
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1 basis-80">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold tracking-tight text-ink">{mission.name}</h2>
                        <Badge variant={status.tone}>{status.label}</Badge>
                    </div>
                    {mission.objective && <p className="mt-1.5 max-w-[70ch] whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{mission.objective}</p>}
                </div>
                {isDraft(mission)
                    ? <ButtonLink href={`/client/missions/${encodeURIComponent(mission.id)}`} size="sm">Compléter mon brief</ButtonLink>
                    : <Button size="sm" onClick={openClientSupport}>Demander un changement</Button>}
            </div>
            {facts.length > 0 && (
                <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 border-t border-line-subtle pt-4">
                    {facts.map(([label, value]) => (
                        <div key={label}>
                            <dt className="text-xs text-ink-3">{label}</dt>
                            <dd className="text-sm font-medium text-ink">{value}</dd>
                        </div>
                    ))}
                </dl>
            )}
        </section>
    );
}

export function BriefCard({ brief }: { brief: MissionBrief }) {
    const parts = ([["Cible", brief.targetAudience], ["Zone", brief.geography], ["Offre", brief.offer], ["Ce qui vous distingue", brief.differentiators], ["À éviter", brief.exclusions]] as const).filter(([, v]) => v?.trim());
    if (!parts.length) return null;
    return (
        <section aria-labelledby="campaign-brief" className={cn(BOARD_CARD, "p-5")}>
            <h2 id="campaign-brief" className="text-base font-semibold text-ink">Votre brief</h2>
            <dl className="mt-3 space-y-3.5">
                {parts.map(([label, value]) => (
                    <div key={label}>
                        <dt className="text-[13px] font-semibold text-ink">{label}</dt>
                        <dd className="mt-0.5 max-w-[70ch] whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{value}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}
