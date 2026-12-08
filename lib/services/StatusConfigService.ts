import { prisma } from "@/lib/prisma";
import type { ActionPriorityLabel, ExclusionTarget } from "@prisma/client";
import { CALL_STATUSES, LINKEDIN_STATUS_CODES, OTHER_RESULTS, WRONG_PERSON_CODE, callStatus, loggableCode } from "@/lib/statuses/catalog";

// ============================================
// STATUS CONFIG SERVICE
// ============================================
// The ten call statuses of lib/statuses/catalog.ts, in the shape the queue, the
// drawers and the reports read. They are the same for every mission and client:
// the scope only says whether the LinkedIn results are added.
// ============================================

export interface EffectiveStatusDefinition {
    code: string;
    label: string;
    color: string | null;
    sortOrder: number;
    requiresNote: boolean;
    priorityLabel: ActionPriorityLabel;
    priorityOrder: number;
    triggersOpportunity: boolean;
    triggersCallback: boolean;
    /** This status is a real dead end, not a parked row — see Exclusion. */
    triggersExclusion: boolean;
    /** Level the SDR drawer pre-arms when triggersExclusion is set. */
    exclusionTarget: ExclusionTarget | null;
    resultCategoryCode: string | null;
}

export interface EffectiveNextStep {
    fromResultCode: string;
    actionType: string;
    label: string | null;
    config: unknown;
}

export interface EffectiveStatusConfig {
    statuses: EffectiveStatusDefinition[];
    nextSteps: EffectiveNextStep[];
}

const CALL_DEFINITIONS: EffectiveStatusDefinition[] = CALL_STATUSES.map((s, i) => ({
    code: s.code,
    label: s.label,
    color: s.color,
    sortOrder: i + 1,
    requiresNote: s.requiresNote,
    priorityLabel: s.priorityLabel,
    priorityOrder: s.priorityOrder,
    triggersOpportunity: s.triggersOpportunity,
    triggersCallback: s.triggersCallback,
    triggersExclusion: s.exclusionTarget !== null,
    exclusionTarget: s.exclusionTarget,
    resultCategoryCode: s.reportCategory,
}));

function otherDefinition(code: string, sortOrder: number): EffectiveStatusDefinition | null {
    const r = OTHER_RESULTS[code];
    if (!r) return null;
    return {
        code,
        label: r.label,
        color: r.color,
        sortOrder,
        requiresNote: false,
        priorityLabel: r.priorityLabel,
        priorityOrder: r.priorityOrder,
        triggersOpportunity: r.triggersOpportunity,
        triggersCallback: false,
        triggersExclusion: false,
        exclusionTarget: null,
        resultCategoryCode: null,
    };
}

const LINKEDIN_DEFINITIONS = LINKEDIN_STATUS_CODES.map((code, i) => otherDefinition(code, CALL_DEFINITIONS.length + 1 + i)).filter(
    (d): d is EffectiveStatusDefinition => d !== null,
);

/**
 * Queue priority of the codes nobody can pick any more. They keep the priority
 * they had, so replacing the statuses does not bring old rows back in the queue.
 */
const OLD_CODE_PRIORITY: Record<string, { order: number; label: ActionPriorityLabel }> = {
    BAD_CONTACT: { order: 999, label: "SKIP" },
    MAUVAIS_INTERLOCUTEUR: { order: 999, label: "SKIP" },
    GERE_PAR_SIEGE: { order: 999, label: "SKIP" },
    INVALIDE: { order: 4, label: "RETRY" },
};

/**
 * Which result codes mean "final", and at which level. Used by the one-off
 * back-fill (scripts/backfill-exclusions-from-statuses.ts); the SDR drawer reads
 * triggersExclusion.
 */
export const DEFAULT_EXCLUSION_TARGETS: Record<string, ExclusionTarget> = {
    REFUS_CATEGORIQUE: "COMPANY",
    HORS_CIBLE: "COMPANY",
    NOT_INTERESTED: "CONTACT",
    DISQUALIFIED: "CONTACT",
};

export interface ScopeContext {
    campaignId?: string;
    missionId?: string;
    clientId?: string;
}

async function isLinkedInScope({ campaignId, missionId }: ScopeContext): Promise<boolean> {
    if (missionId) {
        const mission = await prisma.mission.findUnique({ where: { id: missionId }, select: { channel: true } });
        return mission?.channel === "LINKEDIN";
    }
    if (campaignId) {
        const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { mission: { select: { channel: true } } } });
        return campaign?.mission.channel === "LINKEDIN";
    }
    return false;
}

export async function getEffectiveStatusConfig(context: ScopeContext): Promise<EffectiveStatusConfig> {
    const linkedIn = await isLinkedInScope(context);
    return { statuses: linkedIn ? [...CALL_DEFINITIONS, ...LINKEDIN_DEFINITIONS] : [...CALL_DEFINITIONS], nextSteps: [] };
}

/**
 * The definition to log `code` with. An older code is turned into the status
 * that replaced it; « Pas bon contact » keeps its own code (the person leaves
 * the queue). Null when the code is not a result one can log.
 */
export function resolveLoggableStatus(code: string): EffectiveStatusDefinition | null {
    const stored = loggableCode(code);
    if (!stored) return null;
    const own = CALL_DEFINITIONS.find((d) => d.code === stored);
    if (own) return own;
    if (stored === WRONG_PERSON_CODE) {
        const parent = CALL_DEFINITIONS.find((d) => d.code === callStatus(stored)?.code);
        return parent ? { ...parent, code: stored, priorityLabel: "SKIP", priorityOrder: 999 } : null;
    }
    return otherDefinition(stored, 99);
}

export function getPriorityForResult(
    resultCode: string | null,
    config: EffectiveStatusConfig
): { priorityOrder: number; priorityLabel: ActionPriorityLabel } {
    if (resultCode === null) return { priorityOrder: 3, priorityLabel: "NEW" };

    const status = config.statuses.find((s) => s.code === resultCode);
    if (status) return { priorityOrder: status.priorityOrder, priorityLabel: status.priorityLabel };

    const old = OLD_CODE_PRIORITY[resultCode];
    if (old) return { priorityOrder: old.order, priorityLabel: old.label };

    const known = callStatus(resultCode) ?? OTHER_RESULTS[resultCode];
    return known
        ? { priorityOrder: known.priorityOrder, priorityLabel: known.priorityLabel }
        : { priorityOrder: 999, priorityLabel: "SKIP" };
}

export const statusConfigService = {
    getEffectiveStatusConfig,
    resolveLoggableStatus,
    getPriorityForResult,
};
