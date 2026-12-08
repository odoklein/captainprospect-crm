"use client";

import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import type { PortalAccess } from "./access";

/** The client's access to « Prospects », shared by the menu and the pages. */
export function usePortalAccess() {
    const { data: session } = useSession();
    const isClient = session?.user?.role === "CLIENT";
    return useQuery({
        queryKey: ["client", "portal-access", session?.user?.id ?? ""],
        enabled: isClient,
        staleTime: 5 * 60_000,
        queryFn: async ({ signal }): Promise<PortalAccess> => {
            const res = await fetch("/api/client/portal/settings", { signal });
            const json = await res.json();
            if (!json.success) throw new Error(json.error ?? "Accès indisponible");
            return json.data;
        },
    });
}
