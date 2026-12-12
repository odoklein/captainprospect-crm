"use client";

/**
 * The CRM's only side drawer, in BoardUI's design.
 *
 * Source: BoardUI drawer, modal header/footer, close button and scroll fade
 * (MIT, (c) 2026 Mertcan Dundar Esmergul, https://github.com/BoardUI/boardui).
 * Kept: the panel floating 12 px inside the screen (8 px on phones) at radius
 * 24, the black/40 backdrop, the quiet left-aligned header with a round close
 * button, no rules between header, body and footer, the soft top edge once the
 * body scrolls, and the slide that sharpens from a 4 px blur.
 * Changed: our dialog stack instead of react-aria, our tokens, and wider sizes
 * (CRM forms have two columns): 320 / 480 / 600 / 800 px.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { registerDialogLayer } from "./dialogStack";
import { useDialogPortalTarget } from "./useDialogPortalTarget";

/** Shared with the booking dialog, so every overlay has the same scrim and surface. */
export const DRAWER_BACKDROP_CLASS = "bg-black/40 animate-fade-in";
export const DRAWER_PANEL_SURFACE_CLASS =
    "overflow-hidden rounded-3xl border border-line bg-surface shadow-xs";

interface DrawerProps {
    isOpen: boolean;
    onClose: () => void;
    title?: React.ReactNode;
    /** Supporting line under the title. */
    description?: React.ReactNode;
    children: React.ReactNode;
    size?: keyof typeof SIZES;
    side?: "right" | "left";
    showCloseButton?: boolean;
    closeOnOverlay?: boolean;
    closeOnEscape?: boolean;
    className?: string;
    footer?: React.ReactNode;
    /** Before the title (back button, icon, status...). */
    headerLeft?: React.ReactNode;
    /** After the title, before the close button. */
    headerActions?: React.ReactNode;
    /** Accessible name of the panel; defaults to a plain-text `title`. */
    ariaLabel?: string;
    /** If false, drawer behaves as non-modal side panel (no full-screen blocking layer). */
    modal?: boolean;
    /**
     * A pane docked to the right edge, full height, no backdrop: the page stays
     * usable beside it and, on wide screens, makes room for it (`--cp-pane-w`).
     * Esc still closes it when it is the top drawer.
     */
    docked?: boolean;
    /** Render in <body>: for hosts that clip or stack their content. */
    portal?: boolean;
    /** Replaces the scroll area's padding. Use `p-0` when the content draws its own bars. */
    bodyClassName?: string;
}

const SIZES = {
    sm: "max-w-[320px]",
    md: "max-w-[480px]",
    lg: "max-w-[600px]",
    xl: "max-w-[800px]",
    "2xl": "max-w-[1120px]",
    full: "max-w-[95vw]",
};

// ============================================
// HEADER
// ============================================

interface DrawerHeaderProps {
    title?: React.ReactNode;
    subtitle?: React.ReactNode;
    left?: React.ReactNode;
    right?: React.ReactNode;
    onClose?: () => void;
    showCloseButton?: boolean;
    className?: string;
}

/** BoardUI close button: a 24 px grey disc, with a 40 px hit area. */
function CloseButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label="Fermer le panneau"
            title="Fermer (Échap)"
            className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-3 text-ink-3 transition-colors duration-150 after:absolute after:-inset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
        >
            <svg width="12.6" height="12.6" viewBox="0 0 12.6 12.6" fill="none" aria-hidden>
                <path d="M2 2 10.6 10.6M10.6 2 2 10.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
        </button>
    );
}

export function DrawerHeader({
    title,
    subtitle,
    left,
    right,
    onClose,
    showCloseButton = true,
    className,
}: DrawerHeaderProps) {
    return (
        <div className={cn("flex shrink-0 items-start gap-3 bg-surface px-4 pb-2 pt-4", className)}>
            {left && <div className="flex min-h-7 shrink-0 items-center gap-2">{left}</div>}
            <div className="min-w-0 flex-1">
                {/* A label, not a headline: what the panel holds leads. A rich title (identity,
                    editable field) brings its own markup and is not wrapped in a heading. */}
                {title && (typeof title === "string"
                    ? <h2 className="break-words py-1 font-sans text-[14px] font-medium leading-5 text-ink">{title}</h2>
                    : title)}
                {subtitle && <p className="text-[13px] leading-5 text-ink-3">{subtitle}</p>}
            </div>
            <div className="flex min-h-7 shrink-0 items-center gap-2">
                {right}
                {showCloseButton && onClose && <CloseButton onClick={onClose} />}
            </div>
        </div>
    );
}

