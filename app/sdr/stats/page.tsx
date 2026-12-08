"use client";

// ============================================
// MES STATS — the SDR's own figures: four numbers, the rhythm, how the calls ended.
// Each is read against the same stretch of the period before. Opened from the
// « Mes stats » card of the calling screen (S) and from Historique.
// ============================================

import dynamic from "next/dynamic";
import { useState } from "react";
import { Button } from "@/components/ui";
import { BOARD_CARD, BOARD_LABEL, BOARD_VALUE, DeltaChip } from "@/components/ui/board";
import { ChartCard } from "@/components/ui/ChartCard";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useMyStats } from "@/components/sdr/home/data";
import { groupOutcomes } from "@/lib/manager-home/outcomes";
import type { MyStatsPeriod } from "@/lib/sdr-stats/types";
import { formatInt, formatRate } from "@/lib/stats/format";
import { pct, pointChange, relativeChange } from "@/lib/stats/metrics";
import { cn } from "@/lib/utils";

const ActivityPlot = dynamic(() => import("@/components/stats/ActivityPlot"), { ssr: false });

const PERIODS: { value: MyStatsPeriod; label: string; versus: string }[] = [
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

function Kpi({ label, value, hint, delta, unit }: { label: string; value: string; hint: string; delta: number | null; unit?: "%" | "pt" }) {
    return (
        <div className={cn(BOARD_CARD, "flex min-w-0 flex-col p-4")}>
            <dt className={cn(BOARD_LABEL, "truncate")}>{label}</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
                <span className={BOARD_VALUE}>{value}</span>
                {delta !== null && <DeltaChip value={delta} unit={unit} />}
            </dd>
            <dd className="mt-1 text-[12px] leading-4 text-ink-3 tabular-nums">{hint}</dd>
        </div>
    );
}

export default function SdrStatsPage() {
    const [period, setPeriod] = useState<MyStatsPeriod>("week");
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
                        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                            {[0, 1, 2, 3].map((i) => (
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
    const versus = PERIODS.find((x) => x.value === data.period)!.versus;
    const reach = pct(c.joined, c.calls);
    const conversion = pct(c.meetings, c.joined);
    const m = METRICS[metric];
    const points = data.series.map((s, i) => ({
        label: s.label,
        value: s[metric],
        prev: data.previousSeries[i]?.[metric] ?? null,
        prevLabel: data.previousSeries[i]?.label ?? null,
    }));
    const point = hover === null ? null : points[hover] ?? null;
    const { slices, total } = groupOutcomes(data.byResult);

    return (
        <div className="mx-auto w-full max-w-[1080px] space-y-4">
            {header}
            <div className={cn("space-y-4 transition-opacity duration-150", isPlaceholderData && "opacity-60")} aria-busy={isPlaceholderData || undefined}>
                <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <Kpi label="Appels" value={formatInt(c.calls)} delta={relativeChange(c.calls, p.calls)} hint={`${formatInt(p.calls)} ${versus}`} />
                    <Kpi label="Joints" value={formatInt(c.joined)} delta={relativeChange(c.joined, p.joined)} hint={reach === null ? "Aucun appel noté" : `${formatRate(reach)} des appels`} />
                    <Kpi label="RDV pris" value={formatInt(c.meetings)} delta={relativeChange(c.meetings, p.meetings)} hint="Annulés non comptés" />
                    <Kpi
                        label="Joints transformés en RDV"
                        value={conversion === null ? "0 %" : formatRate(conversion)}
                        delta={pointChange(conversion, pct(p.meetings, p.joined))}
                        unit="pt"
                        hint={c.meetings > 0 ? `1 RDV tous les ${formatInt(Math.round(c.calls / c.meetings))} appels` : "Pas encore de RDV sur la période"}
                    />
                </dl>

                <ChartCard
                    title={m.label}
                    total={c[metric]}
                    previous={p[metric]}
                    previousLabel={versus}
                    focus={point ? { label: point.label, value: point.value, previous: point.prev, previousLabel: point.prevLabel ? `le ${point.prevLabel}` : undefined } : null}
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
                    <div className="h-full w-full" role="img" aria-label={`${m.label} par ${data.period === "quarter" ? "semaine" : "jour"}, période précédente en pointillés`}>
                        <ActivityPlot data={points} metric={m} onHover={setHover} />
                    </div>
                </ChartCard>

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
                    Un appel compte ici dès que son résultat est noté. L&apos;objectif du jour compte aussi les numéros composés sans résultat.
                </p>
            </div>
        </div>
    );
}
