"use client";

// Client portal, « Rapports »: pick a period, read the figures, download the PDF.
// The months since the start are listed under it; the other ways to send a report
// (link, text, print) are in the menu next to the download button.

import { useMemo, useState, type MouseEvent } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, Copy, Download, Eye, Link2, MoreHorizontal, Printer } from "@/components/icons";
import { Badge, Button, ContextMenu, EmptyState, IconButton, PageHeader, SegmentedControl, Select, Skeleton, Switch, useContextMenu, useToast } from "@/components/ui";
import { BOARD_CARD, BOARD_TILE, DeltaChip } from "@/components/ui/board";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { SessionList, type ClientSession } from "@/components/client/reports/SessionList";
import { useBrand } from "@/lib/brand/client";
import { createShareLink, decimal, downloadReport, monthLabel, monthRange, PRESETS, presetRange, reportQuery, summaryText, todayInParis, type Preset, type Range } from "@/lib/client-portal/reports";
import type { ReportData, ReportingOverview } from "@/lib/reporting/types";
import { cn } from "@/lib/utils";

const CACHE = { gcTime: 30 * 60_000, retry: 1 } as const;
const n = (value: number) => value.toLocaleString("fr-FR");

async function getData<T>(url: string, signal: AbortSignal): Promise<T> {
    const res = await fetch(url, { signal });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
    return json.data as T;
}

export default function ClientPortalReportsPage() {
    const [tab, setTab] = useState<"report" | "sessions">("report");
    const overview = useQuery({ ...CACHE, queryKey: ["client", "reports", "overview"], queryFn: ({ signal }) => getData<ReportingOverview>("/api/client/reporting/monthly-summary", signal) });
    const sessions = useQuery({ ...CACHE, queryKey: ["client", "sessions"], queryFn: ({ signal }) => getData<ClientSession[]>("/api/client/sessions", signal) });
    const hasSessions = (sessions.data?.length ?? 0) > 0;

    const tabs = hasSessions && (
        <SegmentedControl sliding ariaLabel="Type de document" value={tab} onChange={setTab} options={[{ value: "report", label: "Résultats" }, { value: "sessions", label: "Comptes rendus", count: sessions.data?.length }]} />
    );

    if (tab === "sessions" && sessions.data) {
        return (
            <Page>
                <PageHeader title="Rapports" subtitle="Les comptes rendus de vos points avec l'équipe." className="mb-0" />
                {tabs}
                <SessionList sessions={sessions.data} />
            </Page>
        );
    }
    if (overview.data?.missions.length === 0) {
        return (
            <Page>
                <PageHeader title="Rapports" className="mb-0" />
                {tabs}
                <EmptyState icon={BarChart3} title="Pas encore de rapport" description="Vos résultats s'afficheront ici dès le lancement de votre campagne." />
            </Page>
        );
    }
    return <Page><Report overview={overview.data} failed={overview.isError} onRetry={() => void overview.refetch()} tabs={tabs} /></Page>;
}

const Page = ({ children }: { children: React.ReactNode }) => <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10">{children}</div>;

