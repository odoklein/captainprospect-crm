"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { usePathname } from "next/navigation";

interface SidebarContextValue {
    isCollapsed: boolean;
    isMobileOpen: boolean;
    isHovering: boolean;
    isExpanded: boolean;
    searchOpen: boolean;
    openSearch: () => void;
    closeSearch: () => void;
    toggleCollapsed: () => void;
    setCollapsed: (collapsed: boolean) => void;
    openMobile: () => void;
    closeMobile: () => void;
    toggleMobile: () => void;
    setHovering: (hovering: boolean) => void;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

const SIDEBAR_COLLAPSED_KEY = "cp_sidebar_collapsed";
// Captain AI has its own side panel, so the menu starts closed there. Its state is
// remembered apart: opening the chat never folds the menu of the other pages.
const ASSISTANT_PATH = "/manager/assistant";
const ASSISTANT_COLLAPSED_KEY = "cp_sidebar_collapsed:assistant";

interface SidebarProviderProps {
    children: React.ReactNode;
    defaultCollapsed?: boolean;
}

export function SidebarProvider({
    children,
    defaultCollapsed = false,
}: SidebarProviderProps) {
    const onAssistant = usePathname() === ASSISTANT_PATH;
    const [pagesCollapsed, setPagesCollapsed] = useState(defaultCollapsed);
    const [assistantCollapsed, setAssistantCollapsed] = useState(true);
    const isCollapsed = onAssistant ? assistantCollapsed : pagesCollapsed;
    const setIsCollapsed = onAssistant ? setAssistantCollapsed : setPagesCollapsed;
    const [isMobileOpen, setIsMobileOpen] = useState(false);
    const [isHovering, setIsHovering] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [isHydrated, setIsHydrated] = useState(false);
    const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const isExpanded = !isCollapsed || isHovering;

    useEffect(() => {
        const stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
        if (stored !== null) {
            setPagesCollapsed(stored === "true");
        }
        const storedAssistant = localStorage.getItem(ASSISTANT_COLLAPSED_KEY);
        if (storedAssistant !== null) {
            setAssistantCollapsed(storedAssistant === "true");
        }
        setIsHydrated(true);
    }, []);

    useEffect(() => {
        if (isHydrated) {
            localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(pagesCollapsed));
            localStorage.setItem(ASSISTANT_COLLAPSED_KEY, String(assistantCollapsed));
        }
    }, [pagesCollapsed, assistantCollapsed, isHydrated]);

    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth >= 1024 && isMobileOpen) {
                setIsMobileOpen(false);
            }
        };
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, [isMobileOpen]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                if (searchOpen) {
                    setSearchOpen(false);
                    e.preventDefault();
                } else if (isMobileOpen) {
                    setIsMobileOpen(false);
                }
                return;
            }
            if ((e.metaKey || e.ctrlKey) && e.key === "k") {
                e.preventDefault();
                setSearchOpen((prev) => !prev);
                return;
            }
            if ((e.metaKey || e.ctrlKey) && e.key === "b") {
                e.preventDefault();
                setIsCollapsed((prev) => !prev);
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [isMobileOpen, searchOpen, setIsCollapsed]);

    const toggleCollapsed = useCallback(() => {
        setIsCollapsed((prev) => !prev);
        setIsHovering(false);
    }, [setIsCollapsed]);

    const setCollapsed = useCallback((collapsed: boolean) => {
        setIsCollapsed(collapsed);
    }, [setIsCollapsed]);

    const openMobile = useCallback(() => {
        setIsMobileOpen(true);
    }, []);

    const closeMobile = useCallback(() => {
        setIsMobileOpen(false);
    }, []);

    const toggleMobile = useCallback(() => {
        setIsMobileOpen((prev) => !prev);
    }, []);

    const openSearch = useCallback(() => setSearchOpen(true), []);
    const closeSearch = useCallback(() => setSearchOpen(false), []);

    const handleSetHovering = useCallback((hovering: boolean) => {
        if (!isCollapsed) return;
        if (hoverTimeoutRef.current) {
            clearTimeout(hoverTimeoutRef.current);
        }
        if (hovering) {
            hoverTimeoutRef.current = setTimeout(() => {
                setIsHovering(true);
            }, 200);
        } else {
            hoverTimeoutRef.current = setTimeout(() => {
                setIsHovering(false);
            }, 150);
        }
    }, [isCollapsed]);

    useEffect(() => {
        return () => {
            if (hoverTimeoutRef.current) {
                clearTimeout(hoverTimeoutRef.current);
            }
        };
    }, []);

    const contextValue = useMemo<SidebarContextValue>(
        () => ({
            isCollapsed,
            isMobileOpen,
            isHovering,
            isExpanded,
            searchOpen,
            openSearch,
            closeSearch,
            toggleCollapsed,
            setCollapsed,
            openMobile,
            closeMobile,
            toggleMobile,
            setHovering: handleSetHovering,
        }),
        [isCollapsed, isMobileOpen, isHovering, isExpanded, searchOpen, openSearch, closeSearch, toggleCollapsed, setCollapsed, openMobile, closeMobile, toggleMobile, handleSetHovering]
    );

    return (
        <SidebarContext.Provider value={contextValue}>
            {children}
        </SidebarContext.Provider>
    );
}

export function useSidebar(): SidebarContextValue {
    const context = useContext(SidebarContext);
    if (!context) {
        throw new Error("useSidebar must be used within a SidebarProvider");
    }
    return context;
}

export default SidebarProvider;
