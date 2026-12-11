"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Loader2, Plus } from "@/components/icons";
import { useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { MailboxManagerDialog } from "@/components/email/inbox/MailboxManagerDialog";
import { cn } from "@/lib/utils";
import { MissionEmailSettings } from "./MissionEmailSettings";

// ============================================
// « Emails de la mission » — the one place a manager picks the mailbox the
// mission's SDRs write from. One click saves; the SDRs need no access of their
// own to it (lib/email/permissions: assigned SDR + mission default mailbox).
// Lists every active mailbox of the team, not only the manager's own.
// ============================================

export type TeamMailbox = {
    id: string;
    email: string;
    displayName: string | null;
    provider: string;
    syncStatus: string;
    lastError: string | null;
    owner: { id: string; name: string } | null;
    isOwn?: boolean;
};

export const TEAM_MAILBOXES_KEY = ["team-mailboxes"] as const;

export function useTeamMailboxes() {
    return useQuery<TeamMailbox[]>({
        queryKey: TEAM_MAILBOXES_KEY,
        queryFn: async () => {
            const res = await fetch("/api/email/mailboxes?scope=team", { cache: "no-store" });
            const json = await res.json();
            return json.success && Array.isArray(json.data) ? (json.data as TeamMailbox[]) : [];
        },
        staleTime: 60_000,
    });
}

const PROVIDER_LABELS: Record<string, string> = { GMAIL: "Gmail", OUTLOOK: "Outlook", CUSTOM: "IMAP", IMAP: "IMAP" };

export function mailboxHealth(m: Pick<TeamMailbox, "syncStatus" | "lastError">): { label: string; tone: "ok" | "warn" } {
    if (m.syncStatus === "ERROR" || m.lastError) return { label: "À reconnecter", tone: "warn" };
    return { label: "Connectée", tone: "ok" };
}

export async function saveMissionMailbox(missionId: string, mailboxId: string | null): Promise<void> {
    const res = await fetch(`/api/missions/${missionId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaultMailboxId: mailboxId ?? "" }),
    });
    const json = await res.json().catch(() => null);
    if (!json?.success) throw new Error(json?.error || "Enregistrement impossible");
}

export function MissionMailboxCard({
    missionId,
    mailboxId,
    sdrCount,
    onChange,
    className,
}: {
    missionId: string;
    mailboxId: string | null;
    sdrCount: number;
    onChange: (mailboxId: string | null) => void;
    className?: string;
}) {
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();
    const { data: mailboxes = [], isLoading } = useTeamMailboxes();
    const [saving, setSaving] = useState<string | null>(null);
    const [connectOpen, setConnectOpen] = useState(false);

    const current = mailboxes.find((m) => m.id === mailboxId) ?? null;

    const pick = async (id: string | null) => {
        if (id === mailboxId || saving) return;
        const previous = mailboxId;
        setSaving(id ?? "none");
        onChange(id);
        try {
            await saveMissionMailbox(missionId, id);
            const mb = mailboxes.find((m) => m.id === id);
            success(id ? "Boîte de la mission enregistrée" : "Boîte retirée", id ? `Les SDR écrivent depuis ${mb?.email ?? "cette boîte"}.` : "Les SDR n'ont plus de boîte d'envoi commune.");
            queryClient.invalidateQueries({ queryKey: ["mission-mailbox-overview"] });
        } catch (err) {
            onChange(previous);
            showError("Boîte non enregistrée", (err as Error).message);
        } finally {
            setSaving(null);
        }
    };

    return (
        <div className={cn("space-y-4", className)}>
        <section className="rounded-card border border-transparent bg-surface shadow-edge" aria-labelledby="mission-mailbox-title">
            <header className="border-b border-line-subtle px-5 py-4">
                <div className="min-w-0">
                    <h3 id="mission-mailbox-title" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
                        Emails de la mission
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-ink-3 text-pretty">
                        {current
                            ? `${sdrCount > 0 ? `Les ${sdrCount} SDR` : "Les SDR"} de la mission écrivent depuis ${current.email}. Les réponses arrivent dans cette boîte.`
                            : "Choisissez la boîte depuis laquelle les SDR écrivent aux prospects. Ils n'ont pas besoin d'y avoir accès eux-mêmes."}
                    </p>
                </div>
            </header>

            <div className="p-2">
                {isLoading ? (
                    <div className="space-y-2 p-3" aria-label="Chargement des boîtes">
                        <div className="h-9 animate-pulse rounded-lg bg-surface-3" />
                        <div className="h-9 animate-pulse rounded-lg bg-surface-3" />
                    </div>
                ) : mailboxes.length === 0 ? (
                    <div className="px-3 py-4">
                        <p className="text-sm text-ink-2">Aucune boîte mail connectée pour l&apos;instant.</p>
                        <p className="mt-0.5 text-xs text-ink-3">Connectez Gmail, Outlook ou une boîte IMAP, puis choisissez-la ici.</p>
                    </div>
                ) : (
                    <ul className="max-h-[300px] space-y-0.5 overflow-y-auto overscroll-contain" role="radiogroup" aria-label="Boîte d'envoi de la mission">
                        {mailboxes.map((m) => {
                            const selected = m.id === mailboxId;
                            const health = mailboxHealth(m);
                            return (
                                <li key={m.id}>
                                    <button
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        onClick={() => pick(m.id)}
                                        className={cn(
                                            // 8 px inset in a 16 px-radius list: rows take 8 px.
                                            "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99] [-webkit-tap-highlight-color:transparent]",
                                            FOCUS_RING,
                                            selected ? "bg-primary-50" : "hover:bg-surface-2/80",
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                "grid size-[18px] shrink-0 place-items-center rounded-full border",
                                                selected ? "border-primary bg-primary text-primary-fg" : "border-line-strong",
                                            )}
                                            aria-hidden
                                        >
                                            {saving === m.id ? <Loader2 size={12} className="animate-spin" /> : selected ? <Check size={12} strokeWidth={2.5} absoluteStrokeWidth /> : null}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className={cn("block truncate text-[14px]", selected ? "font-semibold text-ink" : "font-medium text-ink-2")}>
                                                {m.email}
                                            </span>
                                            <span className="mt-0.5 flex min-w-0 gap-3 text-[12px] text-ink-3">
                                                {m.displayName && <span className="truncate">{m.displayName}</span>}
                                                <span className="shrink-0">{PROVIDER_LABELS[m.provider] ?? m.provider}</span>
                                                {m.owner?.name && <span className="truncate">{m.isOwn ? "Votre boîte" : `Boîte de ${m.owner.name}`}</span>}
                                            </span>
                                        </span>
                                        {health.tone === "warn" && (
                                            <span className="shrink-0 rounded-full bg-warning-soft px-2.5 py-0.5 text-[12px] font-semibold text-warning-ink">{health.label}</span>
                                        )}
                                    </button>
                                </li>
                            );
                        })}
                        {mailboxId && (
                            <li>
                                <button
                                    type="button"
                                    onClick={() => pick(null)}
                                    className={cn("w-full rounded-lg px-3 py-2 text-left text-[13px] font-medium text-ink-3 transition-colors duration-150 hover:bg-danger-soft hover:text-danger-ink", FOCUS_RING)}
                                >
                                    {saving === "none" ? "Retrait…" : "Ne plus utiliser de boîte commune"}
                                </button>
                            </li>
                        )}
                    </ul>
                )}
            </div>

            <footer className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-subtle px-5 py-3">
                <button
                    type="button"
                    onClick={() => setConnectOpen(true)}
                    className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg ps-2 pe-2.5 -ms-2 text-[13px] font-semibold text-primary-700 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-800", FOCUS_RING)}
                >
                    <Plus size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                    Connecter une boîte
                </button>
                <Link
                    href="/manager/emails/mailboxes"
                    className={cn("inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink", FOCUS_RING)}
                >
                    Toutes les boîtes
                    <ExternalLink size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                </Link>
            </footer>

            <MailboxManagerDialog
                isOpen={connectOpen}
                onClose={() => {
                    setConnectOpen(false);
                    queryClient.invalidateQueries({ queryKey: TEAM_MAILBOXES_KEY });
                }}
                onMailboxAdded={() => queryClient.invalidateQueries({ queryKey: TEAM_MAILBOXES_KEY })}
            />
        </section>

        {/* Tracking, signature and the template after « Envoi mail » */}
        <MissionEmailSettings missionId={missionId} />
        </div>
    );
}
