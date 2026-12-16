// Shapes of the « Brief du matin » (docs/plans/2026-12-16-pilotage-live-morning-brief-design.md).
// Stored in ManagerMorningBrief.sections / .stats and read by the Pilotage card.

export type BriefStatus = "RUNNING" | "DONE" | "EMPTY" | "FAILED";

export interface BriefQuote {
    callId: string;
    text: string;
}

/** Figures computed by code from the CRM: the only numbers the brief may state. */
export interface Figures {
    calls: number;
    reached: number;
    meetings: number;
    callbacks: number;
    refusals: number;
    /** Real conversations read in the vault. */
    conversations: number;
}

export interface MissionRead {
    summary: string;
    objections: { label: string; count: number; quotes: BriefQuote[] }[];
    signals: { text: string; quote: BriefQuote | null }[];
    pitchWorks: { text: string; quote: BriefQuote | null }[];
    pitchFails: { text: string; quote: BriefQuote | null }[];
    sdrs: { sdrId: string; strength: string; fix: string; replay: BriefQuote | null }[];
    rdvRisks: { callId: string; reason: string; quote: BriefQuote | null }[];
}

export interface BriefDecision {
    title: string;
    why: string;
    missionId: string | null;
    sdrId: string | null;
}

export interface BriefMission {
    missionId: string;
    name: string;
    client: string | null;
    figures: Figures;
    headline: string;
    prospectsSay: string;
    pitchChange: string;
    objections: MissionRead["objections"];
    signals: MissionRead["signals"];
    pitchWorks: MissionRead["pitchWorks"];
    pitchFails: MissionRead["pitchFails"];
}

export interface BriefSdr {
    sdrId: string;
    name: string;
    figures: Figures;
    strength: string;
    fix: string;
    replay: BriefQuote | null;
}

export interface BriefRdvRisk {
    callId: string;
    missionId: string;
    mission: string;
    company: string | null;
    sdrId: string | null;
    sdr: string | null;
    reason: string;
    quote: BriefQuote | null;
}

export interface BriefVaultGap {
    sdrId: string;
    sdr: string;
    logged: number;
    inVault: number;
}

export interface BriefSections {
    /** « Mardi 15 décembre » (the day read) and the morning it is for. */
    readLabel: string;
    briefLabel: string;
    headline: string;
    team: Figures;
    decisions: BriefDecision[];
    missions: BriefMission[];
    sdrs: BriefSdr[];
    rdvRisks: BriefRdvRisk[];
    vaultGaps: BriefVaultGap[];
    feedback: { received: number; expected: number; blockers: { label: string; count: number }[] };
}

export interface BriefStats {
    listed: number;
    eligible: number;
    read: number;
    skipped: number;
    /** Quotes the model gave that are not in the transcript (dropped). */
    quotesDropped: number;
    /** Sentences dropped for a figure code did not compute. */
    sentencesDropped: number;
    modelCalls: number;
    inputTokens: number;
    outputTokens: number;
    /** At OpenAI list prices (lib/ai/usage.ts); tailee bills its own way. */
    costEurEstimate: number;
    gateway: "tailee" | "openai";
    /** Model calls tailee failed and OpenAI direct answered. */
    fallbacks?: number;
    durationMs: number;
}

/** Wire shape of GET /api/manager/pilotage/brief. */
export interface BriefPayload {
    brief: {
        id: string;
        briefDate: string;
        readDay: string;
        status: BriefStatus;
        trigger: string;
        sections: BriefSections | null;
        stats: BriefStats | null;
        model: string | null;
        error: string | null;
        startedAt: string;
        finishedAt: string | null;
        slackPostedAt: string | null;
    } | null;
    days: { briefDate: string; readDay: string; status: BriefStatus }[];
    enabled: boolean;
    slackConfigured: boolean;
    vaultConfigured: boolean;
    modelConfigured: boolean;
}
