// User roles in the system
import { brand as defaultBrand, type Brand } from "@/lib/brand";
import { RESULT_LABELS } from "@/lib/statuses/catalog";
export type UserRole =
    | "SDR"
    | "BOOKER"
    | "MANAGER"
    | "CLIENT"
    | "DEVELOPER"
    | "BUSINESS_DEVELOPER";

// Communication channels
export type Channel = "CALL" | "EMAIL" | "LINKEDIN";

// List source types
export type ListType = "SUZALI" | "CLIENT" | "MIXED";

// Contact/Company completeness
export type CompletenessStatus = "INCOMPLETE" | "PARTIAL" | "ACTIONABLE";

// SDR action results (PRD Section 7)
export type ActionResult =
    | "NO_RESPONSE"
    | "BAD_CONTACT"
    | "BARRAGE_STANDARD"
    | "NUMERO_KO"
    | "INTERESTED"
    | "CALLBACK_REQUESTED"
    | "MEETING_BOOKED"
    | "MEETING_CANCELLED"
    | "INVALIDE"
    | "DISQUALIFIED"
    | "ENVOIE_MAIL"
    | "MAIL_ENVOYE"
    | "CONNECTION_SENT"
    | "MESSAGE_SENT"
    | "REPLIED"
    | "NOT_INTERESTED"
    | "REFUS"
    | "REFUS_ARGU"
    | "REFUS_CATEGORIQUE"
    | "RELANCE"
    | "RAPPEL"
    | "GERE_PAR_SIEGE"
    | "FAUX_NUMERO"
    | "PROJET_A_SUIVRE"
    | "MAUVAIS_INTERLOCUTEUR"
    | "MAIL_UNIQUEMENT"
    | "BARRAGE_SECRETAIRE"
    | "MAIL_DOC"
    | "HORS_CIBLE";

// Opportunity urgency levels
export type Urgency = "SHORT" | "MEDIUM" | "LONG";

// Labels for displaying in UI (fallback when config API unavailable)
/** Label of every stored result. Older codes read under the status that replaced them (lib/statuses/catalog.ts). */
export const ACTION_RESULT_LABELS: Record<string, string> = RESULT_LABELS;

export const CHANNEL_LABELS: Record<Channel, string> = {
    CALL: "Appel",
    EMAIL: "Email",
    LINKEDIN: "LinkedIn",
};

export const URGENCY_LABELS: Record<Urgency, string> = {
    SHORT: "Court terme",
    MEDIUM: "Moyen terme",
    LONG: "Long terme",
};

/** List type labels in the given brand (server: getBrand(), client: useBrand()). SUZALI = the agency's own lists. */
export function listTypeLabels(brand: Brand = defaultBrand): Record<ListType, string> {
    return {
        SUZALI: `Liste ${brand.companyShortName}`,
        CLIENT: "Liste Client",
        MIXED: "Liste mixte",
    };
}

/** Default-brand snapshot; prefer listTypeLabels(brand). */
export const LIST_TYPE_LABELS: Record<ListType, string> = listTypeLabels();

export const STATUS_LABELS: Record<CompletenessStatus, string> = {
    INCOMPLETE: "Incomplet",
    PARTIAL: "Partiel",
    ACTIONABLE: "Actionnable",
};
