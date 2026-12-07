"use client";

// The bars of the « Vue d'ensemble » activity chart. In its own file so the figures show before
// Recharts is downloaded.

import { Bar, ComposedChart, Line, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, CHART_AXIS, CHART_COLORS } from "@/components/ui/ChartCard";
import { formatInt } from "@/lib/stats/format";

export default function ActivityPlot({ data, metric: m, onHover }: {
    data: { label: string; value: number; prev: number | null; prevLabel: string | null }[];
    metric: { label: string; color: string };
    onHover: (index: number | null) => void;
}) {
    return (
        <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
                data={data}
                margin={{ top: 4, right: 6, left: -10, bottom: 0 }}
                barCategoryGap="22%"
                onMouseMove={(state) => {
                    const i = Number(state?.activeTooltipIndex);
                    onHover(state?.isTooltipActive && Number.isFinite(i) ? i : null);
                }}
                onMouseLeave={() => onHover(null)}
            >
                <XAxis dataKey="label" {...CHART_AXIS} minTickGap={18} tickMargin={10} />
                <YAxis allowDecimals={false} {...CHART_AXIS} width={44} />
                <RechartsTooltip
                    cursor={{ fill: "rgb(0 0 0 / 0.03)" }}
                    content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof data)[number];
                        return (
                            <ChartTooltip
                                title={row.label}
                                rows={[
                                    { label: "Période", value: formatInt(row.value), color: m.color },
                                    ...(row.prev !== null ? [{ label: row.prevLabel ?? "Avant", value: formatInt(row.prev), color: CHART_COLORS.previous, dashed: true, muted: true }] : []),
                                ]}
                            />
                        );
                    }}
                />
                <Bar dataKey="value" name={m.label} fill={m.color} radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                <Line dataKey="prev" name="Période précédente" stroke={CHART_COLORS.previous} strokeWidth={2} strokeDasharray="5 5" dot={false} activeDot={{ r: 3.5, fill: "#a3a3a3", stroke: "#fff", strokeWidth: 2 }} isAnimationActive={false} connectNulls />
            </ComposedChart>
        </ResponsiveContainer>
    );
}
