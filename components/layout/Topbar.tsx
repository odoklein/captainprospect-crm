"use client";

// ============================================
// TOP BAR — the pieces every portal's header is made of. Styles: .cp-topbar in app/globals.css.
//
// The bar has no surface of its own: it sits on the page background beside the floating
// sidebar and only gets an edge once the page scrolls under it. Controls are 36 px with a
// 10 px radius, like the sidebar's rows, and stay quiet until pointed at. Actions keep the
// same place on every page: what comes and goes is added on the left of the group.
//
// Pill tabs with a sliding highlight, icon buttons and the count on the icon are adapted from
// BoardUI (MIT, (c) 2026 Mertcan Dundar Esmergul, https://github.com/BoardUI/boardui).
// ============================================

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Icon button of the bar. The label is read aloud and shown as a tooltip. */
export function TopbarButton({
    label,
    hint,
    count = 0,
    tone = "danger",
    className,
    children,
    ...props
}: Omit<ComponentProps<"button">, "aria-label" | "title"> & {
    label: string;
    /** Second part of the tooltip: a duration, a shortcut. */
    hint?: string;
    /** Shown on the icon when above zero. */
    count?: number;
    tone?: "danger" | "accent";
}) {
    return (
        <button type="button" aria-label={label} data-tip={hint ? `${label} · ${hint}` : label} className={cn("cp-topbar-btn", className)} {...props}>
            {children}
            {count > 0 && (
                <span className="cp-topbar-count" data-tone={tone} aria-hidden>
                    {count > 9 ? "9+" : count}
                </span>
            )}
        </button>
    );
}

/** Name of the section or page, first thing on the left. */
export function TopbarTitle({ children, title }: { children: ReactNode; title?: string }) {
    return (
        <p className="cp-topbar-title" title={title}>
            {children}
        </p>
    );
}

export interface TopbarTab {
    href: string;
    label: string;
    description?: string;
    badge?: ReactNode;
    current: boolean;
}

/**
 * The pages of a section. The highlight slides to the current one; when they do not all fit,
 * the row scrolls, fades on the side where there is more, and keeps the current one in view.
 */
export function TopbarTabs({ label, tabs }: { label: string; tabs: TopbarTab[] }) {
    const navRef = useRef<HTMLElement>(null);
    const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
    const [more, setMore] = useState({ left: false, right: false });
    const currentHref = tabs.find((t) => t.current)?.href;

    const readEdges = useCallback(() => {
        const nav = navRef.current;
        if (!nav) return;
        const left = nav.scrollLeft > 1;
        const right = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1;
        setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    }, []);

    useLayoutEffect(() => {
        const nav = navRef.current;
        if (!nav) return;
        const measure = () => {
            const current = nav.querySelector<HTMLElement>("[aria-current='page']");
            setThumb(current ? { left: current.offsetLeft, width: current.offsetWidth } : null);
            readEdges();
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(nav);
        // Labels change width when the web font arrives or a badge appears.
        for (const tab of nav.querySelectorAll("a")) observer.observe(tab);
        return () => observer.disconnect();
    }, [currentHref, tabs.length, readEdges]);

    useEffect(() => {
        const nav = navRef.current;
        const current = nav?.querySelector<HTMLElement>("[aria-current='page']");
        if (!nav || !current) return;
        // Room for the fade on either side, so the current tab is never half hidden by it.
        const margin = 32;
        if (current.offsetLeft - margin < nav.scrollLeft) nav.scrollLeft = current.offsetLeft - margin;
        else if (current.offsetLeft + current.offsetWidth + margin > nav.scrollLeft + nav.clientWidth) {
            nav.scrollLeft = current.offsetLeft + current.offsetWidth + margin - nav.clientWidth;
        }
    }, [currentHref, tabs.length]);

    return (
        <nav
            ref={navRef}
            aria-label={label}
            className="cp-topbar-tabs"
            data-more-left={more.left || undefined}
            data-more-right={more.right || undefined}
            onScroll={readEdges}
        >
            {thumb && <span className="cp-topbar-thumb" style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }} aria-hidden />}
            {tabs.map((tab) => (
                <Link key={tab.href} href={tab.href} title={tab.description} aria-current={tab.current ? "page" : undefined} className="cp-topbar-tab">
                    {tab.label}
                    {tab.badge != null && tab.badge !== "" && <span className="cp-topbar-tab-badge">{tab.badge}</span>}
                </Link>
            ))}
        </nav>
    );
}
