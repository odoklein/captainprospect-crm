"use client";

/**
 * The automations: filter (all, active, paused), then one row each with what it
 * does, when it runs, its state, a switch (optimistic, with undo) and a menu (run
 * now, edit, delete). « Créer une automatisation » opens the playbook catalog
 * (JobForm). Also used, compact and scoped, in the folder agent panel.
 */

import { useState, type ReactNode } from "react";
import { AlertTriangle, Bot, CalendarClock, Loader2, MoreHorizontal, Pencil, Play, Plus, Trash2 } from "@/components/icons";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/shadcn/alert-dialog";
import { Badge } from "@/components/ui/shadcn/badge";
import { Button, buttonVariants } from "@/components/ui/shadcn/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/shadcn/dropdown-menu";
import { Skeleton } from "@/components/ui/shadcn/skeleton";
import { Switch } from "@/components/ui/shadcn/switch";
import { BOARD_CARD, Chip, IconTile } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { AgentJobItem } from "@/lib/assistant/api-contract";
import { futureLabel, relativeTime } from "@/lib/agent/client/format";
import { describeCron } from "@/lib/agent/client/schedule";
import { deleteJob, patchJob, runJob, useAgentJobs, usePlaybooks } from "@/lib/agent/client/hooks";
import { JobForm, type JobFormTarget } from "./JobForm";
import { EmptyState, ErrorBlock, KIND_ICON, stagger } from "./shared";

type Filter = "all" | "active" | "paused";
const KIND_TONE = { WATCH: "blue", REPORT: "lime", MISSION: "violet", DIGEST: "amber" } as const;

