"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Loader2, Mail, Plus } from "lucide-react";
import { useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { MailboxManagerDialog } from "@/components/email/inbox/MailboxManagerDialog";
import { cn } from "@/lib/utils";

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
        <section className={cn("rounded-2xl border border-line bg-surface", className)} aria-labelledby="mission-mailbox-title">
            <header className="flex items-start gap-3 border-b border-line-subtle px-5 py-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-50 text-primary-700">
                    <Mail className="size-[18px]" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                    <h3 id="mission-mailbox-title" className="text-[15px] font-semibold text-ink">
                        Emails de la mission
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-3">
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
                    <ul className="max-h-[300px] space-y-0.5 overflow-y-auto" role="radiogroup" aria-label="Boîte d'envoi de la mission">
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
                                            "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors",
                                            FOCUS_RING,
                                            selected ? "bg-primary-50" : "hover:bg-surface-2",
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                "grid size-[18px] shrink-0 place-items-center rounded-full border",
                                                selected ? "border-primary bg-primary text-primary-fg" : "border-line-strong",
                                            )}
                                            aria-hidden
                                        >
                                            {saving === m.id ? <Loader2 className="size-3 animate-spin" /> : selected ? <Check className="size-3" strokeWidth={3} /> : null}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className={cn("block truncate text-[13px]", selected ? "font-semibold text-ink" : "font-medium text-ink-2")}>
                                                {m.displayName ? `${m.displayName} · ${m.email}` : m.email}
                                            </span>
                                            <span className="block truncate text-xs text-ink-4">
                                                {PROVIDER_LABELS[m.provider] ?? m.provider}
                                                {m.owner?.name ? ` · ${m.isOwn ? "votre boîte" : `boîte de ${m.owner.name}`}` : ""}
                                            </span>
                                        </span>
                                        {health.tone === "warn" && (
                                            <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-ink">{health.label}</span>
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
                                    className={cn("w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-ink-3 hover:bg-surface-2 hover:text-danger", FOCUS_RING)}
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
                    className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium text-primary-700 hover:text-primary-800", FOCUS_RING)}
                >
                    <Plus className="size-3.5" aria-hidden />
                    Connecter une boîte
                </button>
                <Link
                    href="/manager/emails/mailboxes"
                    className={cn("inline-flex items-center gap-1 text-[13px] font-medium text-ink-3 hover:text-ink", FOCUS_RING)}
                >
                    Toutes les boîtes
                    <ExternalLink className="size-3" aria-hidden />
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
    );
}
