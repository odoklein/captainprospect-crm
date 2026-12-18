// ============================================
// NAVIGATION × LICENSE FEATURES (pure) — leave out the entries a switched-off feature closes.
//
// The pages themselves are closed by the middleware (lib/license/gates PAGE_GATES); this
// keeps the menus from offering them. Same list, so a page gate and its menu entry can't
// drift apart. A missing feature key means enabled: stock instances keep every entry.
// ============================================

import { blockedPageRedirect } from "@/lib/license/gates";
import type { LicenseFeature } from "@/lib/license/resolve";
import type { NavItem, NavSection } from "./config";

export type FeatureMap = Partial<Record<LicenseFeature, boolean>>;

/** False when a switched-off feature closes the page this link opens (query and hash ignored). */
export function isHrefOpen(href: string, features: FeatureMap): boolean {
    const path = href.split(/[?#]/)[0] || href;
    return blockedPageRedirect(path, features) === null;
}

/** The label an item shows with these features (see NavItem.labelWithout). */
function labelFor(item: NavItem, features: FeatureMap): string {
    if (!item.labelWithout) return item.label;
    for (const [feature, label] of Object.entries(item.labelWithout) as [LicenseFeature, string][]) {
        if (features[feature] === false && label) return label;
    }
    return item.label;
}

function filterItem(item: NavItem, features: FeatureMap): NavItem | null {
    if (item.children?.length) {
        const children = item.children.map((c) => filterItem(c, features)).filter((c): c is NavItem => !!c);
        if (!children.length) return null;
        // A hub opens on its own href: when that page is closed, open on the first page left.
        const href = isHrefOpen(item.href, features) ? item.href : children[0].href;
        return { ...item, href, label: labelFor(item, features), children };
    }
    if (!isHrefOpen(item.href, features)) return null;
    const label = labelFor(item, features);
    return label === item.label ? item : { ...item, label };
}

/**
 * The navigation without the entries closed by a switched-off feature. Returns the same
 * array when nothing is off, so stock instances get exactly today's objects.
 */
export function filterNavByFeatures(sections: NavSection[], features: FeatureMap): NavSection[] {
    if (!Object.values(features).some((on) => on === false)) return sections;
    return sections
        .map((s) => ({ ...s, items: s.items.map((i) => filterItem(i, features)).filter((i): i is NavItem => !!i) }))
        .filter((s) => s.items.length > 0);
}
