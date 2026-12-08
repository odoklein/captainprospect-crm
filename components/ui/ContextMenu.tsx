"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

// ============================================
// TYPES
// ============================================

interface ContextMenuItem {
    label: string;
    /** What choosing it leads to, under the label. */
    description?: string;
    icon: ReactNode;
    onClick: () => void;
    variant?: "default" | "danger";
    disabled?: boolean;
    divider?: boolean;
}

interface ContextMenuProps {
    items: ContextMenuItem[];
    position: { x: number; y: number } | null;
    onClose: () => void;
    /** Name read by screen readers. */
    label?: string;
}

// ============================================
// CONTEXT MENU COMPONENT
// Opens with the focus on its first item; arrows, Début and Fin move, Échap and
// Tab close, and the focus goes back where it was.
// ============================================

export function ContextMenu(props: ContextMenuProps) {
    return props.position ? <MenuPanel {...props} position={props.position} /> : null;
}

function MenuPanel({ items, position, onClose, label = "Actions" }: ContextMenuProps & { position: { x: number; y: number } }) {
    const menuRef = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState({ left: position.x, top: position.y });

    // Measured, then kept inside the window.
    useLayoutEffect(() => {
        const box = menuRef.current;
        if (!box) return;
        setPlace({
            left: Math.max(8, Math.min(position.x, window.innerWidth - box.offsetWidth - 8)),
            top: Math.max(8, Math.min(position.y, window.innerHeight - box.offsetHeight - 8)),
        });
    }, [position.x, position.y]);

    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        const menu = menuRef.current;
        menu?.querySelector<HTMLElement>("[role=menuitem]:not([disabled])")?.focus({ preventScroll: true });
        return () => {
            const now = document.activeElement;
            // Only if nothing else (a dialog the item opened) took the focus meanwhile.
            if (!now || now === document.body || menu?.contains(now)) before?.focus?.({ preventScroll: true });
        };
    }, []);

    useEffect(() => {
        const onDown = (e: globalThis.MouseEvent) => {
            if (!menuRef.current?.contains(e.target as Node)) onClose();
        };
        const onKey = (e: globalThis.KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [onClose]);

    const onKeyDown = (e: KeyboardEvent) => {
        // The page behind has its own j / k / Entrée.
        e.stopPropagation();
        if (e.key === "Escape" || e.key === "Tab") {
            e.preventDefault();
            onClose();
            return;
        }
        const choices = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([disabled])") ?? [])];
        const at = choices.indexOf(document.activeElement as HTMLElement);
        const next =
            e.key === "ArrowDown" ? (at + 1) % choices.length
            : e.key === "ArrowUp" ? (at - 1 + choices.length) % choices.length
            : e.key === "Home" ? 0
            : e.key === "End" ? choices.length - 1
            : -1;
        if (next < 0) return;
        e.preventDefault();
        choices[next]?.focus();
    };

    return createPortal(
        <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            onKeyDown={onKeyDown}
            className="fixed z-[100] w-max min-w-[190px] max-w-[320px] rounded-xl border border-line bg-surface p-1 shadow-lg animate-in fade-in zoom-in-95 duration-100 motion-reduce:animate-none"
            style={place}
        >
            {items.map((item, index) => (
                <div key={index} role="none">
                    {item.divider && index > 0 && <div role="separator" className="mx-1 my-1 h-px bg-line-subtle" />}
                    <button
                        type="button"
                        role="menuitem"
                        tabIndex={-1}
                        onClick={(e) => {
                            e.stopPropagation();
                            item.onClick();
                            onClose();
                        }}
                        disabled={item.disabled}
                        className={cn(
                            "flex w-full gap-3 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors disabled:cursor-not-allowed disabled:text-ink-4",
                            item.description ? "items-start" : "items-center",
                            item.variant === "danger" ? "text-danger-ink enabled:hover:bg-danger-soft focus:bg-danger-soft" : "text-ink-2 enabled:hover:bg-surface-2 focus:bg-surface-2",
                        )}
                    >
                        {item.icon}
                        <span className="min-w-0">
                            <span className={cn("block", item.description && "font-medium text-ink")}>{item.label}</span>
                            {item.description && <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-3">{item.description}</span>}
                        </span>
                    </button>
                </div>
            ))}
        </div>,
        document.body,
    );
}

// ============================================
// HOOK FOR CONTEXT MENU
// ============================================

export function useContextMenu() {
    const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
    const [contextData, setContextData] = useState<any>(null);

    const handleContextMenu = (e: MouseEvent, data?: any) => {
        e.preventDefault();
        // From a button (mouse or keyboard): under it. From a right click: at the pointer.
        if (e.type === "click") {
            const box = e.currentTarget.getBoundingClientRect();
            setPosition({ x: box.left, y: box.bottom + 4 });
        } else setPosition({ x: e.clientX, y: e.clientY });
        setContextData(data);
    };

    const close = () => {
        setPosition(null);
        setContextData(null);
    };

    return {
        position,
        contextData,
        handleContextMenu,
        close,
    };
}
