"use client";

import { usePathname } from "next/navigation";
import { TopbarTabs } from "@/components/layout/Topbar";

const pages = [
    { href: "/sdr/action", label: "Appeler" },
    { href: "/sdr/appels", label: "Mes appels" },
];

export function CallingWorkspaceNav() {
    const pathname = usePathname();
    return <TopbarTabs label="Espace d’appel" tabs={pages.map((p) => ({ ...p, current: pathname === p.href }))} />;
}
