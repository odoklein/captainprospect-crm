// ============================================
// INTEGRATION KEYS — catalog of the third-party keys an agency can change
// after its CRM is created (BYOK). Pure: safe to import anywhere.
//
// Two kinds of configuration, never mixed:
//   • fixed at creation (container env, written once by provisioning):
//     DATABASE_URL, NEXTAUTH_SECRET, ENCRYPTION_KEY, INSTANCE_ID, MINIO_*…
//     Changing one means a redeploy, and ENCRYPTION_KEY can never change
//     (it seals the keys below).
//   • changeable (this catalog): stored encrypted in the agency's database,
//     edited from the Console or from Paramètres → Intégrations, live in
//     about a second, no restart.
//
// Read a key with integrationKey("OPENAI_API_KEY") (lib/integrations/keys).
// A stored value wins over the container env; with neither, the feature is off.
// ============================================

export type IntegrationGroup = "ai" | "telephony" | "meetings" | "data";

export interface IntegrationKeyDef {
    /** Env-style name, also the name in the store. */
    name: string;
    label: string;
    group: IntegrationGroup;
    /** What stops working without it, in the user's words. */
    usedFor: string;
    placeholder?: string;
    docsUrl?: string;
}

export const INTEGRATION_GROUPS: Record<IntegrationGroup, { label: string; hint: string }> = {
    ai: { label: "Intelligence artificielle", hint: "Assistant, fiches, analyses et rédaction" },
    telephony: { label: "Téléphonie", hint: "Téléphone intégré (Twilio, Kavkom), lignes Allo et Onoff, statistiques d'appels et enregistrements" },
    meetings: { label: "Enregistreurs de réunions", hint: "Importer un appel de closing dans « Nouveau client »" },
    data: { label: "Données & prospection", hint: "Sourcing, enrichissement, recherche d'entreprises" },
};

