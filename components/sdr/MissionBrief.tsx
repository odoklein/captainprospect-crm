"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpenText, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/shadcn";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { BriefText, briefUpdatedLabel, missionBriefKey, type MissionBriefPayload } from "@/components/missions/brief/BriefText";

// ============================================
// SDR side of the mission brief (written by the manager on the mission page).
//   useMissionBrief  — the brief + whether this SDR has read its latest version
//   BriefButton      — header button, with a dot while unread
//   BriefBanner      — one quiet line under the header while unread
//   BriefSheet       — the brief itself, in a reading panel on the right
// "Read" is remembered per mission in this browser (the brief's update time).
// ============================================

const seenKey = (missionId: string) => `sdr_brief_seen:${missionId}`;

function readSeen(missionId: string): string | null {
    if (typeof window === "undefined") return null;
    try {
        return localStorage.getItem(seenKey(missionId));
    } catch {
        return null;
    }
}

export function useMissionBrief(missionId: string | null) {
    const { data } = useQuery<MissionBriefPayload>({
        queryKey: missionBriefKey(missionId),
        queryFn: async () => {
            const res = await fetch(`/api/missions/${missionId}/brief`);
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Brief indisponible");
            return json.data as MissionBriefPayload;
        },
        enabled: !!missionId,
        staleTime: 60_000,
        // A brief edited mid-session reaches the SDR without a reload.
        refetchInterval: 5 * 60_000,
    });

    // Read this session (wins over storage, which may be unavailable); else what this browser remembers.
    const [readNow, setReadNow] = useState<Record<string, string>>({});
    const seenAt = missionId ? (readNow[missionId] ?? readSeen(missionId)) : null;

    const hasBrief = !!data?.brief?.trim();
    const unread = hasBrief && !!data?.updatedAt && seenAt !== data.updatedAt;

    const markRead = () => {
        const updatedAt = data?.updatedAt;
        if (!missionId || !updatedAt) return;
        try {
            localStorage.setItem(seenKey(missionId), updatedAt);
        } catch {
            /* private mode: the dot simply comes back next time */
        }
        setReadNow((prev) => ({ ...prev, [missionId]: updatedAt }));
    };

    return { brief: data ?? null, hasBrief, unread, markRead };
}

export function BriefButton({ unread, onClick }: { unread: boolean; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                "relative inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-[13px] font-medium transition-colors",
                FOCUS_RING,
                unread ? "border-primary-300 bg-primary-50 text-primary-700 hover:bg-primary-100" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
            )}
        >
            <BookOpenText className="size-3.5" aria-hidden />
            Brief
            {unread && (
                <span className="relative flex size-2" aria-label="nouveau">
                    <span className="absolute inset-0 animate-ping rounded-full bg-primary opacity-50" />
                    <span className="relative size-2 rounded-full bg-primary" />
                </span>
            )}
        </button>
    );
}

export function BriefBanner({
    missionName,
    updatedLabel,
    onOpen,
    onDismiss,
}: {
    missionName: string;
    updatedLabel: string | null;
    onOpen: () => void;
    onDismiss: () => void;
}) {
    return (
        <div className="flex items-center gap-3 rounded-xl border border-primary-200 bg-primary-50/70 px-3.5 py-2.5" role="status">
            <BookOpenText className="size-4 shrink-0 text-primary-700" aria-hidden />
            <p className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                <span className="font-semibold text-ink">Nouveau brief pour {missionName}</span>
                {updatedLabel && <span className="text-ink-3"> · {updatedLabel.charAt(0).toLowerCase() + updatedLabel.slice(1)}</span>}
            </p>
            <button
                type="button"
                onClick={onOpen}
                className={cn("shrink-0 rounded-md px-2 py-1 text-[13px] font-semibold text-primary-700 hover:bg-primary-100", FOCUS_RING)}
            >
                Lire le brief
            </button>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Masquer"
                className={cn("grid size-7 shrink-0 place-items-center rounded-md text-ink-4 hover:bg-primary-100 hover:text-ink", FOCUS_RING)}
            >
                <X className="size-3.5" aria-hidden />
            </button>
        </div>
    );
}

export function BriefSheet({
    open,
    onOpenChange,
    brief,
    missionName,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    brief: MissionBriefPayload | null;
    missionName: string;
}) {
    const text = brief?.brief?.trim() ?? "";
    const updated = briefUpdatedLabel(brief?.updatedAt ?? null, brief?.updatedBy ?? null);
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="right" className="w-full gap-0 sm:max-w-xl">
                <SheetHeader>
                    <SheetTitle>Brief · {missionName}</SheetTitle>
                    <SheetDescription>{updated ?? "Écrit par votre manager pour cette mission."}</SheetDescription>
                </SheetHeader>
                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                    {text ? (
                        <BriefText text={text} />
                    ) : (
                        <div className="rounded-xl border border-dashed border-line px-5 py-8 text-center">
                            <p className="text-sm font-medium text-ink">Pas encore de brief</p>
                            <p className="mt-1 text-sm text-ink-3">Votre manager ne l&apos;a pas encore écrit pour cette mission.</p>
                        </div>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}