function Report({ overview, failed, onRetry, tabs }: { overview?: ReportingOverview; failed: boolean; onRetry: () => void; tabs: React.ReactNode }) {
    const brand = useBrand();
    const toast = useToast();
    const menu = useContextMenu();
    const [today] = useState(todayInParis);
    /** A preset, or the two days the client chose. */
    const [period, setPeriod] = useState<Preset | Range>("this_month");
    const [missionId, setMissionId] = useState("");
    const [compare, setCompare] = useState(true);
    const [downloading, setDownloading] = useState<string | null>(null);

    const range = typeof period === "string" ? presetRange(period, today, overview?.launchDate ?? null) : period;
    const search = reportQuery(range, missionId, compare);
    const report = useQuery({
        ...CACHE,
        queryKey: ["client", "reports", search],
        queryFn: ({ signal }) => getData<ReportData>(`/api/client/reporting/data?${search}`, signal),
        // The figures stay in place while the new ones load.
        placeholderData: keepPreviousData,
    });
    const data = report.data;
    const loadingNext = report.isPlaceholderData;

    const download = async (r: Range) => {
        setDownloading(r.from);
        try {
            await downloadReport(r, missionId, compare);
            toast.success("Rapport téléchargé");
        } catch {
            toast.error("Le PDF n'a pas pu être créé", "Réessayez dans un instant.");
        } finally {
            setDownloading(null);
        }
    };
    const share = async (r: Range) => {
        try {
            await navigator.clipboard.writeText(await createShareLink(r, missionId));
            toast.success("Lien copié", "Il s'ouvre sans mot de passe pendant 30 jours.");
        } catch {
            toast.error("Le lien n'a pas pu être copié", "Réessayez dans un instant.");
        }
    };
    const copySummary = async (d: ReportData) => {
        try {
            await navigator.clipboard.writeText(summaryText(d, compare, brand));
            toast.success("Résumé copié", "Collez-le dans un email.");
        } catch {
            toast.error("Le résumé n'a pas pu être copié");
        }
    };
    const showMonth = (key: string) => {
        setPeriod(monthRange(key, today));
        window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };

    const target = menu.contextData as { range: Range; month?: string } | null;
    const icon = "size-4 shrink-0 text-ink-3";
    const items = !target ? [] : [
        ...(target.month ? [{ label: "Voir les résultats", icon: <Eye className={icon} aria-hidden />, onClick: () => showMonth(target.month as string) }] : []),
        ...(target.month ? [{ label: "Télécharger le PDF", icon: <Download className={icon} aria-hidden />, onClick: () => void download(target.range) }] : []),
        { label: "Copier un lien de partage", description: "Valable 30 jours, sans mot de passe", icon: <Link2 className={icon} aria-hidden />, onClick: () => void share(target.range) },
        ...(!target.month ? [
            { label: "Copier le résumé", description: "Prêt à coller dans un email", icon: <Copy className={icon} aria-hidden />, disabled: !data || loadingNext, onClick: () => { if (data) void copySummary(data); } },
            { label: "Version imprimable", icon: <Printer className={icon} aria-hidden />, onClick: () => { window.open(`/client/portal/reporting/export?${search}`, "_blank", "noopener,noreferrer"); } },
        ] : []),
    ];

    return (
        <>
            <PageHeader
                title="Rapports"
                subtitle="Vos résultats sur la période de votre choix."
                actions={
                    <div className="flex gap-2">
                        <Button size="sm" leftIcon={<Download className="size-4" aria-hidden />} isLoading={downloading === range.from} onClick={() => void download(range)}>Télécharger le PDF</Button>
                        <IconButton icon={MoreHorizontal} label="Partager le rapport autrement" size="sm" variant="outline" aria-haspopup="menu" onClick={(e: MouseEvent) => menu.handleContextMenu(e, { range })} />
                    </div>
                }
                className="mb-0"
            />
            {tabs}

            <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="-mx-1 max-w-full overflow-x-auto px-1 py-0.5">
                    <SegmentedControl<Preset | "custom">
                        sliding
                        ariaLabel="Période"
                        value={typeof period === "string" ? period : "custom"}
                        onChange={(v) => { if (v !== "custom") setPeriod(v); }}
                        options={PRESETS}
                    />
                </div>
                <DateRangePicker ariaLabel="Choisir les dates" from={range.from} to={range.to} max={today.toISODate() ?? undefined} onChange={(from, to) => { if (from && to) setPeriod({ from, to }); }} />
                {(overview?.missions.length ?? 0) > 1 && (
                    <Select className="lg:w-56" value={missionId} onChange={setMissionId} options={[{ value: "", label: "Toutes les missions" }, ...(overview?.missions ?? []).map((m) => ({ value: m.id, label: m.isActive ? m.name : `${m.name} (terminée)` }))]} />
                )}
                <Switch size="sm" className="lg:ml-auto" checked={compare} onChange={setCompare} label="Comparer à la période d'avant" />
            </div>

            {report.isError && !data ? (
                <EmptyState icon={AlertTriangle} title="Les résultats n'ont pas pu être chargés" description={report.error.message} action={<Button onClick={() => void report.refetch()}>Réessayer</Button>} />
            ) : !data ? (
                <Skeleton className="h-[212px] rounded-2xl" />
            ) : <Figures data={data} compare={compare} stale={loadingNext} />}

            <Months overview={overview} failed={failed} onRetry={onRetry} today={today} busy={downloading} onShow={showMonth} onMenu={(e, month) => menu.handleContextMenu(e, { range: monthRange(month, today), month })} />

            {target && <ContextMenu label={target.month ? monthLabel(target.month) : "Partager le rapport"} items={items} position={menu.position} onClose={menu.close} />}
        </>
    );
}

