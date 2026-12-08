import type { NavSection } from "@/lib/navigation/config";

/**
 * What a client may open in « Prospects ». The manager switches the first two on
 * in the client drawer (Matrice de permissions); both are off until then.
 * The APIs enforce them (access.server.ts), the menu only follows.
 */
export interface PortalAccess {
    portalShowDatabase: boolean;
    portalShowCallHistory: boolean;
    portalAllowExport: boolean;
    /** An email was sent for the client, or a campaign is linked to it. */
    hasEmails: boolean;
}

export const NO_PORTAL_ACCESS: PortalAccess = {
    portalShowDatabase: false,
    portalShowCallHistory: false,
    portalAllowExport: false,
    hasEmails: false,
};

const GUARDED: Record<string, (access: PortalAccess) => boolean> = {
    "/client/portal/database": (a) => a.portalShowDatabase,
    "/client/portal/activite": (a) => a.portalShowCallHistory,
    "/client/portal/emailing": (a) => a.hasEmails,
};

/** False only for a page the client's access closes. Emails stay reachable by link: an empty page leaks nothing. */
export function portalPageIsOpen(pathname: string, access: PortalAccess): boolean {
    if (pathname === "/client/portal/emailing") return true;
    return GUARDED[pathname]?.(access) ?? true;
}

/**
 * The client's menu. Until the access is known, a guarded tab only shows when it
 * is the page already open, so none appears to be taken away a moment later.
 */
export function navigationFor(navigation: NavSection[], access: PortalAccess | undefined, pathname: string): NavSection[] {
    const canOpen = (href: string) => !GUARDED[href] || href === pathname || (access ? GUARDED[href](access) : false);
    return navigation.map((section) => ({
        ...section,
        items: section.items.map((item) => (item.children ? { ...item, children: item.children.filter((c) => canOpen(c.href)) } : item)),
    }));
}
