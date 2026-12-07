"use client";

// The bars of the « Évolution » section. In its own file so the figures show before Recharts is
// downloaded.

import { Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { formatInt } from "@/components/email/dashboard/format";

export default function TrendPlot({ points, metric: m }: {
    points: { label: string; value: number }[];
    metric: { label: string; color: string };
}) {
    return (
        <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid stroke="var(--ds-line-subtle)" vertical={false} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} minTickGap={18} tick={{ fontSize: 11, fill: "var(--ds-ink-4)", fontWeight: 600 }} dy={8} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} width={44} tick={{ fontSize: 11, fill: "var(--ds-ink-4)", fontWeight: 600 }} />
                <RechartsTooltip
                    cursor={{ fill: "color-mix(in oklab, var(--brand-primary) 6%, transparent)" }}
                    content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof points)[number];
                        return (
                            <div className="min-w-[140px] rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-overlay">
                                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-ink-4">{row.label}</p>
                                <p className="flex items-center justify-between gap-3">
                                    <span className="flex items-center gap-1.5 font-semibold text-ink-2">
                                        <span className="size-2 rounded-sm" style={{ background: m.color }} aria-hidden />
                                        {m.label}
                                    </span>
                                    <span className="font-black tabular-nums text-ink">{formatInt(row.value)}</span>
                                </p>
                            </div>
                        );
                    }}
                />
                <Bar dataKey="value" name={m.label} fill={m.color} radius={[5, 5, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            </ComposedChart>
        </ResponsiveContainer>
    );
}