export const INTEGRATION_KEYS = [
    {
        name: "OPENAI_API_KEY",
        label: "OpenAI",
        group: "ai",
        usedFor: "Assistant manager, fiches RDV, Analyse IA, rédaction d'emails, transcription des appels",
        placeholder: "sk-…",
        docsUrl: "https://platform.openai.com/api-keys",
    },
    {
        name: "GEMINI_API_KEY",
        label: "Google Gemini",
        group: "ai",
        usedFor: "Essayé en premier pour les scripts, les CR et l'extraction de tâches (OpenAI prend le relais)",
        placeholder: "AIza…",
        docsUrl: "https://aistudio.google.com/app/apikey",
    },
    {
        name: "DEEPSEEK_API_KEY",
        label: "DeepSeek",
        group: "ai",
        usedFor:
            "Tâches IA de fond (synthèses, bilans) et réponses rapides de l'assistant. Les données CRM ne lui sont envoyées que via un point d'accès hébergé en UE (DEEPSEEK_BASE_URL + DEEPSEEK_RESIDENCY=eu) ; sinon, enrichissement public uniquement",
        placeholder: "sk-…",
        docsUrl: "https://platform.deepseek.com/api_keys",
    },
    {
        name: "TAILEE_API_KEY",
        label: "tailee",
        group: "ai",
        usedFor:
            "Pilote tailee : utilisée seulement si l'instance a AI_GATEWAY=tailee. L'assistant et les fiches RDV passent alors par tailee au lieu d'OpenAI. Une clé d'équipe par environnement",
        placeholder: "TL-…",
        docsUrl: "https://console.tailee.ai",
    },
    // Not a secret: which model the call features use. Switching back is
    // changing this one value (live in about a second, no redeploy).
    {
        name: "CALL_AI_MODEL",
        label: "Modèle IA des appels",
        group: "ai",
        usedFor:
            "Résumé de fin d'appel, résultat suggéré sous l'île d'appel et brief avant l'appel. « deepseek-chat » pour DeepSeek, « gpt-4o » pour OpenAI (défaut si vide). Si DeepSeek échoue ou n'est pas autorisé pour les données CRM, OpenAI prend le relais",
        placeholder: "deepseek-chat ou gpt-4o",
    },
    {
        name: "ALLO_API_KEY",
        label: "Allo — clé API",
        group: "telephony",
        usedFor: "Statistiques d'appels, écoute des enregistrements, enrichissement des appels",
    },
    {
        name: "ALLO_WEBHOOK_SECRET",
        label: "Allo — secret du webhook",
        group: "telephony",
        usedFor: "Accepter les appels envoyés par Allo en temps réel (/api/webhooks/allo)",
    },
    // Onoff Business (lib/onoff): the agency's own Onoff lines. Onoff pushes every call to
    // /api/webhooks/onoff with this key in X-API-KEY; calls then feed the « Onoff » call source.
    {
        name: "ONOFF_WEBHOOK_KEY",
        label: "Onoff — clé du webhook",
        group: "telephony",
        usedFor:
            "Recevoir les appels Onoff Business (durée, enregistrement) et les rattacher aux RDV. Collez la même clé dans Onoff → Intégrations → Webhook « Appels » (champ « Api key »)",
        placeholder: "24 caractères minimum, ex. généré par un gestionnaire de mots de passe",
        docsUrl: "https://docs.onoffbusiness.com/webhook/getting-started",
    },
    // Onoff public API (lib/onoff/api.ts), MAX plan only: imports past calls with Onoff's
    // AI summary and transcript, and signs fresh links to play their recordings.
    {
        name: "ONOFF_API_KEY",
        label: "Onoff — clé API (plan MAX)",
        group: "telephony",
        usedFor:
            "Récupérer l'historique des appels Onoff (enregistrements, résumés et transcriptions IA) et lire les enregistrements. Console Onoff → Intégrations → Clés API",
        placeholder: "Clé API Onoff",
        docsUrl: "https://docs.onoffbusiness.com/api/getting-started",
    },
    // Twilio (lib/telephony): in-app softphone. All six are needed for the « Appeler » button
    // to dial from the browser; with any missing, phone links fall back to tel: (Allo).
    {
        name: "TWILIO_ACCOUNT_SID",
        label: "Twilio — Account SID",
        group: "telephony",
        usedFor: "Téléphone intégré : appeler depuis le CRM (et lire les enregistrements Twilio)",
        placeholder: "AC…",
        docsUrl: "https://console.twilio.com/",
    },
    {
        name: "TWILIO_AUTH_TOKEN",
        label: "Twilio — Auth Token",
        group: "telephony",
        usedFor: "Vérifier les webhooks Twilio et lire les enregistrements",
        docsUrl: "https://console.twilio.com/",
    },
    {
        name: "TWILIO_API_KEY_SID",
        label: "Twilio — API Key SID",
        group: "telephony",
        usedFor: "Ouvrir la ligne du navigateur (jeton d'accès Voice)",
        placeholder: "SK…",
        docsUrl: "https://console.twilio.com/us1/account/keys-credentials/api-keys",
    },
    {
        name: "TWILIO_API_KEY_SECRET",
        label: "Twilio — API Key Secret",
        group: "telephony",
        usedFor: "Ouvrir la ligne du navigateur (jeton d'accès Voice)",
        docsUrl: "https://console.twilio.com/us1/account/keys-credentials/api-keys",
    },
    {
        name: "TWILIO_TWIML_APP_SID",
        label: "Twilio — TwiML App SID",
        group: "telephony",
        usedFor: "Router les appels sortants vers /api/webhooks/twilio/voice",
        placeholder: "AP…",
        docsUrl: "https://console.twilio.com/us1/develop/voice/manage/twiml-apps",
    },
    {
        name: "TWILIO_CALLER_ID",
        label: "Twilio — numéro sortant par défaut",
        group: "telephony",
        usedFor: "Numéro présenté aux prospects quand l'utilisateur n'a pas de numéro Twilio personnel",
        placeholder: "+33…",
        docsUrl: "https://console.twilio.com/us1/develop/phone-numbers/manage/incoming",
    },
    // Kavkom (lib/kavkom): French cloud PBX. With the token and the domain, « Appeler » in the CRM
    // rings the SDR's Kavkom app (or desk phone), then the prospect; every Kavkom call, recording and
    // transcript is pushed to /api/webhooks/kavkom with KAVKOM_WEBHOOK_SECRET in its headers.
    {
        name: "KAVKOM_API_TOKEN",
        label: "Kavkom — jeton API",
        group: "telephony",
        usedFor: "Appeler depuis le CRM via Kavkom (click-to-call), raccrocher, lister les extensions et lire les enregistrements. Kavkom → Réglages avancés → API",
        placeholder: "Jeton X-API-TOKEN",
        docsUrl: "https://help.kavkom.com/en/api-integration/kavkom-api/",
    },
    {
        name: "KAVKOM_DOMAIN_UUID",
        label: "Kavkom — domaine (domain_uuid)",
        group: "telephony",
        usedFor: "Identifie votre standard Kavkom dans chaque appel API",
        placeholder: "xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx",
        docsUrl: "https://help.kavkom.com/en/api-integration/kavkom-api/",
    },
    {
        name: "KAVKOM_SIP_WSS_URL",
        label: "Kavkom — adresse WebRTC (téléphone dans le CRM)",
        group: "telephony",
        usedFor:
            "Le téléphone Kavkom dans l'onglet du CRM (plus besoin de l'application Kavkom). Adresse wss:// fournie par le support Kavkom. Vide = les appels sonnent dans l'application Kavkom du SDR",
        placeholder: "wss://votre-domaine.kavkom.com:7443",
    },
    {
        name: "KAVKOM_SIP_DOMAIN",
        label: "Kavkom — domaine SIP (facultatif)",
        group: "telephony",
        usedFor: "Domaine sur lequel les extensions s'enregistrent, si Kavkom vous en donne un autre que celui de l'extension",
        placeholder: "votre-domaine.kavkom.com",
    },
    {
        name: "KAVKOM_WEBHOOK_SECRET",
        label: "Kavkom — secret du webhook",
        group: "telephony",
        usedFor:
            "Recevoir les appels Kavkom en direct (sonnerie, décroché, fin d'appel, enregistrement, transcription). Dans Kavkom → Intégrations → Webhook, ajoutez l'en-tête Authorization = « Bearer <ce secret> »",
        placeholder: "24 caractères minimum",
        docsUrl: "https://help.kavkom.com/en/integration-api/webhook-phone-system/",
    },
    // Note-takers (lib/notetakers): the « Appel enregistré » source of the « Nouveau client » wizard.
    {
        name: "MODJO_API_KEY",
        label: "Modjo",
        group: "meetings",
        usedFor: "Importer un appel Modjo (résumés, prochaines étapes, transcription) dans « Nouveau client »",
        docsUrl: "https://help.modjo.ai/en/articles/9310645-modjo-api",
    },
    {
        name: "CLAAP_API_KEY",
        label: "Claap",
        group: "meetings",
        usedFor: "Importer un enregistrement Claap (points clés, actions, transcription) dans « Nouveau client »",
        placeholder: "cla_…",
        docsUrl: "https://help.claap.io/en/articles/11833785-using-claap-s-api",
    },
    {
        name: "GRAIN_API_KEY",
        label: "Grain",
        group: "meetings",
        usedFor: "Importer un appel Grain (notes IA, transcription) dans « Nouveau client »",
        placeholder: "grain_pat_…",
        docsUrl: "https://grain.com/app/settings/account/integrations/personal_api",
    },
    {
        name: "FIREFLIES_API_KEY",
        label: "Fireflies",
        group: "meetings",
        usedFor: "Importer un appel Fireflies (résumé, actions, transcription) dans « Nouveau client »",
        docsUrl: "https://app.fireflies.ai/integrations/custom/fireflies",
    },
    {
        name: "FATHOM_API_KEY",
        label: "Fathom",
        group: "meetings",
        usedFor: "Importer un appel Fathom (résumé, actions, transcription) dans « Nouveau client »",
        docsUrl: "https://fathom.video/customize#api-access-header",
    },
    {
        name: "TLDV_API_KEY",
        label: "tl;dv",
        group: "meetings",
        usedFor: "Importer un appel tl;dv (notes, transcription) dans « Nouveau client »",
        docsUrl: "https://tldv.io/app/settings/personal-settings/api-keys",
    },
    {
        name: "SERPER_API_KEY",
        label: "Serper",
        group: "data",
        usedFor: "Sourcing Google Maps",
        docsUrl: "https://serper.dev/api-key",
    },
    {
        name: "APIFY_API_TOKEN",
        label: "Apify",
        group: "data",
        usedFor: "Sourcing Google Maps (si Serper n'est pas configuré)",
        placeholder: "apify_api_…",
    },
    {
        name: "APOLLO_API_KEY",
        label: "Apollo",
        group: "data",
        usedFor: "Recherche et enrichissement de contacts",
    },
    {
        name: "GOOGLE_PLACES_API_KEY",
        label: "Google Places",
        group: "data",
        usedFor: "Trouver le téléphone d'une entreprise",
        placeholder: "AIza…",
    },
    {
        name: "MAPBOX_ACCESS_TOKEN",
        label: "Mapbox",
        group: "data",
        usedFor: "Trouver le téléphone d'une entreprise (second fournisseur)",
        placeholder: "pk.…",
    },
    {
        name: "SERP_API_KEY",
        label: "SerpApi",
        group: "data",
        usedFor: "Recherche de téléphone dans l'enrichisseur",
    },
    {
        name: "PAPPERS_API_KEY",
        label: "Pappers",
        group: "data",
        usedFor: "Fiches entreprises (SIREN, adresse) pour la facturation",
    },
    {
        name: "EXPLORIUM_API_KEY",
        label: "Explorium",
        group: "data",
        usedFor: "Enrichissement d'entreprises et de contacts",
    },
] as const satisfies readonly IntegrationKeyDef[];

