"use client";

/**
 * BoardUI chart card (Revenue / Orders chart cards, MIT, (c) 2026 Mertcan Dundar
 * Esmergul): a label over a count-up total and its delta chip, the comparison
 * figure under it, a legend (and an optional switch) on the right, the chart below.
 * Hovering a point can swap the headline for that point: pass `focus`.
 *
 * Chart styling helpers (`CHART_AXIS`, `CHART_CURSOR`, `ChartTooltip`) keep every
 * Recharts chart in the same quiet look: no grid, light ticks, a dashed cursor.
 */

import type { ReactNode } from "react";
import type { LucideIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { BOARD_CARD, BOARD_LABEL, BOARD_VALUE, DeltaChip, useCountUp } from "./board";

export type ChartLegendItem = { label: string; color: string; dashed?: boolean };

/** BoardUI chart palette: lime for the current series, neutral for the comparison. */
export const CHART_COLORS = {
    current: "#84cc16",
    currentActive: "#65a30d",
    blue: "#3b82f6",
    previous: "#d4d4d4",
    cursor: "#d4d4d4",
} as const;

export const CHART_AXIS = {
    tickLine: false,
    axisLine: false,
    tick: { fontSize: 12, fill: "#a3a3a3" },
} as const;

export const CHART_CURSOR = { stroke: CHART_COLORS.cursor, strokeWidth: 1, strokeDasharray: "4 4" } as const;

export function ChartLegend({ items }: { items: ChartLegendItem[] }) {
    return (
        <dl className="flex shrink-0 flex-wrap items-center gap-4 text-[13px] font-medium text-[#737373]">
            {items.map((it) => (
                <div key={it.label} className="flex items-center gap-1.5">
                    {it.dashed ? (
                        <span className="h-0 w-3 border-t-2 border-dashed" style={{ borderColor: it.color }} aria-hidden />
                    ) : (
                        <span className="size-2 rounded-full" style={{ background: it.color }} aria-hidden />
                    )}
                    <dt>{it.label}</dt>
                </div>
            ))}
        </dl>
    );
}

/** White tooltip with one row per series. */
export function ChartTooltip({ title, rows }: { title: ReactNode; rows: { label: ReactNode; value: ReactNode; color?: string; dashed?: boolean; muted?: boolean }[] }) {
    return (
        <div className="min-w-[170px] rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-[12px] shadow-[0_12px_32px_-8px_rgb(0_0_0/0.18)]">
            <p className="mb-1 font-medium text-[#a3a3a3]">{title}</p>
            {rows.map((r, i) => (
                <p key={i} className="flex items-center justify-between gap-4 py-0.5">
                    <span className={cn("flex items-center gap-1.5 font-medium", r.muted ? "text-[#a3a3a3]" : "text-[#525252]")}>
                        {r.color &&
                            (r.dashed ? (
                                <span className="h-0 w-2.5 border-t-2 border-dashed" style={{ borderColor: r.color }} aria-hidden />
                            ) : (
                                <span className="size-2 rounded-full" style={{ background: r.color }} aria-hidden />
                            ))}
                        {r.label}
                    </span>
                    <span className={cn("font-semibold tabular-nums", r.muted ? "text-[#a3a3a3]" : "text-[#0a0a0a]")}>{r.value}</span>
                </p>
            ))}
        </div>
    );
}

export function ChartCard({
    title,
    total,
    previous,
    format = (n) => Math.round(n).toLocaleString("fr-FR"),
    previousLabel = "sur la période précédente",
    unit = "%",
    invert,
    focus,
    legend,
    action,
    height = 260,
    icon: TitleIcon,
    subtitle,
    footer,
    className,
    children,
}: {
    /** Small icon before the label (a hero card that names its subject). */
    icon?: LucideIcon;
    /** Second line under the comparison caption ("1er – 7 déc."). */
    subtitle?: ReactNode;
    /** Band under the chart: secondary figures, a note. */
    footer?: ReactNode;
    /** Headline label when nothing is hovered. */
    title: ReactNode;
    /** Headline figure (counts up when it changes). */
    total: number;
    /** Comparison figure; null hides the chip and the caption. */
    previous?: number | null;
    format?: (n: number) => string;
    /** Caption after the comparison figure. */
    previousLabel?: ReactNode;
    unit?: "%" | "pt";
    /** Down is good (refunds, no-shows). */
    invert?: boolean;
    /** Hovered point: replaces the headline. */
    focus?: { label: ReactNode; value: number; previous?: number | null; previousLabel?: ReactNode } | null;
    legend?: ChartLegendItem[];
    /** Right-hand control (a period or metric switch). */
    action?: ReactNode;
    /** Chart area height in px. */
    height?: number;
    className?: string;
    children: ReactNode;
}) {
    const value = focus ? focus.value : total;
    const comparison = focus ? focus.previous ?? null : previous ?? null;
    const display = useCountUp(value);
    const delta = comparison === null || comparison === undefined ? null : comparison === 0 ? (value ? null : 0) : ((value - comparison) / comparison) * 100;

    return (
        <section className={cn(BOARD_CARD, "flex min-w-0 flex-col gap-5 px-4 pb-3 pt-4", className)}>
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <p className={cn(BOARD_LABEL, "flex min-w-0 items-center gap-1.5")}>
                        {TitleIcon && !focus && <TitleIcon size={16} strokeWidth={1.75} absoluteStrokeWidth className="shrink-0 text-[#a3a3a3]" aria-hidden />}
                        <span className="truncate">{focus ? focus.label : title}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        <p className={BOARD_VALUE} aria-live="polite">{format(display)}</p>
                        {comparison !== null && comparison !== undefined && <DeltaChip value={delta} unit={unit} invert={invert} />}
                    </div>
                    {comparison !== null && comparison !== undefined && (
                        <p className="text-[12px] font-medium leading-4 text-[#a3a3a3] tabular-nums">
                            {format(comparison)} {focus ? focus.previousLabel ?? previousLabel : previousLabel}
                        </p>
                    )}
                    {subtitle && <p className="text-[12px] font-medium leading-4 text-[#a3a3a3]">{subtitle}</p>}
                </div>
                {(legend || action) && (
                    <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                        {action}
                        {legend && <ChartLegend items={legend} />}
                    </div>
                )}
            </div>
            <div className="min-h-0 w-full" style={{ height }}>
                {children}
            </div>
            {footer}
        </section>
    );
}

export default ChartCard;
