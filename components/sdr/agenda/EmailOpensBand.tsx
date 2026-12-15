"use client";

// ============================================
// « Ont ouvert votre mail » — above the Rappels board: prospects who opened an
// email this SDR sent in the last days, with nothing logged since the open
// (GET /api/sdr/email-opens, rule in lib/sdr-queue/email-opened.ts). The same
// prospects lead the call queue, labelled « Mail ouvert ». Hidden when empty.
// ============================================

import { useQuery } from "@tanstack/react-query";
import type { MouseEvent } from "react";
import { MailOpen, Phone } from "@/components/icons";
import { FOCUS_RING } from "@/components/ui/recipes";
import { openedAgo } from "@/lib/sdr-queue/display";
import { cn } from "@/lib/utils";

export interface EmailOpenRow {
    contact: { id: string; firstName: string | null; lastName: string | null; title: string | null; phone: string | null };
    company: { id: string; name: string; phone: string | null } | null;
    mission: { id: string; name: string } | null;
    openedAt: string;
    opens: number;
    clicked: boolean;
    subject: string;
}

export const EMAIL_OPENS_QUERY_KEY = ["sdr", "email-opens"] as const;

async function fetchOpens(): Promise<EmailOpenRow[]> {
    const res = await fetch("/api/sdr/email-opens", { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as { success: boolean; data?: { items: EmailOpenRow[] } };
    return json.data?.items ?? [];
}

const nameOf = (r: EmailOpenRow) => `${r.contact.firstName ?? ""} ${r.contact.lastName ?? ""}`.trim() || r.company?.name || "Prospect";

export function EmailOpensBand({
    onOpen,
    onDial,
}: {
    onOpen: (row: EmailOpenRow) => void;
    onDial: (e: MouseEvent<HTMLAnchorElement>, row: EmailOpenRow) => void;
}) {
    const { data } = useQuery({
        queryKey: EMAIL_OPENS_QUERY_KEY,
        queryFn: fetchOpens,
        refetchInterval: 2 * 60 * 1000,
        staleTime: 30 * 1000,
    });
    const rows = data ?? [];
    if (rows.length === 0) return null;

    return (
        <section aria-labelledby="email-opens-title" className="mx-auto mb-6 w-full max-w-[1120px] rounded-panel border border-transparent bg-surface p-4 shadow-edge">
            <div className="mb-3 flex items-baseline gap-2">
                <MailOpen size={16} strokeWidth={2} absoluteStrokeWidth className="translate-y-0.5 text-success" aria-hidden />
                <h2 id="email-opens-title" className="text-[14px] font-semibold text-ink">
                    Ont ouvert votre mail
                </h2>
                <span className="text-[13px] tabular-nums text-ink-3">{rows.length}</span>
                <p className="ml-auto text-xs text-ink-3">À appeler pendant que c&apos;est chaud. Ils sont aussi en tête de votre file d&apos;appels.</p>
            </div>
            <ul className="divide-y divide-line-subtle">
                {rows.map((r) => {
                    const phone = r.contact.phone || r.company?.phone || null;
                    const detail = [r.clicked ? "lien cliqué" : null, r.opens > 1 ? `${r.opens} ouvertures` : null].filter(Boolean).join(", ");
                    return (
                        <li key={r.contact.id} className="flex items-center gap-3 py-2">
                            <span className="w-[112px] shrink-0 text-[13px] font-semibold tabular-nums text-success-ink">
                                {openedAgo(r.openedAt)}
                            </span>
                            <button
                                type="button"
                                onClick={() => onOpen(r)}
                                className={cn("min-w-0 flex-1 rounded-md px-1 text-left transition-colors hover:bg-surface-2", FOCUS_RING)}
                            >
                                <span className="block truncate text-[13px] font-semibold leading-5 text-ink">
                                    {nameOf(r)}
                                    {r.company?.name && r.company.name !== nameOf(r) ? <span className="font-normal text-ink-3">, {r.company.name}</span> : null}
                                </span>
                                <span className="block truncate text-xs leading-4 text-ink-3" title={r.subject}>
                                    « {r.subject} »{detail ? `, ${detail}` : ""}
                                    {r.mission ? `, ${r.mission.name}` : ""}
                                </span>
                            </button>
                            {phone && (
                                <a
                                    href={`tel:${phone}`}
                                    onClick={(e) => onDial(e, r)}
                                    aria-label={`Appeler ${nameOf(r)}`}
                                    className={cn(
                                        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control bg-success px-3 text-[13px] font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.96]",
                                        FOCUS_RING,
                                    )}
                                >
                                    <Phone size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                                    Appeler
                                </a>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
