"use client";

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { AppLayoutShell } from "@/components/layout/AppLayoutShell";
import { CLIENT_NAV } from "@/lib/navigation/config";
import ClientSupportRoot from "@/components/support/ClientSupportRoot";
import { PortalAccessGate } from "@/components/client/PortalAccessGate";
import { MeetingFeedbackReminder } from "@/components/portal/MeetingFeedbackReminder";
import { Button, EmptyState } from "@/components/ui";
import { EyeOff } from "@/components/icons";
import { navigationFor, portalPageIsOpen } from "@/lib/client-portal/access";
import { usePortalAccess } from "@/lib/client-portal/use-portal-access";
import { openClientSupport } from "@/lib/support/events";

export default function ClientLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();
    const { data: access } = usePortalAccess();
    const closed = access ? !portalPageIsOpen(pathname, access) : false;
    const navigation = useMemo(() => navigationFor(CLIENT_NAV, access, pathname), [access, pathname]);

    return (
        <AppLayoutShell
            allowedRoles={["CLIENT", "COMMERCIAL"]}
            customNavigation={navigation}
        >
            {/* Entry screen "Vérification de votre accès" — real checks, once per session. */}
            <PortalAccessGate />
            {/* « Mon avis » owed on past RDVs: modal once per session + banner. */}
            <MeetingFeedbackReminder portal="client" />
            {closed ? (
                <EmptyState
                    icon={EyeOff}
                    title="Cette page n'est pas activée pour votre espace"
                    description="Votre équipe peut l'ouvrir pour vous."
                    action={<Button onClick={openClientSupport}>Contacter l&apos;équipe</Button>}
                />
            ) : children}
            {/* Support panel, opened by « Contacter l'équipe » from every /client/* route. */}
            <ClientSupportRoot />
        </AppLayoutShell>
    );
}
