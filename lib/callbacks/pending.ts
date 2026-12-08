import { prisma } from "@/lib/prisma";
import { DEFAULT_CALLBACK_CODES, callbackCodesFromStatuses } from "@/lib/callbacks/codes";
import { buildLiveCallbacksQuery, type CallbackScope, type LiveCallbackRow } from "@/lib/callbacks/sql";

export type { CallbackScope, LiveCallbackRow };

// ============================================
// PENDING CALLBACKS — the single definition used by the Rappels page
// (/api/sdr/callbacks), the sidebar badge (/api/sdr/callbacks/count), the
// urgent count of the task feed (lib/callbacks/urgent.ts) and the SDR queue.
//
// A callback is an Action logged as « Rappel », or with one of the older codes
// that read as « Rappel » (RAPPEL, RELANCE).
//
// It stays pending until a newer action exists, in the SAME mission, on:
//   - the same contact (contact callback) — a call to a colleague at the same
//     company no longer silently closes it;
//   - the same company or one of its imported copies (company-only callback).
// Ties on createdAt (CSV imports stamp several statuses with one date) are
// broken by id, so only the last one of a batch stays live.
//
// A callback is "orphaned" when its author no longer works the mission
// (assignment removed or user disabled). Orphans are shown to the SDRs still
// assigned to that mission so nobody's follow-up falls through the cracks.
// ============================================

export { DEFAULT_CALLBACK_CODES, callbackCodesFromStatuses };

/**
 * Live callbacks for a scope, ordered by callbackDate (undated last) then
 * newest first. Superseded rows are removed BEFORE any pagination, so counts
 * and pages agree.
 */
export async function findLiveCallbacks(scope: CallbackScope): Promise<LiveCallbackRow[]> {
    if (scope.missionIds && scope.missionIds.length === 0) return [];
    if (scope.sdrIds && scope.sdrIds.length === 0 && !(scope.orphanMissionIds?.length)) return [];

    return prisma.$queryRaw<LiveCallbackRow[]>(buildLiveCallbacksQuery(scope, [...DEFAULT_CALLBACK_CODES]));
}
