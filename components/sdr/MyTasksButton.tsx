"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ListTodo } from "@/components/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/shadcn";
import { useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { HEADER_CONTROL } from "@/components/sdr/MissionBrief";
import type { TaskFeedPayload, WorkItem } from "@/lib/tasks/feed-types";

// ============================================
// « Mes tâches » on the SDR calling page: the open tasks assigned to the SDR
// (most often given by their manager), tickable without leaving the list.
// The full list stays on /sdr/tasks.
// ============================================

export const SDR_MY_TASKS_KEY = ["sdr-my-tasks"] as const;

function dueLabel(dueDay: string | null, today: string): { text: string; tone: "late" | "today" | "later" } | null {
    if (!dueDay) return null;
    if (dueDay < today) return { text: "En retard", tone: "late" };
    if (dueDay === today) return { text: "Aujourd'hui", tone: "today" };
    const d = new Date(`${dueDay}T12:00:00`);
    return { text: d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }), tone: "later" };
}

/** The SDR's open tasks, shared by this button and the rail's « Moi » badge (one cache). */
export function useMyTasksFeed() {
    return useQuery<TaskFeedPayload>({
        queryKey: SDR_MY_TASKS_KEY,
        queryFn: async () => {
            const res = await fetch("/api/tasks/feed?scope=mine&status=open");
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Tâches indisponibles");
            return json.data as TaskFeedPayload;
        },
        staleTime: 60_000,
        refetchInterval: 3 * 60_000,
    });
}

/** Open tasks due today or late. */
export function urgentTaskCount(data: TaskFeedPayload | undefined): number {
    const today = data?.day ?? "";
    return (data?.items ?? []).filter((i) => i.kind === "task" && !i.done && !!i.dueDay && i.dueDay <= today).length;
}

export function MyTasksButton({ href = "/sdr/tasks", iconOnly = false }: { href?: string; iconOnly?: boolean }) {
    const queryClient = useQueryClient();
    const { error: showError } = useToast();
    const [open, setOpen] = useState(false);
    const [ticked, setTicked] = useState<Set<string>>(new Set());

    const { data } = useMyTasksFeed();

    const today = data?.day ?? "";
    const tasks: WorkItem[] = (data?.items ?? [])
        .filter((i) => i.kind === "task" && !i.done)
        .sort((a, b) => (a.dueDay ?? "9999").localeCompare(b.dueDay ?? "9999"));
    const remaining = tasks.filter((t) => !ticked.has(t.id));
    const urgent = remaining.filter((t) => t.dueDay && t.dueDay <= today).length;

    const tick = async (item: WorkItem) => {
        if (!item.taskId) return;
        setTicked((prev) => new Set(prev).add(item.id));
        const res = await fetch(`/api/tasks/${item.taskId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "DONE" }),
        }).catch(() => null);
        if (!res?.ok) {
            setTicked((prev) => {
                const next = new Set(prev);
                next.delete(item.id);
                return next;
            });
            showError("Tâche non cochée", "Réessayez dans un instant.");
            return;
        }
        // Leave the tick visible a moment, then drop the row.
        setTimeout(() => {
            queryClient.invalidateQueries({ queryKey: SDR_MY_TASKS_KEY });
            queryClient.invalidateQueries({ queryKey: ["tasks-feed"] });
        }, 900);
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={remaining.length ? `Mes tâches, ${remaining.length} à faire${urgent ? `, dont ${urgent} pour aujourd'hui ou en retard` : ""}` : "Mes tâches"}
                    title={iconOnly ? "Mes tâches" : undefined}
                    className={cn(
                        HEADER_CONTROL,
                        FOCUS_RING,
                        iconOnly && "w-9 shrink-0 justify-center ps-0 pe-0",
                        urgent > 0 ? "bg-warning-soft text-warning-ink hover:bg-warning-soft/70" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink data-[state=open]:bg-surface-2 data-[state=open]:text-ink",
                    )}
                >
                    <ListTodo size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                    {!iconOnly && "Mes tâches"}
                    {remaining.length > 0 && (
                        <span
                            className={cn(
                                "grid place-items-center rounded-full font-semibold leading-none tabular-nums",
                                iconOnly
                                    ? "absolute -right-1 -top-1 h-[18px] min-w-[18px] px-1 text-[12px] ring-2 ring-surface"
                                    : "h-5 min-w-5 px-1.5 text-[12px]",
                                urgent > 0 ? "bg-warning text-white" : "bg-surface-3 text-ink-2",
                            )}
                        >
                            {remaining.length}
                        </span>
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[380px] overflow-hidden p-0">
                <div className="flex items-baseline justify-between border-b border-line-subtle px-4 py-3.5">
                    <p className="text-[15px] font-semibold text-ink">Mes tâches</p>
                    <p className="text-[13px] text-ink-3 tabular-nums">
                        {remaining.length === 0 ? "Rien à faire" : `${remaining.length} à faire`}
                    </p>
                </div>
                {tasks.length === 0 ? (
                    <p className="mx-auto max-w-[32ch] px-4 py-8 text-center text-[14px] text-ink-3 text-pretty">
                        Aucune tâche pour l&apos;instant. Celles que votre manager vous confie apparaîtront ici.
                    </p>
                ) : (
                    <ul className="max-h-[360px] overflow-y-auto overscroll-contain py-1">
                        {tasks.map((t) => {
                            const done = ticked.has(t.id);
                            const due = dueLabel(t.dueDay, today);
                            return (
                                <li key={t.id} className="flex items-start gap-3 px-4 py-2.5 transition-colors duration-150 hover:bg-surface-2/70">
                                    <button
                                        type="button"
                                        onClick={() => !done && tick(t)}
                                        aria-label={done ? "Faite" : `Marquer « ${t.title} » comme faite`}
                                        className={cn(
                                            // 20 px circle inside a 32 px hit area.
                                            "-m-1.5 grid size-8 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-150 active:scale-[0.96] [-webkit-tap-highlight-color:transparent]",
                                            FOCUS_RING,
                                            !done && "hover:bg-success-soft",
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                "grid size-5 place-items-center rounded-full border-[1.5px] transition-[background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                                                done ? "border-success bg-success text-white" : "border-line-strong",
                                            )}
                                        >
                                            {done && <Check size={12} strokeWidth={2.5} absoluteStrokeWidth className="motion-safe:animate-in motion-safe:zoom-in-95" aria-hidden />}
                                        </span>
                                    </button>
                                    <div className="min-w-0 flex-1">
                                        <p className={cn("pt-0.5 text-[14px] leading-snug text-ink text-pretty transition-colors duration-200", done && "text-ink-4 line-through")}>{t.title}</p>
                                        {(t.assignedBy || due || t.client) && (
                                            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-ink-3">
                                                {due && (
                                                    <span className={cn(due.tone === "late" && "font-semibold text-danger", due.tone === "today" && "font-semibold text-warning-ink")}>
                                                        {due.text}
                                                    </span>
                                                )}
                                                {t.assignedBy && <span>De {t.assignedBy.name}</span>}
                                                {t.client && <span className="truncate">{t.client.name}</span>}
                                            </p>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <div className="border-t border-line-subtle px-4 py-3">
                    <Link href={href} onClick={() => setOpen(false)} className={cn("rounded-sm text-[13px] font-semibold text-link underline-offset-4 transition-colors duration-150 hover:underline", FOCUS_RING)}>
                        Toutes mes tâches
                    </Link>
                </div>
            </PopoverContent>
        </Popover>
    );
}
