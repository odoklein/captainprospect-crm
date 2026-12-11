"use client";

import { Suspense } from "react";
import { PhonePrefsPanel } from "@/components/settings/PhonePrefsPanel";
import { MySignatureCard } from "@/components/settings/MySignatureCard";
import { SettingsPage } from "@/components/settings/SettingsUI";
import { ShortcutsPanel } from "@/components/settings/ShortcutsPanel";
import { ManagerSetCard, PersonalInfoCard, ProfileHero, SecuritySection } from "@/components/settings/AccountPanels";

// ============================================
// /sdr/settings — personal settings of SDRs, Bookers and BDs, on one page.
// What an SDR changes every day (pause the line, switch headset, allow alerts)
// is on the sidebar avatar; what the manager sets is one read-only card in the
// profile. What is left is written once: hence no section navigation.
// ?section= (from the account menu) scrolls to a section; old ids still land.
// ============================================

function SdrSettings() {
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
                            <ManagerSetCard />
                        </>
                    ),
                },
                { id: "signature", label: "Signature email", description: "Votre poste et la signature ajoutée sous vos emails.", content: <MySignatureCard /> },
                { id: "telephone", label: "Ma ligne", description: "Votre numéro, votre messagerie et vos alertes d'appel.", content: <PhonePrefsPanel /> },
                {
                    id: "raccourcis",
                    label: "Raccourcis clavier",
                    description: "Les touches qui agissent seules sur le poste d'appel, et comment les couper.",
                    content: <ShortcutsPanel />,
                },
                { id: "securite", label: "Sécurité", content: <SecuritySection /> },
            ]}
            aliases={{ journee: "profil", alertes: "telephone" }}
        />
    );
}

export default function SdrSettingsPage() {
    return (
        <Suspense fallback={null}>
            <SdrSettings />
        </Suspense>
    );
}
