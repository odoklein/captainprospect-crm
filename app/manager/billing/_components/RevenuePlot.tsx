"use client";

// The 12-month revenue curve. In its own file so the page shows before Recharts is downloaded.

import { Area, AreaChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { CHART_AXIS, CHART_COLORS, CHART_CURSOR } from "@/components/ui/ChartCard";

export default function RevenuePlot({ data, onHover }: {
    data: { month: string; revenue: number }[];
    onHover: (index: number | null) => void;
}) {
    return (
        <ResponsiveContainer width="100%" height="100%">
            <AreaChart
                data={data}
                margin={{ top: 4, right: 6, left: 0, bottom: 0 }}
                onMouseMove={(state) => {
                    const i = Number(state?.activeTooltipIndex);
                    onHover(state?.isTooltipActive && Number.isFinite(i) ? i : null);
                }}
                onMouseLeave={() => onHover(null)}
            >
                <defs>
                    <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_COLORS.current} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={CHART_COLORS.current} stopOpacity={0} />
                    </linearGradient>
                </defs>
                <XAxis dataKey="month" {...CHART_AXIS} tickMargin={10} interval="preserveStartEnd" />
                <YAxis {...CHART_AXIS} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} width={44} tickCount={4} />
                <ChartTooltip content={() => null} cursor={CHART_CURSOR} />
                <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke={CHART_COLORS.currentActive}
                    strokeWidth={2.5}
                    fill="url(#revenueGrad)"
                    dot={false}
                    activeDot={{ r: 4, fill: CHART_COLORS.currentActive, stroke: "white", strokeWidth: 2 }}
                    animationDuration={450}
                />
            </AreaChart>
        </ResponsiveContainer>
    );
}