export function SettingsTab({
    onOpenRun,
    scope,
    compact,
}: {
    onOpenRun: (id: string) => void;
    /** Folder panel: only this client's automations, new ones locked to it. */
    scope?: { folderId: string | null; clientId: string | null; clientName: string } | null;
    compact?: boolean;
}) {
    const toast = useToast();
    const { jobs, isLoading, error, mutate } = useAgentJobs(scope ? { folderId: scope.folderId, clientId: scope.clientId } : undefined);
    const [enabledOverride, setEnabledOverride] = useState<Record<string, boolean>>({});
    const [running, setRunning] = useState<Record<string, boolean>>({});
    const { playbooks } = usePlaybooks();
    const [filter, setFilter] = useState<Filter>("all");
    const [form, setForm] = useState<JobFormTarget | null>(null);
    const [toDelete, setToDelete] = useState<AgentJobItem | null>(null);
    const [deleting, setDeleting] = useState(false);

    const lockedClient = scope?.clientId ? { clientId: scope.clientId, folderId: scope.folderId, name: scope.clientName } : null;
    const isOn = (job: AgentJobItem) => enabledOverride[job.id] ?? job.enabled;
    const sorted = [...jobs].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, "fr"));
    const shown = sorted.filter((j) => filter === "all" || isOn(j) === (filter === "active"));
    const activeCount = jobs.filter(isOn).length;

    const create = (primary: boolean): ReactNode => (
        <Button type="button" variant={primary ? "default" : "outline"} size="sm" onClick={() => setForm({ client: lockedClient })}>
            <Plus aria-hidden />
            Créer une automatisation
        </Button>
    );

    const toggle = async (job: AgentJobItem, next: boolean) => {
        setEnabledOverride((o) => ({ ...o, [job.id]: next }));
        try {
            await patchJob(job.id, { enabled: next });
            toast.addToast({
                type: "success",
                title: next ? "Automatisation activée" : "Automatisation mise en pause",
                message: job.name,
                duration: 6000,
                action: { label: "Annuler", onClick: () => void toggle(job, !next) },
            });
        } catch (e) {
            setEnabledOverride((o) => ({ ...o, [job.id]: !next }));
            toast.error("Modification impossible", e instanceof Error ? e.message : undefined);
        }
    };

    const runNow = async (job: AgentJobItem) => {
        setRunning((r) => ({ ...r, [job.id]: true }));
        try {
            const runId = await runJob(job.id);
            toast.info("Exécution lancée", runId ? job.name : `${job.name} : elle apparaîtra dans Activité.`);
            if (runId) onOpenRun(runId);
        } catch (e) {
            toast.error("Lancement impossible", e instanceof Error ? e.message : undefined);
        } finally {
            setRunning((r) => ({ ...r, [job.id]: false }));
        }
    };

    const confirmDelete = async () => {
        if (!toDelete) return;
        setDeleting(true);
        try {
            await deleteJob(toDelete.id);
            toast.success("Automatisation supprimée", toDelete.name);
            setToDelete(null);
        } catch (e) {
            toast.error("Suppression impossible", e instanceof Error ? e.message : undefined);
        } finally {
            setDeleting(false);
        }
    };

    return (
        <div className="space-y-4">
            {jobs.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <SegmentedControl<Filter>
                        ariaLabel="Filtrer les automatisations"
                        value={filter}
                        onChange={setFilter}
                        options={[
                            { value: "all", label: "Toutes", count: jobs.length },
                            { value: "active", label: "Actives", count: activeCount },
                            { value: "paused", label: "En pause", count: jobs.length - activeCount },
                        ]}
                    />
                    {create(!compact)}
                </div>
            )}

            {error && jobs.length === 0 ? (
                <ErrorBlock message={error instanceof Error ? error.message : "Automatisations non chargées. Vérifie ta connexion, puis réessaie."} onRetry={() => void mutate()} />
            ) : isLoading && jobs.length === 0 ? (
                <div className={cn(BOARD_CARD, "divide-y divide-line-subtle")} aria-busy="true" aria-label="Chargement des automatisations">
                    {Array.from({ length: compact ? 2 : 4 }, (_, i) => (
                        <div key={i} className="flex items-center gap-3 p-4">
                            <Skeleton className="size-8 rounded-lg" />
                            <div className="flex-1 space-y-1.5">
                                <Skeleton className="h-3.5 w-1/3 rounded-md" style={stagger(i)} />
                                <Skeleton className="h-3 w-1/2 rounded-md" style={stagger(i)} />
                            </div>
                            <Skeleton className="h-4 w-7 rounded-full" />
                        </div>
                    ))}
                </div>
            ) : jobs.length === 0 ? (
                <EmptyState
                    compact={compact}
                    icon={Bot}
                    tone="accent"
                    title="Aucune automatisation"
                    hint="Planifie une veille ou un rapport : Captain AI le lance seul, aux heures choisies."
                >
                    <div className="mt-4">{create(!compact)}</div>
                </EmptyState>
            ) : shown.length === 0 ? (
                <div className={cn(BOARD_CARD, "flex flex-col items-center gap-3 px-4 py-10 text-center")}>
                    <p className="text-sm text-ink-2">{filter === "active" ? "Aucune automatisation active." : "Aucune automatisation en pause."}</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => setFilter("all")}>
                        Voir toutes les automatisations
                    </Button>
                </div>
            ) : (
                <ul className={cn(BOARD_CARD, "@container divide-y divide-line-subtle overflow-hidden")}>
                    {shown.map((job) => {
                        const enabled = isOn(job);
                        const schedule = job.scheduleLabel ?? (job.schedule ? describeCron(job.schedule) : "Lancement manuel");
                        const description = playbooks.find((p) => p.id === job.playbook)?.description ?? job.playbookLabel;
                        const isRunning = running[job.id] === true;
                        return (
                            <li key={job.id} className="flex items-start gap-3 p-4 transition-colors duration-150 hover:bg-surface-2/60 @2xl:items-center">
                                <IconTile icon={KIND_ICON[job.kind]} tone={enabled ? KIND_TONE[job.kind] : undefined} />
                                <div className="min-w-0 flex-1 @2xl:flex @2xl:items-center @2xl:gap-6">
                                    <div className="min-w-0 @2xl:flex-1">
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                            <button
                                                type="button"
                                                onClick={() => setForm({ job })}
                                                className={cn("min-h-6 min-w-0 rounded-sm text-left text-sm font-semibold text-ink [overflow-wrap:anywhere] hover:underline hover:underline-offset-2", FOCUS_RING)}
                                            >
                                                {job.name}
                                            </button>
                                            {job.config?.dryRun === true && <Badge variant="secondary">Essai</Badge>}
                                            {job.failures > 0 && (
                                                <Badge variant="danger">
                                                    <AlertTriangle aria-hidden />
                                                    {job.failures} échec{job.failures > 1 ? "s" : ""}
                                                </Badge>
                                            )}
                                        </div>
                                        <p className="text-pretty text-[13px] leading-normal text-ink-3">
                                            {!scope && `${job.clientName ?? "Toute l’agence"} · `}
                                            {description}
                                        </p>
                                    </div>
                                    <div className="mt-2 @2xl:mt-0 @2xl:w-52 @2xl:shrink-0">
                                        <p className="flex items-center gap-1.5 text-[13px] text-ink-2">
                                            <CalendarClock className="size-4 shrink-0 text-ink-4" aria-hidden />
                                            {schedule}
                                        </p>
                                        <p className="mt-0.5 text-xs text-ink-3 @2xl:pl-[22px]">
                                            {isRunning || job.lastStatus === "RUNNING"
                                                ? "En cours"
                                                : enabled && job.nextRunAt
                                                  ? `Prochaine ${futureLabel(job.nextRunAt)}`
                                                  : job.lastRunAt
                                                    ? `Dernière ${relativeTime(job.lastRunAt)}`
                                                    : "Jamais lancée"}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    <span className={cn("hidden w-[72px] text-right", !compact && "@2xl:block")}>
                                        <Chip tone={enabled ? "lime" : "neutral"}>{enabled ? "Active" : "En pause"}</Chip>
                                    </span>
                                    <Switch size="sm" checked={enabled} onCheckedChange={(v) => void toggle(job, v)} aria-label={`Activer ${job.name}`} />
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions pour ${job.name}`}>
                                                {isRunning ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <MoreHorizontal aria-hidden />}
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="w-48">
                                            <DropdownMenuItem onSelect={() => void runNow(job)} disabled={isRunning}>
                                                <Play aria-hidden />
                                                Lancer maintenant
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onSelect={() => setForm({ job })}>
                                                <Pencil aria-hidden />
                                                Modifier
                                            </DropdownMenuItem>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem variant="destructive" onSelect={() => setToDelete(job)}>
                                                <Trash2 aria-hidden />
                                                Supprimer
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            <JobForm target={form} onClose={() => setForm(null)} />

            <AlertDialog open={toDelete !== null} onOpenChange={(o) => !o && !deleting && setToDelete(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer « {toDelete?.name ?? ""} » ?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Elle ne se lancera plus et ne pourra pas être restaurée. L’historique de ses exécutions reste consultable.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>Annuler</AlertDialogCancel>
                        <AlertDialogAction
                            className={buttonVariants({ variant: "destructive" })}
                            disabled={deleting}
                            onClick={(e) => {
                                e.preventDefault();
                                void confirmDelete();
                            }}
                        >
                            {deleting && <Loader2 className="motion-safe:animate-spin" aria-hidden />}
                            Supprimer l’automatisation
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
