"use client";

import { Suspense } from "react";
import { useSession } from "next-auth/react";
import { Shimmer } from "@/components/accueil/AccueilUI";
import { SettingsPage } from "@/components/settings/SettingsUI";
import { AgendasPanel } from "@/components/booking/AgendasPanel";
import {
    ClientNotificationsSection, PersonalInfoCard, ProfileHero, SecuritySection,
} from "@/components/settings/AccountPanels";

// ============================================
// /client/portal/settings — the client's account: profile, the calendars of
// the company and its commercials, notification preferences, security.
// ============================================


function ClientSettings() {
    const { data: session } = useSession();
    const clientId = (session?.user as { clientId?: string | null } | undefined)?.clientId;

    return (
        <SettingsPage
            title="Paramètres"
            sections={[
                {
                    id: "profil",
                    label: "Profil",
                    content: (
                        <>
                            <ProfileHero />
                            <PersonalInfoCard />
                        </>
                    ),
                },
                {
                    id: "agendas",
                    label: "Agendas",
                    description: "Les liens que notre équipe utilise pour réserver vos rendez-vous.",
                    content: clientId
                        ? <AgendasPanel clientId={clientId} mode="client" />
                        : <Shimmer className="h-[180px] rounded-3xl" />,
                },
                { id: "notifications", label: "Notifications", content: <ClientNotificationsSection /> },
                { id: "securite", label: "Sécurité", content: <SecuritySection /> },
            ]}
        />
    );
}

export default function ClientPortalSettingsPage() {
    return (
        <Suspense fallback={null}>
            <ClientSettings />
        </Suspense>
    );
}