// ============================================
// EXIT
// ============================================

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Slides a closed drawer out. React has already removed it, so the same DOM
 * node goes back where it was, inert, until it has left the screen. Works for
 * both `isOpen={false}` and `{open && <Drawer isOpen />}`, and nothing the
 * drawer rendered keeps running meanwhile.
 */
function playExit(layer: HTMLElement, panel: HTMLElement, side: "right" | "left") {
    const host = layer.parentNode;
    const scrolled = Array.from(layer.querySelectorAll<HTMLElement>("*"))
        .filter((element) => element.scrollTop > 0)
        .map((element) => [element, element.scrollTop] as const);

    queueMicrotask(() => {
        // Still there: StrictMode's rehearsal. Host gone: the page itself changed.
        if (layer.isConnected || !host?.isConnected) return;
        layer.querySelectorAll("iframe").forEach((frame) => frame.remove());
        layer.inert = true;
        layer.setAttribute("aria-hidden", "true");
        layer.classList.add("cp-drawer-leaving");
        panel.removeAttribute("role");
        host.appendChild(layer);
        scrolled.forEach(([element, top]) => { element.scrollTop = top; });

        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const away = side === "right" ? "calc(100% + 24px)" : "calc(-100% - 24px)";
        const timing = { duration: 220, easing: EASE, fill: "forwards" as const };
        layer.querySelector(":scope > [data-drawer-backdrop]")?.animate({ opacity: [1, 0] }, timing);
        panel.animate(
            reduced ? { opacity: [1, 0] } : { transform: ["none", `translateX(${away})`], filter: ["blur(0)", "blur(4px)"] },
            timing,
        );
        // A timer, not onfinish: animations stand still in a hidden tab.
        window.setTimeout(() => layer.remove(), timing.duration);
    });
}

// ============================================
// DRAWER
// ============================================

export function Drawer(props: DrawerProps) {
    return props.isOpen ? <DrawerPanel {...props} /> : null;
}

