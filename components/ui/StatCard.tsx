"use client";

import { cn } from "@/lib/utils";
import { ArrowDownRight, ArrowUpRight, LucideIcon } from "@/components/icons";
import { HTMLAttributes, ReactNode } from "react";
import { BOARD_CARD, BOARD_VALUE, Chip } from "./board";

interface StatCardProps extends HTMLAttributes<HTMLDivElement> {
    label: string;
    value: string | number;
    icon: LucideIcon;
    iconBg?: string;
    iconColor?: string;
    subtitle?: ReactNode;
    className?: string;
    density?: "normal" | "compact";
    trend?: {
        value: string;
        isPositive: boolean;
    };
}

export function StatCard({
    label,
    value,
    icon: Icon,
    iconBg = "bg-[#f7f7f7]",
    iconColor = "text-[#0a0a0a]",
    subtitle,
    className,
    density = "normal",
    trend,
    ...props
}: StatCardProps) {
    const isCompact = density === "compact";
    // BoardUI stat card: icon tile, label over the figure, the trend as a chip.
    return (
        <div
            className={cn(BOARD_CARD, isCompact ? "p-3" : "p-4", className)}
            {...props}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className={cn("truncate font-medium text-[#737373]", isCompact ? "text-[12px] leading-4" : "text-[14px] leading-5")}>{label}</p>
                    <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", isCompact ? "mt-1" : "mt-0.5")}>
                        <p className={cn(isCompact ? "text-[20px] font-medium leading-7 tracking-[-0.01em] text-[#0a0a0a] tabular-nums" : BOARD_VALUE)}>{value}</p>
                        {trend && (
                            <Chip tone={trend.isPositive ? "lime" : "rose"}>
                                {trend.isPositive ? <ArrowUpRight className="size-3" strokeWidth={2.25} absoluteStrokeWidth aria-hidden /> : <ArrowDownRight className="size-3" strokeWidth={2.25} absoluteStrokeWidth aria-hidden />}
                                {trend.value}
                            </Chip>
                        )}
                    </div>
                    {subtitle && (
                        <div className={cn("text-[#a3a3a3] font-medium", isCompact ? "mt-0.5 text-[11px]" : "mt-1 text-[12px]")}>{subtitle}</div>
                    )}
                </div>
                <div className={cn(
                    "shrink-0 flex items-center justify-center",
                    isCompact ? "size-7 rounded-lg" : "size-8 rounded-lg",
                    iconBg
                )}>
                    <Icon className={cn(isCompact ? "size-3.5" : "size-[18px]", iconColor)} aria-hidden />
                </div>
            </div>
        </div>
    );
}

export default StatCard;
