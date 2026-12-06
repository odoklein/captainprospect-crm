"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpenText, X } from "@/components/icons";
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

/** Header control of the calling page; shared look with « Mes tâches ». */
export const HEADER_CONTROL =
    "relative inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-control border border-transparent ps-3 pe-3.5 text-[13px] font-medium shadow-edge transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none";

export function BriefButton({ unread, onClick, iconOnly = false }: { unread: boolean; onClick: () => void; iconOnly?: boolean }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={unread ? "Brief de la mission, nouvelle version à lire" : "Brief de la mission"}
            title={iconOnly ? "Brief de la mission" : undefined}
            className={cn(
                HEADER_CONTROL,
                FOCUS_RING,
                iconOnly && "w-9 shrink-0 justify-center ps-0 pe-0",
                unread ? "bg-primary-50 text-primary-800 hover:bg-primary-100" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
        >
            <BookOpenText size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
            {!iconOnly && "Brief"}
            {unread && <span className={cn("size-2 rounded-full bg-primary ring-2 ring-primary-50", iconOnly && "absolute right-1.5 top-1.5")} aria-hidden />}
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
        // 8 px inset around 8 px buttons: 16 px outer radius.
        <div
            role="status"
            className="flex items-center gap-3 rounded-panel border border-transparent bg-primary-50 py-2 pl-4 pr-2 shadow-edge motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-200"
        >
            <BookOpenText size={18} strokeWidth={1.75} absoluteStrokeWidth className="shrink-0 text-primary-700" aria-hidden />
            <p className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 text-[14px]">
                <span className="font-semibold text-primary-900">Nouveau brief pour {missionName}</span>
                {updatedLabel && <span className="text-[13px] text-primary-800/80">{updatedLabel}</span>}
            </p>
            <button
                type="button"
                onClick={onOpen}
                className={cn(
                    "inline-flex h-8 shrink-0 items-center rounded-lg bg-primary px-3 text-[13px] font-semibold text-primary-fg transition-[background-color,transform] duration-150 hover:bg-primary-hover active:scale-[0.96] motion-reduce:transition-none",
                    FOCUS_RING,
                )}
            >
                Lire le brief
            </button>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Masquer ce message"
                className={cn("grid size-8 shrink-0 place-items-center rounded-lg text-primary-700 transition-colors duration-150 hover:bg-primary-100 hover:text-primary-900", FOCUS_RING)}
            >
                <X size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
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
                <SheetHeader className="gap-1 px-6 pb-5 pt-6">
                    <p className="text-[13px] font-medium text-ink-3">Brief de la mission</p>
                    <SheetTitle className="text-[20px] tracking-[-0.02em] text-balance">{missionName}</SheetTitle>
                    <SheetDescription className="text-[13px]">{updated ?? "Écrit par votre manager pour cette mission."}</SheetDescription>
                </SheetHeader>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6">
                    {text ? (
                        <BriefText text={text} className="max-w-[65ch]" />
                    ) : (
                        <div className="flex flex-col items-center rounded-card border border-dashed border-line px-6 py-10 text-center">
                            <BookOpenText size={28} strokeWidth={1.5} absoluteStrokeWidth className="text-ink-4" aria-hidden />
                            <p className="mt-3 text-[15px] font-semibold text-ink">Pas encore de brief</p>
                            <p className="mt-1 max-w-[36ch] text-[14px] text-ink-3 text-pretty">Votre manager ne l&apos;a pas encore écrit pour cette mission.</p>
                        </div>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}
