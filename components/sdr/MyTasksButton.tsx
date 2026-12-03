"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ListTodo } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/shadcn";
import { useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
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

export function MyTasksButton({ href = "/sdr/tasks" }: { href?: string }) {
    const queryClient = useQueryClient();
    const { error: showError } = useToast();
    const [open, setOpen] = useState(false);
    const [ticked, setTicked] = useState<Set<string>>(new Set());

    const { data } = useQuery<TaskFeedPayload>({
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
                    className={cn(
                        "inline-flex h-9 items-center gap-1.5 rounded-control border px-3 text-[13px] font-medium transition-colors",
                        FOCUS_RING,
                        urgent > 0 ? "border-warning/40 bg-warning-soft text-warning-ink hover:border-warning/60" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                    )}
                >
                    <ListTodo className="size-3.5" aria-hidden />
                    Mes tâches
                    {remaining.length > 0 && (
                        <span
                            className={cn(
                                "grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[11px] font-semibold tabular-nums",
                                urgent > 0 ? "bg-warning text-white" : "bg-surface-3 text-ink-2",
                            )}
                        >
                            {remaining.length}
                        </span>
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[360px] p-0">
                <div className="flex items-baseline justify-between border-b border-line-subtle px-4 py-3">
                    <p className="text-sm font-semibold text-ink">Mes tâches</p>
                    <p className="text-xs text-ink-3 tabular-nums">
                        {remaining.length === 0 ? "Rien à faire" : `${remaining.length} à faire`}
                    </p>
                </div>
                {tasks.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-ink-3">
                        Aucune tâche pour l&apos;instant. Celles que votre manager vous confie apparaîtront ici.
                    </p>
                ) : (
                    <ul className="max-h-[360px] divide-y divide-line-subtle overflow-y-auto">
                        {tasks.map((t) => {
                            const done = ticked.has(t.id);
                            const due = dueLabel(t.dueDay, today);
                            return (
                                <li key={t.id} className="flex items-start gap-3 px-4 py-3">
                                    <button
                                        type="button"
                                        onClick={() => !done && tick(t)}
                                        aria-label={done ? "Faite" : `Marquer « ${t.title} » comme faite`}
                                        className={cn(
                                            "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border transition-colors",
                                            FOCUS_RING,
                                            done ? "border-success bg-success text-white" : "border-line-strong hover:border-success hover:bg-success-soft",
                                        )}
                                    >
                                        {done && <Check className="size-3" strokeWidth={3} aria-hidden />}
                                    </button>
                                    <div className="min-w-0 flex-1">
                                        <p className={cn("text-[13px] leading-snug text-ink", done && "text-ink-4 line-through")}>{t.title}</p>
                                        {(t.assignedBy || due || t.client) && (
                                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
                                                {due && (
                                                    <span className={cn(due.tone === "late" && "font-medium text-danger", due.tone === "today" && "font-medium text-warning-ink")}>
                                                        {due.text}
                                                    </span>
                                                )}
                                                {t.assignedBy && <span>{due ? "· " : ""}de {t.assignedBy.name}</span>}
                                                {t.client && <span>{due || t.assignedBy ? "· " : ""}{t.client.name}</span>}
                                            </p>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <div className="border-t border-line-subtle px-4 py-2.5">
                    <Link href={href} onClick={() => setOpen(false)} className={cn("text-[13px] font-medium text-link hover:underline", FOCUS_RING)}>
                        Toutes mes tâches
                    </Link>
                </div>
            </PopoverContent>
        </Popover>
    );
}
