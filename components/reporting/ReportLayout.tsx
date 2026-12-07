"use client";

import { useMemo } from "react";
import {
    XAxis,
    YAxis,
    Tooltip,
    ResponsiveContainer,
    Area,
    AreaChart,
} from "recharts";
import type { ReportData } from "@/lib/reporting/types";
import { cn } from "@/lib/utils";
import { BOARD_CARD, BOARD_LABEL, BOARD_VALUE, DeltaChip } from "@/components/ui/board";
import { ChartCard, ChartTooltip, CHART_AXIS, CHART_COLORS, CHART_CURSOR } from "@/components/ui/ChartCard";
import { useBrand } from "@/lib/brand/client";

function formatDelta(d: number): string {
    const sign = d >= 0 ? "+" : "";
    return `${sign}${d}%`;
}

interface ReportLayoutProps {
    data: ReportData;
    /** Print mode: no max-width, tighter spacing, hide non-essential UI */
    printMode?: boolean;
    className?: string;
}

export function ReportLayout({ data: d, printMode, className }: ReportLayoutProps) {
    const brand = useBrand();
    const chartData = useMemo(
        () =>
            d.meetingsByPeriod.slice(0, 12).map((p) => ({
                name: p.label,
                count: p.count,
            })),
        [d.meetingsByPeriod]
    );
    const cardDeltas = d.deltas ?? [null, null, null, null];

    return (
        <article
            className={cn(
                "bg-white text-ink antialiased",
                !printMode && "max-w-3xl mx-auto rounded-2xl border border-line shadow-sm overflow-hidden",
                className
            )}
        >
            <div className={cn("px-10", printMode ? "py-8" : "py-12")}>
                {/* Hero */}
                <section className={cn(printMode ? "mb-10" : "mb-14")}>
                    <p className="text-xs font-medium tracking-widest text-ink-3 uppercase mb-2">
                        {d.periodLabel.toUpperCase()}
                    </p>
                    <h1 className="text-2xl md:text-3xl font-bold text-ink tracking-tight mb-1">
                        {d.missionLabel}
                    </h1>
                    <p className="text-sm text-ink-3 mb-8">
                        {d.clientName} · Généré le {d.generatedDate}
                    </p>
                    <div className="relative rounded-2xl bg-inverse px-8 py-10">
                        <div className="relative text-center">
                            <p className="text-5xl md:text-6xl font-bold text-white tabular-nums">
                                {d.meetingsBooked}
                            </p>
                            <p className="text-lg font-medium text-white/80 mt-1">RDV planifiés</p>
                            {d.meetingsDelta != null && (
                                <p className="text-sm mt-2 text-success font-medium">
                                    {formatDelta(d.meetingsDelta)} vs période précédente
                                </p>
                            )}
                        </div>
                    </div>
                </section>

                {/* KPI Grid */}
                <section className={cn(printMode ? "mb-10" : "mb-14")}>
                    <h2 className="text-xs font-semibold tracking-widest text-ink-3 uppercase mb-6">
                        Performance
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                            { label: "Contacts", value: d.contactsReached, delta: cardDeltas[0] },
                            { label: "Qualifiés", value: d.qualifiedLeads, delta: cardDeltas[1] },
                            { label: "RDV", value: d.meetingsBooked, delta: cardDeltas[2] },
                            {
                                label: "Conversion",
                                value: `${d.conversionRate}%`,
                                delta: cardDeltas[3],
                            },
                        ].map(({ label, value, delta }) => (
                            <div key={label} className={cn(BOARD_CARD, "p-4")}>
                                <p className={BOARD_LABEL}>{label}</p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <p className={BOARD_VALUE}>{value}</p>
                                    {delta != null && <DeltaChip value={delta} />}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Funnel */}
                <section className={cn(printMode ? "mb-10" : "mb-14")}>
                    <h2 className="text-xs font-semibold tracking-widest text-ink-3 uppercase mb-6">
                        Parcours
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="rounded-lg bg-surface-3 px-4 py-2">
                            <span className="font-semibold text-ink tabular-nums">
                                {d.contactsReached}
                            </span>{" "}
                            <span className="text-ink-3 text-sm">Contacts</span>
                        </div>
                        <span className="text-ink-4">→</span>
                        <div className="rounded-lg bg-surface-3 px-4 py-2">
                            <span className="font-semibold text-ink tabular-nums">
                                {d.qualifiedLeads}
                            </span>{" "}
                            <span className="text-ink-3 text-sm">Qualifiés</span>
                        </div>
                        <span className="text-ink-4">→</span>
                        <div className="rounded-lg bg-surface-3 px-4 py-2">
                            <span className="font-semibold text-ink tabular-nums">
                                {d.meetingsBooked}
                            </span>{" "}
                            <span className="text-ink-3 text-sm">RDV</span>
                        </div>
                        <span className="text-ink-4">→</span>
                        <div className="rounded-lg bg-surface-3 px-4 py-2">
                            <span className="font-semibold text-ink tabular-nums">
                                {d.opportunities}
                            </span>{" "}
                            <span className="text-ink-3 text-sm">Opportunités</span>
                        </div>
                    </div>
                </section>

                {/* Trend */}
                <section className={cn(printMode ? "mb-10" : "mb-14")}>
                    <h2 className="text-xs font-semibold tracking-widest text-ink-3 uppercase mb-6">
                        Tendance des RDV
                    </h2>
                    {chartData.length === 0 ? (
                        <div className={cn(BOARD_CARD, "p-6")}>
                            <p className="text-sm text-ink-3">Aucun RDV sur la période.</p>
                        </div>
                    ) : (
                        <ChartCard
                            title="RDV planifiés"
                            total={chartData.reduce((sum, p) => sum + p.count, 0)}
                            legend={[{ label: "RDV par période", color: CHART_COLORS.currentActive }]}
                            height={200}
                        >
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={chartData} margin={{ top: 4, right: 6, left: -10, bottom: 0 }}>
                                    <defs>
                                        <linearGradient id="reportLineGrad" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor={CHART_COLORS.current} stopOpacity={0.35} />
                                            <stop offset="100%" stopColor={CHART_COLORS.current} stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <XAxis dataKey="name" {...CHART_AXIS} tickMargin={10} interval="preserveStartEnd" />
                                    <YAxis {...CHART_AXIS} width={40} allowDecimals={false} />
                                    <Tooltip
                                        cursor={CHART_CURSOR}
                                        content={({ active, payload, label }) =>
                                            active && payload?.length ? (
                                                <ChartTooltip title={`Période ${label}`} rows={[{ label: "RDV", value: String(payload[0].value), color: CHART_COLORS.currentActive }]} />
                                            ) : null
                                        }
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="count"
                                        stroke={CHART_COLORS.currentActive}
                                        strokeWidth={2.5}
                                        fill="url(#reportLineGrad)"
                                        isAnimationActive={!printMode}
                                        activeDot={{ r: 4, fill: CHART_COLORS.currentActive, stroke: "#fff", strokeWidth: 2 }}
                                    />
                                </AreaChart>
                            </ResponsiveContainer>
                        </ChartCard>
                    )}
                </section>

                {/* Missions */}
                <section className={cn(printMode ? "mb-8" : "mb-12")}>
                    <h2 className="text-xs font-semibold tracking-widest text-ink-3 uppercase mb-6">
                        Missions
                    </h2>
                    <div className="space-y-3">
                        {d.missions.map((m) => (
                            <div
                                key={m.id}
                                className="rounded-xl border border-line bg-surface-3/50 px-5 py-4"
                            >
                                <div className="flex items-center justify-between">
                                    <p className="font-medium text-ink">{m.name}</p>
                                    <span
                                        className={cn(
                                            "text-xs font-medium",
                                            m.isActive ? "text-success" : "text-ink-3"
                                        )}
                                    >
                                        {m.isActive ? "Actif" : "Inactif"}
                                    </span>
                                </div>
                                <p className="text-xs text-ink-3 mt-1">
                                    {m.sdrCount} SDR · {m.startDate} – {m.endDate}
                                </p>
                                {m.objective && (
                                    <p className="text-xs text-ink-3 mt-2 line-clamp-2">
                                        {m.objective.slice(0, 120)}
                                        {m.objective.length > 120 ? "…" : ""}
                                    </p>
                                )}
                            </div>
                        ))}
                    </div>
                </section>

                {/* Footer */}
                <footer className="pt-8 border-t border-line">
                    <p className="text-xs text-ink-3">{brand.name} · Rapport d&apos;activité</p>
                </footer>
            </div>
        </article>
    );
}
