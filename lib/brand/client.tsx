"use client";

// ============================================
// BRAND (client) — the runtime brand inside client components.
//
//   const b = useBrand();         b.name, b.palette, b.logos.full…
//   const { url } = useBrandHelpers();  url("/client/portal")
//
// The root layout resolves the brand on the server (getBrand) and wraps the
// tree in <BrandProvider>. Outside a provider, useBrand() returns the config
// brand, so a component rendered in isolation still works.
// ============================================

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { brand as defaultBrand } from "./index";
import {
    brandIcsProdIdOf,
    brandRoleLabelOf,
    brandRoleLabelPluralOf,
    brandSenderOf,
    brandTitleOf,
    brandUrlOf,
    withBrandRoleLabels,
} from "./resolve";
import type { Brand } from "./types";

const BrandContext = createContext<Brand>(defaultBrand);

export function BrandProvider({ brand, children }: { brand: Brand; children: ReactNode }) {
    return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}

export function useBrand(): Brand {
    return useContext(BrandContext);
}

/** brandUrl / brandSender / brandIcsProdId / brandTitle bound to the runtime brand. */
export function useBrandHelpers() {
    const b = useBrand();
    return useMemo(
        () => ({
            brand: b,
            url: (path = "/") => brandUrlOf(b, path),
            sender: (address?: string) => brandSenderOf(b, address ?? b.email.notificationsAddress),
            icsProdId: (kind = "RDV") => brandIcsProdIdOf(b, kind),
            title: (page?: string) => brandTitleOf(b, page),
        }),
        [b],
    );
}

/**
 * Role names as this instance says them (BrandSettings.roleLabels). Each call passes the
 * label the screen showed before, which is what a stock instance keeps:
 *   const roles = useRoleLabels();
 *   roles.label("MANAGER", "Manager")      "Chef de mission" where the instance renames it
 *   roles.plural("MANAGER", "Managers")
 *   roles.map(ROLE_LABELS)                  the screen's own map with the renamed roles laid over
 */
export function useRoleLabels() {
    const b = useBrand();
    return useMemo(
        () => ({
            label: (role: string, fallback: string) => brandRoleLabelOf(b, role, fallback),
            plural: (role: string, fallback: string) => brandRoleLabelPluralOf(b, role, fallback),
            map: <T extends Record<string, string>>(labels: T) => withBrandRoleLabels(b, labels),
        }),
        [b],
    );
}
