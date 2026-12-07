"use client";

// The bars (or the cumulative line) of the manager home's « RDV décrochés » card. In its own file
// so the home shows before Recharts is downloaded.

import { Bar, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_AXIS, CHART_COLORS, CHART_CURSOR } from "@/components/ui/ChartCard";

export default function MeetingsPlot({ data, cumulative, showPace, onHover }: {
    data: { label: string; meetings: number; cumul: number; pace: number | null }[];
    cumulative: boolean;
    /** Draws the previous period's pace under the cumulative line. */
    showPace: boolean;
    onHover: (index: number | null) => void;
}) {
    return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <ComposedChart
                data={data}
                margin={{ top: 4, right: 6, left: -10, bottom: 0 }}
                onMouseMove={(state) => {
                    const i = Number(state?.activeTooltipIndex);
                    onHover(state?.isTooltipActive && Number.isFinite(i) ? i : null);
                }}
                onMouseLeave={() => onHover(null)}
            >
                <XAxis dataKey="label" {...CHART_AXIS} minTickGap={18} tickMargin={10} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} width={36} tickCount={3} {...CHART_AXIS} />
                <Tooltip content={() => null} cursor={cumulative ? CHART_CURSOR : { fill: "rgb(0 0 0 / 0.03)" }} />
                {cumulative && showPace && (
                    <Line dataKey="pace" name="Rythme précédent" stroke={CHART_COLORS.previous} strokeWidth={2} strokeDasharray="5 5" dot={data.length === 1} activeDot={false} isAnimationActive={false} />
                )}
                {cumulative
                    ? <Line dataKey="cumul" name="RDV cumulés" stroke={CHART_COLORS.currentActive} strokeWidth={2.5} dot={data.length === 1} activeDot={{ r: 4, fill: CHART_COLORS.currentActive, stroke: "#fff", strokeWidth: 2 }} isAnimationActive={false} />
                    : <Bar dataKey="meetings" name="RDV" fill={CHART_COLORS.current} activeBar={{ fill: CHART_COLORS.currentActive }} radius={[6, 6, 0, 0]} maxBarSize={24} isAnimationActive={false} />}
            </ComposedChart>
        </ResponsiveContainer>
    );
}