export type IntegrationKeyName = (typeof INTEGRATION_KEYS)[number]["name"];

export const INTEGRATION_KEY_NAMES: readonly IntegrationKeyName[] = INTEGRATION_KEYS.map((k) => k.name);

export function isIntegrationKeyName(name: string): name is IntegrationKeyName {
    return (INTEGRATION_KEY_NAMES as readonly string[]).includes(name);
}

/** Rejects what is obviously not a key (pasted with spaces, a whole env line, too long). */
export function checkIntegrationValue(name: IntegrationKeyName, raw: string): { ok: true; value: string } | { ok: false; message: string } {
    let value = raw.trim();
    if (value.startsWith(`${name}=`)) value = value.slice(name.length + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1).trim();
    if (!value) return { ok: false, message: "Valeur vide" };
    if (value.length > 512) return { ok: false, message: "Valeur trop longue (512 caractères maximum)" };
    if (/\s/.test(value)) return { ok: false, message: "Une clé ne contient pas d'espace ni de retour à la ligne" };
    // A key we invent ourselves guards a public URL: it must not be guessable.
    if ((name === "ONOFF_WEBHOOK_KEY" || name === "KAVKOM_WEBHOOK_SECRET") && value.length < 24) return { ok: false, message: "24 caractères minimum : cette clé protège l'adresse publique du webhook" };
    return { ok: true, value };
}

/** Settings that are not secrets: shown in full, so you can see which one is active. */
export const PLAIN_SETTINGS: ReadonlySet<string> = new Set(["CALL_AI_MODEL", "KAVKOM_DOMAIN_UUID", "KAVKOM_SIP_WSS_URL", "KAVKOM_SIP_DOMAIN"]);

/** "••••a1b2" — enough to recognise a key, never enough to use it. Plain settings show their value. */
export function keyHint(value: string, name?: string): string {
    if (name && PLAIN_SETTINGS.has(name)) return value.slice(0, 64);
    return value.length >= 16 ? `••••${value.slice(-4)}` : "••••";
}