function Figures({ data, compare, stale }: { data: ReportData; compare: boolean; stale: boolean }) {
    const [contacts, qualified, meetings, conversion] = data.deltas ?? [];
    const delta = (value: number | null | undefined, unit?: "pt") => compare && value !== null && value !== undefined && <DeltaChip value={value} unit={unit} />;
    const rest = [
        { label: "Taux de rendez-vous", value: `${decimal(data.conversionRate)} %`, chip: delta(conversion, "pt"), hint: "Des contacts touchés ont pris rendez-vous" },
        { label: "Contacts touchés", value: n(data.contactsReached), chip: delta(contacts), hint: "Personnes et entreprises" },
        { label: "Contacts intéressés", value: n(data.qualifiedLeads), chip: delta(qualified), hint: "Intérêt, rappel ou rendez-vous" },
        { label: "Opportunités", value: n(data.opportunities), chip: null, hint: "Repérées sur la période" },
    ];
    return (
        <section aria-label="Résultats" aria-busy={stale} className={cn(BOARD_CARD, "animate-ds-enter p-5 transition-opacity duration-200", stale && "opacity-60")}>
            <p className="text-[13px] text-ink-3">{[data.missionLabel, data.periodLabel].filter(Boolean).join(", ")}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-4xl font-semibold tracking-tight tabular-nums text-ink">{n(data.meetingsBooked)}</span>
                <span className="text-base text-ink-2">rendez-vous obtenu{data.meetingsBooked > 1 ? "s" : ""}</span>
                {delta(meetings)}
            </p>
            <dl className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {rest.map((f) => (
                    <div key={f.label} className={cn(BOARD_TILE, "px-3.5 py-3")}>
                        <dt className="text-[13px] text-ink-2">{f.label}</dt>
                        <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-xl font-semibold tabular-nums text-ink">{f.value}{f.chip}</dd>
                        <dd className="text-xs text-ink-3">{f.hint}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

function Months({ overview, failed, onRetry, today, busy, onShow, onMenu }: {
    overview?: ReportingOverview;
    failed: boolean;
    onRetry: () => void;
    today: ReturnType<typeof todayInParis>;
    busy: string | null;
    onShow: (month: string) => void;
    onMenu: (e: MouseEvent, month: string) => void;
}) {
    const months = useMemo(() => [...(overview?.months ?? [])].reverse(), [overview]);
    const max = Math.max(1, ...months.map((m) => m.meetings));
    const best = months.length > 1 ? months.reduce((b, m) => (m.meetings > b.meetings ? m : b)) : null;
    const current = today.toFormat("yyyy-MM");
    const total = months.reduce((sum, m) => sum + m.meetings, 0);

    if (overview && months.length === 0) return null;
    return (
        <section aria-labelledby="report-months" className={cn(BOARD_CARD, "overflow-hidden")}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pb-3 pt-4">
                <h2 id="report-months" className="text-base font-semibold text-ink">Mois par mois</h2>
                {overview && <p className="text-[13px] tabular-nums text-ink-3">{n(total)} rendez-vous depuis le début</p>}
            </div>
            {!overview ? (
                failed
                    ? <EmptyState variant="inline" icon={AlertTriangle} title="Les mois précédents n'ont pas pu être chargés" action={<Button variant="secondary" size="sm" onClick={onRetry}>Réessayer</Button>} />
                    : <div aria-busy="true" className="space-y-2 px-5 pb-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-9" />)}</div>
            ) : (
                <table className="bui-table w-full text-sm">
                    <thead>
                        <tr className="text-left text-[13px] text-ink-3">
                            <th scope="col" className="py-2 pl-5 pr-3 font-medium">Mois</th>
                            <th scope="col" className="w-2/5 px-3 py-2 font-medium">Rendez-vous</th>
                            <th scope="col" className="px-3 py-2 text-right font-medium max-md:hidden">Appels</th>
                            <th scope="col" className="px-3 py-2 text-right font-medium max-md:hidden">Contacts touchés</th>
                            <th scope="col" className="w-14 py-2 pr-4"><span className="sr-only">Actions</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {months.map((m) => (
                            <tr key={m.key} onContextMenu={(e) => onMenu(e, m.key)} className="border-t border-line-subtle transition-colors duration-150 hover:bg-surface-2">
                                <th scope="row" className="py-2 pl-5 pr-3 text-left font-medium text-ink">
                                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <button type="button" onClick={() => onShow(m.key)} className="rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus">{monthLabel(m.key)}</button>
                                        {m.key === current ? <Badge>En cours</Badge> : best && best.meetings > 0 && m.key === best.key && <Badge variant="success">Meilleur mois</Badge>}
                                    </span>
                                </th>
                                <td className="px-3 py-2">
                                    <span className="flex items-center gap-3">
                                        <span className="w-7 shrink-0 text-right font-semibold tabular-nums text-ink">{n(m.meetings)}</span>
                                        <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3"><span className="block h-full rounded-full bg-primary" style={{ width: `${(m.meetings / max) * 100}%` }} /></span>
                                    </span>
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums text-ink-2 max-md:hidden">{n(m.calls)}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-ink-2 max-md:hidden">{n(m.contactsTouched)}</td>
                                <td className="py-1.5 pr-4 text-right">
                                    <IconButton icon={MoreHorizontal} label={`Rapport de ${monthLabel(m.key)}`} size="sm" aria-haspopup="menu" disabled={busy === `${m.key}-01`} onClick={(e: MouseEvent) => onMenu(e, m.key)} />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </section>
    );
}
