"use client";

// ============================================
// LICENSE FEATURES (client) — which license features this instance has, in client components.
//
//   const staffing = useFeatureEnabled("staffing");   hide a menu entry, a screen, a field
//   const features = useLicenseFeatures();            pass the map to a pure filter
//
// The root layout reads the license on the server and wraps the tree in
// <LicenseFeaturesProvider>, so the server render and the first client render agree: a
// switched-off entry is never drawn and then removed. Outside a provider the value comes
// from the runtime config script (window), then "everything on". A missing key means
// enabled, as in lib/license/resolve: an instance whose license predates a feature keeps it.
// ============================================

import { createContext, useContext, type ReactNode } from "react";
import type { LicenseFeature } from "@/lib/license/resolve";
import { getRuntimeConfig } from "./client";
import type { LicenseFeatureMap } from "./types";

const LicenseFeaturesContext = createContext<LicenseFeatureMap | null>(null);

export function LicenseFeaturesProvider({ features, children }: { features: LicenseFeatureMap; children: ReactNode }) {
    return <LicenseFeaturesContext.Provider value={features}>{children}</LicenseFeaturesContext.Provider>;
}

export function useLicenseFeatures(): LicenseFeatureMap {
    return useContext(LicenseFeaturesContext) ?? getRuntimeConfig().licenseFeatures ?? {};
}

/** False only when the license switches the feature off explicitly. */
export function isFeatureOn(features: LicenseFeatureMap, feature: LicenseFeature): boolean {
    return features[feature] !== false;
}

export function useFeatureEnabled(feature: LicenseFeature): boolean {
    return isFeatureOn(useLicenseFeatures(), feature);
}