function DrawerPanel({
    onClose,
    title,
    description,
    children,
    size = "lg",
    side = "right",
    showCloseButton = true,
    closeOnOverlay = true,
    closeOnEscape = true,
    className,
    footer,
    headerLeft,
    headerActions,
    ariaLabel,
    modal = true,
    docked = false,
    portal = false,
    bodyClassName,
}: DrawerProps) {
    const layerRef = useRef<HTMLDivElement>(null);
    const drawerRef = useRef<HTMLDivElement>(null);
    const fadeRef = useRef<HTMLDivElement>(null);
    const portalTarget = useDialogPortalTarget(portal || (modal && !docked), !portal);
    const closeRef = useRef({ onClose, closeOnEscape });
    useEffect(() => {
        closeRef.current = { onClose, closeOnEscape };
    }, [onClose, closeOnEscape]);

    useEffect(() => {
        const panel = drawerRef.current;
        if (!panel) return;
        return registerDialogLayer({
            panel,
            priority: docked ? 0 : 1,
            modal: modal && !docked,
            close: () => { if (closeRef.current.closeOnEscape) closeRef.current.onClose(); },
            focus: "panel",
        });
    }, [modal, docked, portalTarget]);

    useLayoutEffect(() => {
        const layer = layerRef.current;
        const panel = drawerRef.current;
        if (docked || !layer || !panel) return;
        return () => playExit(layer, panel, side);
    }, [docked, side, portalTarget]);

    useEffect(() => {
        if (!docked) return;
        document.documentElement.dataset.paneDocked = "";
        return () => { delete document.documentElement.dataset.paneDocked; };
    }, [docked]);

    useEffect(() => {
        if (!modal && !docked) drawerRef.current?.focus({ preventScroll: true });
    }, [modal, docked]);

    const label = ariaLabel || (typeof title === "string" && title) || "Panneau latéral";
    const hasHeader = title || description || headerLeft || headerActions || showCloseButton;
    const header = hasHeader && (
        <DrawerHeader
            title={title}
            subtitle={description}
            left={headerLeft}
            right={headerActions}
            onClose={onClose}
            showCloseButton={showCloseButton}
            className={docked ? "cp-pane-header border-b border-line-subtle pb-3 pl-5 pt-3" : undefined}
        />
    );

    if (docked) {
        return (
            <div
                ref={drawerRef}
                tabIndex={-1}
                role="dialog"
                aria-label={label}
                className={cn(
                    "cp-docked-pane cp-pane-in fixed bottom-0 right-0 top-0 z-[81] flex flex-col border-l border-line bg-surface outline-none",
                    "shadow-overlay xl:shadow-[-1px_0_0_var(--ds-line-subtle)]",
                    className
                )}
            >
                {header}
                <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain drawer-scrollbar", bodyClassName ?? "p-4")}>{children}</div>
                {footer && (
                    <div className="cp-pane-footer shrink-0 border-t border-line-subtle bg-surface px-5 py-3">
                        <div className="cp-pane-footer-inner">{footer}</div>
                    </div>
                )}
            </div>
        );
    }

    // The soft top edge only suits plain content: a body that sets its own
    // padding usually draws a bar up there.
    const softEdge = bodyClassName === undefined;

    const layer = (
        <div
            ref={layerRef}
            // Above the docked pane (81), so a drawer opened from the page beside it covers it.
            className={cn("fixed inset-x-0 top-0 z-[82] flex", modal ? "pointer-events-auto" : "pointer-events-none", portalTarget && "cw-drawer-layer")}
            style={{ bottom: "var(--softphone-dock-h, 0px)" }}
        >
            {modal && (
                <div
                    data-drawer-backdrop=""
                    className={cn(DRAWER_BACKDROP_CLASS, "absolute inset-0")}
                    onClick={closeOnOverlay ? onClose : undefined}
                    aria-hidden="true"
                />
            )}

            <div
                ref={drawerRef}
                tabIndex={-1}
                role="dialog"
                aria-modal={modal ? "true" : undefined}
                aria-label={label}
                className={cn(
                    "fixed top-2 bottom-[calc(0.5rem+var(--softphone-dock-h,0px))] z-[81] flex w-[calc(100%-1rem)] flex-col outline-none sm:top-3 sm:bottom-[calc(0.75rem+var(--softphone-dock-h,0px))] sm:w-[calc(100%-1.5rem)]",
                    DRAWER_PANEL_SURFACE_CLASS,
                    side === "right"
                        ? "right-2 sm:right-3 animate-drawer-in-right"
                        : "left-2 sm:left-3 animate-drawer-in-left",
                    !modal && "pointer-events-auto shadow-overlay",
                    SIZES[size],
                    className
                )}
            >
                {header}

                <div className="relative flex min-h-0 flex-1 flex-col">
                    <div
                        onScroll={softEdge ? (event) => {
                            const progress = Math.min(1, Math.max(0, event.currentTarget.scrollTop) / 24);
                            fadeRef.current?.style.setProperty("--edge", String(progress));
                        } : undefined}
                        className={cn(
                            "min-h-0 flex-1 overflow-y-auto overscroll-contain drawer-scrollbar",
                            bodyClassName ?? cn("px-4 pt-1", footer ? "pb-1" : "pb-4"),
                        )}
                    >
                        {children}
                    </div>
                    {softEdge && (
                        <div ref={fadeRef} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6">
                            <div className="absolute inset-0 opacity-[var(--edge,0)] backdrop-blur-[1px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
                            <div className="absolute inset-0 bg-linear-to-b from-surface to-transparent opacity-[var(--edge,0)]" />
                        </div>
                    )}
                </div>

                {footer && <div className="shrink-0 bg-surface p-4">{footer}</div>}
            </div>
        </div>
    );
    return portalTarget ? createPortal(layer, portalTarget) : layer;
}

// ============================================
// DRAWER SECTION (for organizing content)
// ============================================

interface DrawerSectionProps {
    title?: string;
    children: React.ReactNode;
    className?: string;
}

export function DrawerSection({ title, children, className }: DrawerSectionProps) {
    return (
        <section className={cn("space-y-3", className)}>
            {title && <h3 className="text-[13px] font-medium leading-5 text-ink-3">{title}</h3>}
            {children}
        </section>
    );
}

// ============================================
// DRAWER FIELD (for displaying info)
// ============================================

interface DrawerFieldProps {
    label: string;
    value: React.ReactNode;
    icon?: React.ReactNode;
    className?: string;
}

export function DrawerField({ label, value, icon, className }: DrawerFieldProps) {
    return (
        <div className={cn("flex items-start gap-3", className)}>
            {icon && (
                <div className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2">
                    {icon}
                </div>
            )}
            <div className="min-w-0 flex-1">
                <p className="text-[12px] text-ink-3">{label}</p>
                <div className="text-[14px] text-ink">
                    {value || <span className="text-ink-4">Non renseigné</span>}
                </div>
            </div>
        </div>
    );
}

export default Drawer;
