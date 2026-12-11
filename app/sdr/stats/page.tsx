"use client";

// ============================================
// MES STATS — the SDR's own figures: five numbers, the rhythm, the best hours,
// callbacks held in time, no-shows, how the calls ended. Each total is read
// against the same stretch of the period before. Opened from the « Mes stats »
// card of the calling screen (S) and from Historique.
// What counts as an appel, a joint, a person, a RDV: lib/sdr-stats/rules.ts.
// ============================================

import dynamic from "next/dynamic";
import { useState } from "react";
import { Button } from "@/components/ui";
import { BOARD_CARD, BOARD_LABEL, BOARD_VALUE, DeltaChip } from "@/components/ui/board";
import { ChartCard, CHART_COLORS } from "@/components/ui/ChartCard";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useMyStats } from "@/components/sdr/home/data";
import { groupOutcomes } from "@/lib/manager-home/outcomes";
import type { HourRate, MyStats, MyStatsPeriod } from "@/lib/sdr-stats/types";
import { formatInt, formatRate } from "@/lib/stats/format";
import { pct, pointChange, relativeChange } from "@/lib/stats/metrics";
import { cn } from "@/lib/utils";

const ActivityPlot = dynamic(() => import("@/components/stats/ActivityPlot"), { ssr: false });

const NO_DATA = "Pas encore de données";
/** Below this many calls in an hour, its joined rate says nothing. */
const MIN_HOUR_CALLS = 5;

const PERIODS: { value: MyStatsPeriod; label: string; versus: string }[] = [
    // « today » is phrased with the weekday: see versusOf.
    { value: "today", label: "Aujourd'hui", versus: "au même moment la semaine dernière" },
    { value: "week", label: "Semaine", versus: "au même moment la semaine dernière" },
    { value: "month", label: "Mois", versus: "au même moment le mois dernier" },
    { value: "quarter", label: "12 semaines", versus: "sur les 12 semaines d'avant" },
];

type Metric = "calls" | "joined" | "meetings";
const METRICS: Record<Metric, { label: string; color: string }> = {
    calls: { label: "Appels", color: "var(--brand-primary-600)" },
    joined: { label: "Joints", color: "#0EA5E9" },
    meetings: { label: "RDV", color: "#10B981" },
};

const plural = (n: number, one: string, many = `${one}s`) => `${formatInt(n)} ${n > 1 ? many : one}`;

/** "mardi" from a "yyyy-MM-dd" Paris day. */
function weekdayOf(day: string): string {
    return new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", timeZone: "UTC" });
}

function versusOf(data: MyStats): string {
    if (data.period === "today") return `au même moment ${weekdayOf(data.today)} dernier`;
    return PERIODS.find((x) => x.value === data.period)!.versus;
}

function Kpi({ label, value, hint, delta, unit }: { label: string; value: string | null; hint: string; delta: number | null; unit?: "%" | "pt" }) {
    return (
        <div className={cn(BOARD_CARD, "flex min-w-0 flex-col p-4")}>
            <dt className={cn(BOARD_LABEL, "truncate")} title={label}>{label}</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
                {value === null ? (
                    <span className="text-[16px] font-medium leading-9 text-ink-3">{NO_DATA}</span>
                ) : (
                    <span className={BOARD_VALUE}>{value}</span>
                )}
                {delta !== null && <DeltaChip value={delta} unit={unit} />}
            </dd>
            <dd className="mt-1 text-[12px] leading-4 text-ink-3 tabular-nums text-pretty">{hint}</dd>
        </div>
    );
}

/** A small card: one share, its counts, and how it is counted. */
function ShareCard({ id, title, rate, counts, explain }: { id: string; title: string; rate: number | null; counts: string | null; explain: string }) {
    return (
        <section aria-labelledby={id} className={cn(BOARD_CARD, "flex min-w-0 flex-col p-4")}>
            <h2 id={id} className={BOARD_LABEL}>{title}</h2>
            {rate === null ? (
                <p className="mt-1 text-[16px] font-medium leading-8 text-ink-3">{NO_DATA}</p>
            ) : (
                <p className="mt-1 flex flex-wrap items-baseline gap-2">
                    <span className="text-[24px] font-medium leading-8 tracking-[-0.02em] text-ink tabular-nums">{formatRate(rate)}</span>
                    {counts && <span className="text-[13px] text-ink-3 tabular-nums">{counts}</span>}
                </p>
            )}
            <p className="mt-2 text-[12px] leading-4 text-ink-3 text-pretty">{explain}</p>
        </section>
    );
}

