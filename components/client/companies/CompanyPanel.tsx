"use client";

// One company, docked beside the list so the client can go through several
// without closing anything. Its history loads on its own.

import { useState, type ReactNode } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp, Copy, Link2, Mail, Phone } from "@/components/icons";
import { Button, Callout, Drawer, IconButton, Skeleton } from "@/components/ui";
import { BOARD_CARD, BOARD_TILE } from "@/components/ui/board";
import { ago, contactName, dateTime, dayMonth, EXCLUDED_COLOR, fullDate, STAGE_COLOR, statusColor, statusLabel, time } from "@/lib/client-portal/companies";
import { STAGE_RANK, type PortalCompany, type PortalCompanyTimelineResponse, type PortalExclusion, type PortalTreatment } from "@/lib/prospection-export/portal-types";
import { cn } from "@/lib/utils";

const CHANNEL = {
    CALL: { label: "Appel", icon: Phone },
    EMAIL: { label: "Email", icon: Mail },
    LINKEDIN: { label: "LinkedIn", icon: Link2 },
} as const;

const historyQuery = (companyId: string) => ({
    queryKey: ["client", "company-history", companyId],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<PortalCompanyTimelineResponse> => {
        const res = await fetch(`/api/client/database/${encodeURIComponent(companyId)}`, { signal });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error ?? "Historique indisponible");
        return json.data;
    },
    staleTime: 60_000,
});

/** Loads the history while the pointer rests on a row, so the panel opens full. */
export const prefetchHistory = (client: QueryClient, companyId: string) => void client.prefetchQuery(historyQuery(companyId));

export const StageDot = ({ color, className }: { color: string; className?: string }) => <span aria-hidden className={cn("size-2 shrink-0 rounded-full", className)} style={{ background: color }} />;

