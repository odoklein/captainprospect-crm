"use client";

import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { ReactNode } from "react";

const SCROLL_THRESHOLD = 60;

interface CommsPageHeaderProps {
    title: string;
    subtitle?: string;
    /** Slim one-liner when collapsed, e.g. "Messages, mission Industrie Transport" */
    slimTitle?: string;
    icon?: ReactNode;
    actions?: ReactNode;
    /** When true, header collapses to slim line on scroll */
    collapsible?: boolean;
    className?: string;
}

export function CommsPageHeader({
    title,
    subtitle,
    slimTitle,
    icon,
    actions,
    collapsible = true,
    className,
}: CommsPageHeaderProps) {
    const [slim, setSlim] = useState(false);

    useEffect(() => {
        if (!collapsible || typeof window === "undefined") return;
        const onScroll = () => setSlim(window.scrollY > SCROLL_THRESHOLD);
        onScroll(); // initial
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, [collapsible]);

    const displaySlim = collapsible && slim;
    const oneLiner = slimTitle ?? (subtitle ? `${title} : ${subtitle}` : title);

    if (displaySlim) {
        return (
            <header
                className={cn(
                    "sticky top-0 z-20 flex items-center justify-between gap-4 py-2.5 px-1 -mx-1",
                    "bg-surface/95 backdrop-blur-sm shadow-[inset_0_-1px_0_var(--ds-line)]",
                    "transition-[background-color,box-shadow] duration-200 motion-reduce:transition-none",
                    className
                )}
            >
                <h1 className="text-[16px] font-semibold text-ink truncate">
                    {oneLiner}
                </h1>
                <div className="flex items-center gap-2 shrink-0">{actions}</div>
            </header>
        );
    }

    return (
        <header
            className={cn(
                "flex flex-wrap items-center justify-between gap-3",
                className
            )}
        >
            <div className="flex items-center gap-3 min-w-0">
                {icon && (
                    <div className="size-9 rounded-control bg-primary-600 flex items-center justify-center shrink-0 text-white [&_svg]:size-[18px]" aria-hidden>
                        {icon}
                    </div>
                )}
                <div className="min-w-0">
                    <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink truncate">
                        {title}
                    </h1>
                    {subtitle && (
                        <p className="text-[13px] text-ink-3 mt-0.5 truncate">
                            {subtitle}
                        </p>
                    )}
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
        </header>
    );
}