/** « Meilleures heures »: joined rate per hour of the day, as a bar list with direct labels. */
function BestHours({ hours }: { hours: HourRate[] }) {
    const rated = hours.filter((h) => h.calls >= MIN_HOUR_CALLS);
    const best = rated.length >= 2 ? rated.reduce((a, b) => (b.joined / b.calls > a.joined / a.calls ? b : a)) : null;
    return (
        <section aria-labelledby="heures-titre" className={cn(BOARD_CARD, "min-w-0 p-4")}>
            <h2 id="heures-titre" className="text-[14px] font-semibold text-ink">
                Meilleures heures pour joindre
            </h2>
            <p className="mt-0.5 text-[12px] leading-4 text-ink-3 text-pretty">
                Part des appels joints selon l&apos;heure de l&apos;appel. Moins de {MIN_HOUR_CALLS} appels dans l&apos;heure : pas assez pour conclure.
            </p>
            {hours.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-ink-3">{NO_DATA}</p>
            ) : (
                <ul className="mt-3 space-y-2">
                    {hours.map((h) => {
                        const enough = h.calls >= MIN_HOUR_CALLS;
                        const rate = enough ? pct(h.joined, h.calls) : null;
                        const isBest = best?.hour === h.hour;
                        return (
                            <li key={h.hour} className="grid grid-cols-[44px_1fr_auto] items-center gap-3 text-[13px]">
                                <span className={cn("tabular-nums", isBest ? "font-semibold text-ink" : "text-ink-2")}>{h.hour} h</span>
                                <span className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                                    {rate !== null && (
                                        <span
                                            className="block h-full rounded-full"
                                            style={{ width: `${Math.max(1, rate)}%`, background: METRICS.joined.color, opacity: isBest || !best ? 1 : 0.55 }}
                                        />
                                    )}
                                </span>
                                <span className="min-w-[132px] text-right tabular-nums">
                                    {rate !== null ? (
                                        <>
                                            <span className="font-semibold text-ink">{formatRate(rate)}</span>
                                            <span className="ml-2 text-ink-3">{plural(h.calls, "appel")}</span>
                                        </>
                                    ) : (
                                        <span className="text-ink-3">Pas assez d&apos;appels ({formatInt(h.calls)})</span>
                                    )}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

export default function SdrStatsPage() {
    const [period, setPeriod] = useState<MyStatsPeriod>("today");
    const [metric, setMetric] = useState<Metric>("calls");
    const [hover, setHover] = useState<number | null>(null);
    const { data, isError, refetch, isFetching, isPlaceholderData } = useMyStats(period);

    const header = (
        <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink">Mes stats</h1>
            <SegmentedControl
                ariaLabel="Période"
                size="sm"
                value={period}
                onChange={(v) => {
                    setHover(null);
                    setPeriod(v);
                }}
                options={PERIODS.map(({ value, label }) => ({ value, label }))}
            />
        </header>
    );

    if (!data) {
        return (
            <div className="mx-auto w-full max-w-[1080px] space-y-4">
                {header}
                {isError ? (
                    <div className={cn(BOARD_CARD, "px-6 py-12 text-center")} role="alert">
                        <p className="text-[14px] font-semibold text-ink">Vos chiffres n&apos;ont pas pu être chargés</p>
                        <p className="mt-1 text-[13px] text-ink-3">Vérifiez votre connexion, puis réessayez.</p>
                        <Button variant="secondary" className="mt-4" onClick={() => refetch()} disabled={isFetching}>
                            Réessayer
                        </Button>
                    </div>
                ) : (
                    <div className="space-y-4" role="status" aria-label="Chargement de vos chiffres">
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                            {[0, 1, 2, 3, 4].map((i) => (
                                <div key={i} className={cn(BOARD_CARD, "h-[112px] animate-pulse motion-reduce:animate-none")} />
                            ))}
                        </div>
                        <div className={cn(BOARD_CARD, "h-[340px] animate-pulse motion-reduce:animate-none")} />
                    </div>
                )}
            </div>
        );
    }

    const { current: c, previous: p } = data;
    // While a new period loads, the figures on screen are still the former one's.
    const versus = versusOf(data);
    const hourly = data.granularity === "hour";
    const reach = pct(c.joined, c.calls);
    // People over people: of the people reached, how many have a RDV.
    const conversion = pct(c.peopleToMeeting, c.peopleJoined);
    const m = METRICS[metric];
    const points = data.series.map((s, i) => ({
        label: s.label,
        value: s[metric],
        prev: data.previousSeries[i]?.[metric] ?? null,
        prevLabel: data.previousSeries[i]?.label ?? null,
    }));
    const point = hover === null ? null : points[hover] ?? null;
    const pointPrevious = point?.prevLabel ? (hourly ? `à ${point.prevLabel} ${weekdayOf(data.today)} dernier` : `le ${point.prevLabel}`) : undefined;
    const { slices, total } = groupOutcomes(data.byResult);
    const onTime = pct(data.callbacks.onTime, data.callbacks.judged);
    const noShow = pct(data.noShows.noShow, data.noShows.withFeedback);

    return (
        <div className="mx-auto w-full max-w-[1080px] space-y-4">
            {header}
            <div className={cn("space-y-4 transition-opacity duration-150", isPlaceholderData && "opacity-60")} aria-busy={isPlaceholderData || undefined}>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    <Kpi label="Appels" value={formatInt(c.calls)} delta={relativeChange(c.calls, p.calls)} hint={`${formatInt(p.calls)} ${versus}`} />
                    <Kpi label="Joints" value={formatInt(c.joined)} delta={relativeChange(c.joined, p.joined)} hint={reach === null ? "Aucun appel noté" : `${formatRate(reach)} des appels`} />
                    <Kpi
                        label="Personnes jointes"
                        value={formatInt(c.peopleJoined)}
                        delta={relativeChange(c.peopleJoined, p.peopleJoined)}
                        hint="Chaque contact compte une fois, même joint plusieurs fois"
                    />
                    <Kpi label="RDV pris" value={formatInt(c.meetings)} delta={relativeChange(c.meetings, p.meetings)} hint="Tous canaux, annulés et refusés non comptés" />
                    <Kpi
                        label="Personnes jointes passées en RDV"
                        value={conversion === null ? null : formatRate(conversion)}
                        delta={pointChange(conversion, pct(p.peopleToMeeting, p.peopleJoined))}
                        unit="pt"
                        hint={c.peopleJoined > 0 ? `${formatInt(c.peopleToMeeting)} sur ${plural(c.peopleJoined, "personne jointe", "personnes jointes")}` : "Aucune personne jointe sur la période"}
                    />
                </dl>

                <ChartCard
                    title={m.label}
                    total={c[metric]}
                    previous={p[metric]}
                    previousLabel={versus}
                    focus={point ? { label: point.label, value: point.value, previous: point.prev, previousLabel: pointPrevious } : null}
                    legend={[
                        { label: m.label, color: m.color },
                        { label: "Période précédente", color: CHART_COLORS.previous, dashed: true },
                    ]}
                    action={
                        <SegmentedControl
                            ariaLabel="Chiffre affiché"
                            size="sm"
                            value={metric}
                            onChange={setMetric}
                            options={(Object.keys(METRICS) as Metric[]).map((k) => ({ value: k, label: METRICS[k].label }))}
                        />
                    }
                    height={220}
                >
                    <div
                        className="h-full w-full"
                        role="img"
                        aria-label={`${m.label} par ${hourly ? "heure" : data.period === "quarter" ? "semaine" : "jour"}, période précédente en pointillés`}
                    >
                        <ActivityPlot data={points} metric={m} onHover={setHover} />
                    </div>
                </ChartCard>

                <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                    <BestHours hours={data.hours} />
                    <div className="grid content-start gap-4">
                        <ShareCard
                            id="rappels-titre"
                            title="Rappels tenus à l'heure"
                            rate={onTime}
                            counts={data.callbacks.judged > 0 ? `${formatInt(data.callbacks.onTime)} sur ${plural(data.callbacks.judged, "rappel")}` : null}
                            explain="Rappels posés sur la période et arrivés à échéance : tenu quand l'action suivante sur le contact arrive au plus 30 minutes après l'heure prévue."
                        />
                        <ShareCard
                            id="absents-titre"
                            title="Absents au RDV"
                            rate={noShow}
                            counts={data.noShows.withFeedback > 0 ? `${formatInt(data.noShows.noShow)} sur ${plural(data.noShows.withFeedback, "RDV", "RDV")}` : null}
                            explain="RDV prévus sur la période qui ont un retour : part de ceux où le prospect ne s'est pas présenté."
                        />
                    </div>
                </div>

                <section aria-labelledby="resultats-titre" className={cn(BOARD_CARD, "p-4")}>
                    <h2 id="resultats-titre" className="text-[14px] font-semibold text-ink">
                        Comment vos appels se terminent
                    </h2>
                    {total === 0 ? (
                        <p className="py-8 text-center text-[13px] text-ink-3">Aucun appel noté sur la période.</p>
                    ) : (
                        <ul className="mt-3 space-y-3">
                            {slices.map((s) => (
                                <li key={s.key} className="grid grid-cols-[minmax(0,180px)_1fr_auto] items-center gap-3 text-[13px]">
                                    <span className="truncate text-ink-2">{s.label}</span>
                                    <span className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                                        <span className="block h-full rounded-full" style={{ width: `${Math.max(1, (s.count / total) * 100)}%`, background: s.color }} />
                                    </span>
                                    <span className="min-w-[76px] text-right tabular-nums">
                                        <span className="font-semibold text-ink">{formatInt(s.count)}</span>
                                        <span className="ml-2 text-ink-3">{s.pct} %</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <p className="px-1 text-[12px] text-ink-3 text-pretty">
                    Un appel compte ici dès que son résultat est noté. Les fiches classées sans appel (Hors cible en masse, RDV importés) ne comptent pas.
                    L&apos;objectif du jour compte aussi les numéros composés sans résultat.
                </p>
            </div>
        </div>
    );
}