export function CompanyPanel({ company: c, exclusion, commercials, position, total, nowMs, onPrevious, onNext, onClose }: {
    company: PortalCompany;
    exclusion?: PortalExclusion;
    commercials: string[];
    position: number;
    total: number;
    nowMs: number;
    onPrevious?: () => void;
    onNext?: () => void;
    onClose: () => void;
}) {
    const about = [c.industry, c.size, c.country].filter(Boolean).join(", ");
    return (
        <Drawer
            isOpen
            docked
            onClose={onClose}
            ariaLabel={c.name}
            title={<p className="py-1 text-[13px] tabular-nums text-ink-3">{position > 0 ? `${position.toLocaleString("fr-FR")} sur ${total.toLocaleString("fr-FR")}` : "Fiche entreprise"}</p>}
            headerActions={
                <div className="flex gap-0.5">
                    <IconButton icon={ChevronUp} label="Entreprise précédente" size="sm" disabled={!onPrevious} onClick={onPrevious} />
                    <IconButton icon={ChevronDown} label="Entreprise suivante" size="sm" disabled={!onNext} onClick={onNext} />
                </div>
            }
            bodyClassName="p-5"
        >
            {/* A new key per company: the content comes in, the panel stays still. */}
            <div key={c.id} className="space-y-6 duration-200 animate-in fade-in">
                <div>
                    <h2 className="break-words text-xl font-semibold tracking-tight text-ink">{c.name}</h2>
                    {about && <p className="mt-0.5 text-[13px] text-ink-3">{about}</p>}
                    <p className="mt-2 flex items-center gap-2 text-sm font-medium text-ink"><StageDot color={statusColor(c)} />{statusLabel(c)}</p>
                </div>

                {c.excludedAt && (
                    <Callout tone="danger" title="L'équipe ne contacte plus cette entreprise">
                        {[exclusion?.reason, exclusion?.expiresAt ? `Jusqu'au ${fullDate(exclusion.expiresAt)}` : null].filter(Boolean).join(". ") || "À votre demande."}
                    </Callout>
                )}

                <Figures treatment={c.treatment} nowMs={nowMs} />
                <Contacts company={c} nowMs={nowMs} />
                <History companyId={c.id} nowMs={nowMs} />

                <Part title="Informations">
                    <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-y-2 text-[13px]">
                        <Info label="Téléphone">{c.phone && <a className="text-primary-700 hover:underline" href={`tel:${c.phone}`}>{c.phone}</a>}</Info>
                        <Info label="Site web">
                            {c.website && <a className="break-all text-primary-700 hover:underline" href={/^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noopener noreferrer">{c.website.replace(/^https?:\/\//i, "").replace(/\/$/, "")}</a>}
                        </Info>
                        <Info label="Commercial">{commercials.join(", ")}</Info>
                        <Info label="Liste">{c.listName}</Info>
                    </dl>
                </Part>
            </div>
        </Drawer>
    );
}

function Figures({ treatment: t, nowMs }: { treatment: PortalTreatment; nowMs: number }) {
    const next = t.meetingAt
        ? [dayMonth(t.meetingAt), `Rendez-vous à ${time(t.meetingAt)}`]
        : t.meetingBooked ? ["RDV obtenu", "Date à confirmer"]
        : t.nextCallbackAt ? [dayMonth(t.nextCallbackAt), "Rappel prévu"]
        : ["Aucune", "Rien de planifié"];
    const figures = [
        ["Tentatives", String(t.actionCount), t.callCount === 0 ? "Aucun appel" : `Dont ${t.callCount} appel${t.callCount > 1 ? "s" : ""}`],
        ["Dernier contact", t.lastActionAt ? ago(t.lastActionAt, nowMs) : "Jamais", t.lastActionAt ? fullDate(t.lastActionAt) : "Pas encore contactée"],
        ["Prochaine étape", ...next],
    ];
    return (
        <dl className="grid gap-2 sm:grid-cols-3">
            {figures.map(([label, value, sub]) => (
                <div key={label} className={cn(BOARD_TILE, "px-3 py-2.5")}>
                    <dt className="text-xs text-ink-3">{label}</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{value}</dd>
                    <dd className="text-xs text-ink-3">{sub}</dd>
                </div>
            ))}
        </dl>
    );
}

function Contacts({ company, nowMs }: { company: PortalCompany; nowMs: number }) {
    // The most advanced contact first.
    const contacts = [...company.contacts].sort((a, b) =>
        STAGE_RANK[b.treatment.stage] - STAGE_RANK[a.treatment.stage] || (b.treatment.lastActionAt ?? "").localeCompare(a.treatment.lastActionAt ?? ""));
    return (
        <Part title="Contacts" count={contacts.length}>
            {contacts.length === 0 ? (
                <p className="text-[13px] text-ink-3">Pas de nom pour l&apos;instant : l&apos;équipe passe par le standard.</p>
            ) : (
                <ul className={cn(BOARD_CARD, "divide-y divide-line-subtle")}>
                    {contacts.map((ct) => (
                        <li key={ct.id} className="px-3.5 py-3">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-medium text-ink">{contactName(ct)}</p>
                                    {ct.title && <p className="truncate text-[13px] text-ink-3">{ct.title}</p>}
                                </div>
                                <div className="max-w-[45%] shrink-0 text-right">
                                    <p className="flex items-center justify-end gap-1.5 text-[13px] text-ink-2">
                                        <StageDot color={ct.excludedAt ? EXCLUDED_COLOR : STAGE_COLOR[ct.treatment.stage]} />
                                        <span className="truncate">{ct.excludedAt ? "Ne pas contacter" : ct.treatment.lastResultLabel}</span>
                                    </p>
                                    {ct.treatment.lastActionAt && <p className="text-xs text-ink-3">{ago(ct.treatment.lastActionAt, nowMs)}</p>}
                                </div>
                            </div>
                            {(ct.email || ct.phone) && (
                                <div className="mt-1.5 space-y-0.5">
                                    {ct.phone && <CopyLine value={ct.phone} href={`tel:${ct.phone}`} icon={Phone} />}
                                    {ct.email && <CopyLine value={ct.email} href={`mailto:${ct.email}`} icon={Mail} />}
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </Part>
    );
}

function CopyLine({ value, href, icon: Icon }: { value: string; href: string; icon: typeof Phone }) {
    const [copied, setCopied] = useState(false);
    const copy = () => void navigator.clipboard?.writeText(value).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1400);
    });
    return (
        <p className="flex items-center gap-1 text-[13px]">
            <a href={href} className="inline-flex min-w-0 items-center gap-1.5 text-primary-700 hover:underline"><Icon className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{value}</span></a>
            <IconButton icon={copied ? Check : Copy} label={copied ? "Copié" : `Copier ${value}`} size="sm" onClick={copy} className={copied ? "text-success-ink" : undefined} />
        </p>
    );
}

function History({ companyId, nowMs }: { companyId: string; nowMs: number }) {
    const { data, isError, refetch } = useQuery({ ...historyQuery(companyId), retry: 1 });
    return (
        <Part title="Historique" count={data?.timeline.length}>
            {isError ? (
                <div className="flex items-center justify-between gap-3 text-[13px] text-ink-2">L&apos;historique n&apos;a pas pu être chargé.<Button variant="secondary" size="sm" onClick={() => void refetch()}>Réessayer</Button></div>
            ) : !data ? (
                <div aria-busy="true" className="space-y-2.5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-9" />)}</div>
            ) : data.timeline.length === 0 ? (
                <p className="text-[13px] text-ink-3">Rien pour l&apos;instant : cette entreprise attend son premier contact.</p>
            ) : (
                <>
                    <ol>
                        {data.timeline.map((e, i) => {
                            const channel = CHANNEL[e.channel];
                            return (
                                <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
                                    {i < data.timeline.length - 1 && <span aria-hidden className="absolute bottom-0 left-[3.5px] top-3.5 w-px bg-line" />}
                                    <StageDot color={STAGE_COLOR[e.stage]} className="relative mt-1.5" />
                                    <div className="min-w-0 flex-1">
                                        <p className="flex items-baseline justify-between gap-3">
                                            <span className="text-sm font-medium text-ink">{e.label}</span>
                                            <time className="shrink-0 text-xs text-ink-3" dateTime={e.at} title={dateTime(e.at)}>{ago(e.at, nowMs)}</time>
                                        </p>
                                        <p className="flex items-center gap-1.5 text-[13px] text-ink-3"><channel.icon className="size-3.5 shrink-0" aria-hidden />{e.contactName ? `${channel.label} à ${e.contactName}` : channel.label}</p>
                                        {e.scheduledAt && <p className="text-[13px] text-ink-2">{e.stage === "meeting" ? "Rendez-vous" : "Rappel"} prévu le {dateTime(e.scheduledAt)}</p>}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                    {data.truncated && <p className="mt-3 text-xs text-ink-3">Seules les 200 dernières actions sont affichées.</p>}
                </>
            )}
        </Part>
    );
}

function Part({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
    return (
        <section>
            <h3 className="mb-2 flex items-baseline gap-2 text-[13px] font-semibold text-ink">{title}{count ? <span className="font-normal tabular-nums text-ink-3">{count}</span> : null}</h3>
            {children}
        </section>
    );
}

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
    <>
        <dt className="text-ink-3">{label}</dt>
        <dd className="min-w-0 text-ink">{children || <span className="text-ink-3">Non renseigné</span>}</dd>
    </>
);
