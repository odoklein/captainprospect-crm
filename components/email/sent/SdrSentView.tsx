"use client";

import { PhoneCall } from "@/components/icons";
import { ButtonLink } from "@/components/ui";
import { EmailHubPage } from "@/components/email/EmailHubPage";
import { SentEmailsView } from "./SentEmailsView";
import { ToSendPanel } from "./ToSendPanel";

// The hub's « Écrire » (EmailHubLayout) is this page's one primary action;
// going back to the calling screen is a secondary one.
const callScreenLink = (
    <ButtonLink
        href="/sdr/action"
        variant="secondary"
        size="sm"
        leftIcon={<PhoneCall className="size-4" absoluteStrokeWidth aria-hidden />}
        className="active:scale-[0.96]"
    >
        Ouvrir le poste d&apos;appel
    </ButtonLink>
);

/** /sdr/emails/sent — the emails I sent. */
export default function SdrSentView() {
    return (
        <SentEmailsView
            scope="sdr"
            title="Mes envois"
            description="Les emails que vous avez envoyés."
            actions={callScreenLink}
            emptyHint={{
                title: "Aucun email envoyé pour l'instant",
                description: "Envoyez un email depuis le poste d'appel (résultat « Mail envoyé ») : il apparaîtra ici.",
                action: callScreenLink,
            }}
            frame={({ actions, children }) => (
                <EmailHubPage title="Mes envois" description="Les emails que vous avez envoyés : statut, ouvertures et réponses." actions={actions}>
                    {/* Promised on the phone, not sent yet */}
                    <ToSendPanel />
                    {children}
                </EmailHubPage>
            )}
        />
    );
}
