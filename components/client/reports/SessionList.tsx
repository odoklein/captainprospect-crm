"use client";

// Rapports > « Comptes rendus »: the meetings held with the team, read in a side panel.

import { useState } from "react";
import dynamic from "next/dynamic";
import { Check, ChevronRight, Circle, Copy, FileText, Mic } from "@/components/icons";
import { Badge, Button, ButtonLink, Drawer, SegmentedControl, Skeleton, useToast } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { ZONE } from "@/lib/client-portal/reports";
import { cn } from "@/lib/utils";

// Only whoever opens a report needs the markdown reader.
const Markdown = dynamic(() => import("react-markdown"), { loading: () => <Skeleton className="h-40" /> });

export interface ClientSession {
    id: string;
    type: string;
    date: string;
    recordingUrl?: string | null;
    crMarkdown?: string | null;
    summaryEmail?: string | null;
    tasks: { id: string; label: string; assignee?: string | null; doneAt?: string | null }[];
}

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: ZONE });
const excerpt = (s: ClientSession) => s.crMarkdown?.split("\n").find((l) => l.trim() && !l.startsWith("#"))?.replace(/[*_`>]|^\s*[-•]\s*/g, "").trim();

export function SessionList({ sessions }: { sessions: ClientSession[] }) {
    const [opened, setOpened] = useState<ClientSession | null>(null);
    return (
        <>
            <ul className={cn(BOARD_CARD, "animate-ds-enter divide-y divide-line-subtle overflow-hidden")}>
                {sessions.map((s) => {
                    const left = s.tasks.filter((t) => !t.doneAt).length;
                    return (
                        <li key={s.id}>
                            <button type="button" onClick={() => setOpened(s)} className="group flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors duration-150 hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus sm:gap-4">
                                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-ink-2"><FileText className="size-4" aria-hidden /></span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-ink">{s.type === "Autre" ? "Point" : s.type} du {day(s.date)}</span>
                                    {excerpt(s) && <span className="block truncate text-[13px] text-ink-3">{excerpt(s)}</span>}
                                </span>
                                {left > 0 && <Badge variant="warning">{left} action{left > 1 ? "s" : ""} en cours</Badge>}
                                <ChevronRight className="size-4 shrink-0 text-ink-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
                            </button>
                        </li>
                    );
                })}
            </ul>
            {opened && <SessionPanel key={opened.id} session={opened} onClose={() => setOpened(null)} />}
        </>
    );
}

function SessionPanel({ session: s, onClose }: { session: ClientSession; onClose: () => void }) {
    const toast = useToast();
    const [view, setView] = useState<"cr" | "email">(s.crMarkdown || !s.summaryEmail ? "cr" : "email");
    const email = s.summaryEmail;
    return (
        <Drawer
            isOpen
            onClose={onClose}
            title={`${s.type === "Autre" ? "Point" : s.type} du ${day(s.date)}`}
            headerActions={s.recordingUrl ? <ButtonLink href={s.recordingUrl} target="_blank" rel="noopener noreferrer" variant="ghost" size="sm" leftIcon={<Mic className="size-4" aria-hidden />}>Enregistrement</ButtonLink> : undefined}
        >
            <div className="space-y-5">
                {s.crMarkdown && email && (
                    <SegmentedControl sliding ariaLabel="Document" value={view} onChange={setView} options={[{ value: "cr", label: "Compte rendu" }, { value: "email", label: "Email de synthèse" }]} />
                )}
                {view === "email" && email ? (
                    <div key="email" className="space-y-3 duration-200 animate-in fade-in">
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{email}</p>
                        <Button variant="secondary" size="sm" leftIcon={<Copy className="size-4" aria-hidden />} onClick={() => void navigator.clipboard.writeText(email).then(() => toast.success("Email copié"), () => toast.error("La copie n'a pas marché"))}>Copier l&apos;email</Button>
                    </div>
                ) : s.crMarkdown ? (
                    <div key="cr" className="text-sm leading-relaxed text-ink-2 duration-200 animate-in fade-in [&_a]:text-primary-700 [&_a]:underline [&_h1]:mb-2 [&_h1]:mt-5 [&_h1]:text-base [&_h1]:font-semibold [&_h1]:text-ink [&_h2]:mb-1.5 [&_h2]:mt-5 [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:text-ink [&_h3]:mb-1 [&_h3]:mt-4 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-ink [&_hr]:my-4 [&_hr]:border-line [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_strong]:font-semibold [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-5 [&>:first-child]:mt-0">
                        <Markdown>{s.crMarkdown}</Markdown>
                    </div>
                ) : <p className="text-sm text-ink-3">Le compte rendu n&apos;est pas encore prêt.</p>}

                {s.tasks.length > 0 && (
                    <section>
                        <h3 className="mb-2 text-[13px] font-semibold text-ink">Prochaines actions</h3>
                        <ul className={cn(BOARD_CARD, "divide-y divide-line-subtle")}>
                            {s.tasks.map((t) => {
                                const Icon = t.doneAt ? Check : Circle;
                                return (
                                    <li key={t.id} className="flex items-start gap-2.5 px-3.5 py-2.5 text-sm">
                                        <Icon className={cn("mt-0.5 size-4 shrink-0", t.doneAt ? "text-success-ink" : "text-ink-4")} aria-label={t.doneAt ? "Fait" : "En cours"} />
                                        <span className={cn("min-w-0 flex-1", t.doneAt ? "text-ink-3 line-through" : "text-ink")}>{t.label}</span>
                                        {t.assignee && <span className="shrink-0 text-[13px] text-ink-3">{t.assignee}</span>}
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}
            </div>
        </Drawer>
    );
}
