"use client";

import { CallingAppShell } from "@/components/layout/CallingAppShell";
import { MANAGER_NAV } from "@/lib/navigation/config";

export default function ManagerLayout({ children }: { children: React.ReactNode }) {
    return (
        <CallingAppShell
            allowedRoles={["MANAGER"]}
            customNavigation={MANAGER_NAV}
        >
            {children}
        </CallingAppShell>
    );
}
