"use client";

import { CallingAppShell } from "@/components/layout/CallingAppShell";
import { BD_NAV } from "@/lib/navigation/config";

export default function BDLayout({ children }: { children: React.ReactNode }) {
    return (
        <CallingAppShell
            allowedRoles={["BUSINESS_DEVELOPER"]}
            customNavigation={BD_NAV}
        >
            {children}
        </CallingAppShell>
    );
}
