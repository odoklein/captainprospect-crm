"use client";

import { useEffect, useMemo } from "react";
import { usePathname } from "next/navigation";
import { usePermissions } from "@/lib/permissions/PermissionProvider";
import type { NavItem, NavSection } from "@/lib/navigation/config";
import { findActiveNav, writeLastTab } from "@/lib/navigation/active";
import { TopbarTabs, TopbarTitle } from "./Topbar";

interface SectionTabsProps {
    navigation: NavSection[];
    /** Page name shown when the page is not in the navigation. */
    fallback: string;
}

/**
 * Where you are, in the top bar: the section's name and one tab per page when it has several,
 * the page's name otherwise.
 */
export function SectionTabs({ navigation, fallback }: SectionTabsProps) {
    const pathname = usePathname();
    const { hasPermission, isLoading } = usePermissions();
    const active = useMemo(
        // Until the permissions arrive, name the page we are on rather than its URL.
        () => findActiveNav(navigation, pathname, (leaf) => isLoading || !leaf.permission || hasPermission(leaf.permission)),
        [navigation, pathname, hasPermission, isLoading],
    );

    // The hub reopens on this tab next time it is clicked in the sidebar.
    useEffect(() => {
        if (active?.child) writeLastTab(active.item, active.child.href);
    }, [active]);

    if (!active) return <TopbarTitle>{fallback}</TopbarTitle>;

    const { item, child } = active;
    // The other tabs wait for the permissions: none appears to be taken away a moment later.
    const tabs = (item.children ?? []).filter((c: NavItem) => (isLoading ? c === child : !c.permission || hasPermission(c.permission)));

    if (tabs.length <= 1 && !isLoading) return <TopbarTitle title={item.description}>{item.label}</TopbarTitle>;

    // « Clients › Clients » says it twice: the tab is enough.
    const namedByTab = item.children?.some((c) => c.label === item.label);

    return (
        <>
            {!namedByTab && <TopbarTitle title={item.description}>{item.label}</TopbarTitle>}
            {tabs.length > 0 && (
                <TopbarTabs
                    label={`${item.label} : pages`}
                    tabs={tabs.map((t) => ({ href: t.href, label: t.label, description: t.description, badge: t.badge, current: t === child }))}
                />
            )}
        </>
    );
}
