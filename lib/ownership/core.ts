// ============================================
// ANTI-DOUBLON D'APPELS MULTI-SDR — the server-side rules.
//
//   1 entreprise = 1 SDR propriétaire (assignedSdrId, kept across calls and logouts)
//   1 entreprise = 1 traitement simultané (lockedById / lockedUntil, never expired during a live call)
//   1 entreprise HS = tous ses contacts bloqués (status HORS_CIBLE / REFUS_DEFINITIF wins)
//   1 SDR sortant = ses comptes prospectables remis en circulation ou réattribués
//
// Written as plain SQL over a small `Db` interface so the very same code runs on
// Prisma (lib/ownership/service.ts) and on PGlite in the tests. Every decision
// that two SDRs could race on is a single statement or a row lock (FOR UPDATE):
// the browser is never trusted to have checked anything.
// ============================================

import { randomUUID } from "node:crypto";
import { BLOCKING_STATUSES, exitRoute, isBlocking, nextCompanyStatus } from "./status";

export interface Db {
    query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<T[]>;
    /** Runs fn in one transaction (a nested call just runs fn). */
    tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

/** The technical lock: renewed by the open pane every 30 s, so a closed browser frees it within this delay. */
export const LOCK_TTL_SECONDS = 120;
/** A call older than this is not « en cours » any more, whatever its stored status (lost webhook). */
const LIVE_CALL_HOURS = 2;

/** Roles that own the companies they work. A manager can call without taking the company. */
const OWNER_ROLES = new Set(["SDR", "BUSINESS_DEVELOPER", "BOOKER"]);
/** Roles that must be on the mission team (SDRAssignment) to prospect it. */
const TEAM_ROLES = new Set(["SDR", "BUSINESS_DEVELOPER"]);

export interface Actor {
    id: string;
    role: string;
}

export interface OwnershipRow {
    id: string;
    missionId: string;
    companyId: string;
    assignedSdrId: string | null;
    assignedSdrName: string | null;
    primaryContactId: string | null;
    status: string;
    lockedById: string | null;
    lockedByName: string | null;
    lockedUntil: Date | null;
    liveCall: boolean;
    version: number;
    updatedById: string | null;
    nextActionAt: Date | null;
}

export type Refusal =
    | "not_on_mission"
    | "unknown_company"
    | "excluded"
    | "hors_cible"
    | "owned_by_other"
    | "locked"
    | "contact_unavailable"
    | "stale"
    | "redirect_required";

export class OwnershipError extends Error {
    constructor(public readonly reason: Refusal, message: string, public readonly state: OwnershipRow | null = null) {
        super(message);
        this.name = "OwnershipError";
    }
}

const BLOCKING_SQL = BLOCKING_STATUSES.map((s) => `'${s}'`).join(",");

/** SQL: the row aliased `mc` has a call in progress by its lock holder. */
const LIVE_CALL_SQL = `EXISTS (
    SELECT 1 FROM "TelephonyCall" t
    WHERE t."sdrId" = mc."lockedById"
      AND t.status::text IN ('INITIATED','RINGING','IN_PROGRESS')
      AND t."startedAt" > now() - interval '${LIVE_CALL_HOURS} hours'
      AND (t."companyId" = mc."companyId"
           OR t."contactId" IN (SELECT ct.id FROM "Contact" ct WHERE ct."companyId" = mc."companyId"))
)`;

/** SQL: someone other than `$who` holds the lock of `mc` (live, or kept alive by a call). */
function heldByOtherSql(who: string): string {
    return `(mc."lockedById" IS NOT NULL AND mc."lockedById" <> ${who}
        AND (mc."lockedUntil" > now() OR ${LIVE_CALL_SQL}))`;
}

const ROW_COLUMNS = `
    mc.id, mc."missionId", mc."companyId", mc."assignedSdrId", ua.name AS "assignedSdrName",
    mc."primaryContactId", mc.status, mc."lockedById", ul.name AS "lockedByName", mc."lockedUntil",
    (mc."lockedById" IS NOT NULL AND ${LIVE_CALL_SQL}) AS "liveCall",
    mc.version, mc."updatedById", mc."nextActionAt"`;

const ROW_FROM = `
    FROM "MissionCompany" mc
    LEFT JOIN "User" ua ON ua.id = mc."assignedSdrId"
    LEFT JOIN "User" ul ON ul.id = mc."lockedById"`;

export async function readOwnership(db: Db, missionId: string, companyId: string, forUpdate = false): Promise<OwnershipRow | null> {
    const rows = await db.query<OwnershipRow>(
        forUpdate
            // FOR UPDATE cannot sit on the nullable side of an outer join: lock the row first.
            ? `WITH locked AS (SELECT id FROM "MissionCompany" WHERE "missionId" = $1 AND "companyId" = $2 FOR UPDATE)
               SELECT ${ROW_COLUMNS} ${ROW_FROM} WHERE mc.id IN (SELECT id FROM locked)`
            : `SELECT ${ROW_COLUMNS} ${ROW_FROM} WHERE mc."missionId" = $1 AND mc."companyId" = $2`,
        [missionId, companyId],
    );
    return rows[0] ? normalize(rows[0]) : null;
}

function normalize(row: OwnershipRow): OwnershipRow {
    return { ...row, version: Number(row.version), liveCall: Boolean(row.liveCall) };
}

// ── Target resolution ──────────────────────────────────────────────────────

export interface Target {
    missionId: string;
    companyId: string;
    contactId: string | null;
    companyExcluded: boolean;
    contactExcluded: boolean;
}

/** The company (from itself or its contact) and its mission. Null when neither exists. */
export async function resolveTarget(db: Db, input: { companyId?: string | null; contactId?: string | null }): Promise<Target | null> {
    if (input.contactId) {
        const rows = await db.query<{ companyId: string; missionId: string; coEx: Date | null; ctEx: Date | null }>(
            `SELECT co.id AS "companyId", l."missionId" AS "missionId", co."excludedAt" AS "coEx", ct."excludedAt" AS "ctEx"
             FROM "Contact" ct JOIN "Company" co ON co.id = ct."companyId" JOIN "List" l ON l.id = co."listId"
             WHERE ct.id = $1`,
            [input.contactId],
        );
        const r = rows[0];
        if (!r) return null;
        // A contact sent with another company's id is a forged or stale request.
        if (input.companyId && input.companyId !== r.companyId) return null;
        return { missionId: r.missionId, companyId: r.companyId, contactId: input.contactId, companyExcluded: !!r.coEx, contactExcluded: !!r.ctEx };
    }
    if (!input.companyId) return null;
    const rows = await db.query<{ missionId: string; coEx: Date | null }>(
        `SELECT l."missionId" AS "missionId", co."excludedAt" AS "coEx" FROM "Company" co JOIN "List" l ON l.id = co."listId" WHERE co.id = $1`,
        [input.companyId],
    );
    const r = rows[0];
    if (!r) return null;
    return { missionId: r.missionId, companyId: input.companyId, contactId: null, companyExcluded: !!r.coEx, contactExcluded: false };
}

async function isOnMission(db: Db, missionId: string, sdrId: string): Promise<boolean> {
    const rows = await db.query(
        `SELECT 1 FROM "SDRAssignment" s JOIN "User" u ON u.id = s."sdrId"
         WHERE s."missionId" = $1 AND s."sdrId" = $2 AND u."isActive" = true`,
        [missionId, sdrId],
    );
    return rows.length > 0;
}

function refusalFor(row: OwnershipRow, actor: Actor, opts: { managerMayLogOnBlocked?: boolean } = {}): OwnershipError | null {
    // A manager may still log a result on an HS company (the status stays HS); nobody may call it.
    if (isBlocking(row.status) && !(opts.managerMayLogOnBlocked && !OWNER_ROLES.has(actor.role))) {
        return new OwnershipError(
            "hors_cible",
            row.status === "HORS_CIBLE"
                ? "Entreprise hors cible : tous ses contacts sont bloqués."
                : "Entreprise en refus définitif : tous ses contacts sont bloqués.",
            row,
        );
    }
    if (OWNER_ROLES.has(actor.role) && row.assignedSdrId && row.assignedSdrId !== actor.id) {
        return new OwnershipError("owned_by_other", `Entreprise suivie par ${row.assignedSdrName ?? "un autre SDR"}.`, row);
    }
    if (row.lockedById && row.lockedById !== actor.id && (row.liveCall || (row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now()))) {
        return new OwnershipError("locked", `${row.lockedByName ?? "Un autre utilisateur"} traite déjà cette entreprise.`, row);
    }
    return null;
}

async function preconditions(db: Db, actor: Actor, target: Target): Promise<void> {
    if (TEAM_ROLES.has(actor.role) && !(await isOnMission(db, target.missionId, actor.id))) {
        throw new OwnershipError("not_on_mission", "Vous ne faites plus partie de cette mission.");
    }
    if (target.companyExcluded) throw new OwnershipError("excluded", "Entreprise retirée de la prospection (ne plus contacter).");
    if (target.contactExcluded) throw new OwnershipError("contact_unavailable", "Ce contact n'est plus prospectable (ne plus contacter).");
}

// ── 1. Prise en charge + verrou (opening the fiche, placing a call) ──────────

/**
 * Takes the company for the actor and (re)sets the technical lock, in ONE
 * statement: of two SDRs racing on the same company, exactly one gets it.
 * A manager locks without becoming the owner. Throws OwnershipError when the
 * company is HS, owned by someone else, or being worked by someone else.
 *
 * own: false only locks (the pane opening a fiche): a free company is then
 * taken at the first call or the first result, so scrolling through fiches
 * never hoards companies. Another SDR's company is refused either way.
 */
export async function claimCompany(
    db: Db,
    actor: Actor,
    input: { companyId?: string | null; contactId?: string | null },
    opts: { own?: boolean } = {},
): Promise<OwnershipRow> {
    const target = await resolveTarget(db, input);
    if (!target) throw new OwnershipError("unknown_company", "Entreprise introuvable.");
    await preconditions(db, actor, target);

    const enforceOwner = OWNER_ROLES.has(actor.role);
    const asOwner = enforceOwner && opts.own !== false;
    const rows = await db.query<{ id: string }>(
        `INSERT INTO "MissionCompany" AS mc
            (id, "missionId", "companyId", "assignedSdrId", "assignedAt", "lockedById", "lockedUntil",
             "lastActivityAt", status, version, "updatedById", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, CASE WHEN $5::boolean THEN $4 END, CASE WHEN $5::boolean THEN now() END, $4,
             now() + make_interval(secs => $6::int), now(), 'NEW', 1, $4, now(), now())
         ON CONFLICT ("missionId", "companyId") DO UPDATE SET
            "assignedSdrId" = CASE WHEN $5::boolean THEN COALESCE(mc."assignedSdrId", $4) ELSE mc."assignedSdrId" END,
            "assignedAt" = CASE WHEN $5::boolean AND mc."assignedSdrId" IS NULL THEN now() ELSE mc."assignedAt" END,
            version = mc.version + CASE WHEN $5::boolean AND mc."assignedSdrId" IS NULL THEN 1 ELSE 0 END,
            "updatedById" = CASE WHEN $5::boolean AND mc."assignedSdrId" IS NULL THEN $4 ELSE mc."updatedById" END,
            "lockedById" = $4,
            "lockedUntil" = now() + make_interval(secs => $6::int),
            "updatedAt" = now()
         WHERE mc.status NOT IN (${BLOCKING_SQL})
           AND (NOT $7::boolean OR mc."assignedSdrId" IS NULL OR mc."assignedSdrId" = $4)
           AND NOT ${heldByOtherSql("$4")}
         RETURNING mc.id`,
        [randomUUID(), target.missionId, target.companyId, actor.id, asOwner, LOCK_TTL_SECONDS, enforceOwner],
    );
    const row = await readOwnership(db, target.missionId, target.companyId);
    if (!row) throw new OwnershipError("unknown_company", "Entreprise introuvable.");
    if (rows.length === 0) throw refusalFor(row, actor) ?? new OwnershipError("locked", "Entreprise indisponible pour le moment.", row);
    return row;
}

/** Frees the lock the actor holds (pane closed, result saved). The owner stays. */
export async function releaseLock(db: Db, actorId: string, input: { companyId?: string | null; contactId?: string | null }): Promise<void> {
    const target = await resolveTarget(db, input);
    if (!target) return;
    await db.query(
        `UPDATE "MissionCompany" SET "lockedById" = NULL, "lockedUntil" = NULL, "updatedAt" = now()
         WHERE "missionId" = $1 AND "companyId" = $2 AND "lockedById" = $3 RETURNING id`,
        [target.missionId, target.companyId, actorId],
    );
}

/** Read-only view of who works a company (a teammate's fiche, the history). */
export async function ownershipOf(db: Db, input: { companyId?: string | null; contactId?: string | null }): Promise<OwnershipRow | null> {
    const target = await resolveTarget(db, input);
    return target ? readOwnership(db, target.missionId, target.companyId) : null;
}

// ── 2. Qualification d'un appel ─────────────────────────────────────────────

export interface ResultInput {
    companyId?: string | null;
    contactId?: string | null;
    result: string;
    /** version the fiche was opened with; a newer change by someone else refuses the save. */
    expectedVersion?: number | null;
}

/**
 * Before an Action is stored: the company must not be HS, nor owned or being
 * worked by someone else, and the fiche must not be older than a change made
 * by someone else. Takes the company for its first SDR (row lock: atomic).
 */
export async function guardResult(db: Db, actor: Actor, input: ResultInput): Promise<Target> {
    const target = await resolveTarget(db, input);
    if (!target) throw new OwnershipError("unknown_company", "Entreprise introuvable.");
    if (TEAM_ROLES.has(actor.role) && !(await isOnMission(db, target.missionId, actor.id))) {
        throw new OwnershipError("not_on_mission", "Vous ne faites plus partie de cette mission.");
    }
    await db.tx(async (tx) => {
        await ensureRow(tx, target.missionId, target.companyId);
        const row = await readOwnership(tx, target.missionId, target.companyId, true);
        if (!row) throw new OwnershipError("unknown_company", "Entreprise introuvable.");
        const refusal = refusalFor(row, actor, { managerMayLogOnBlocked: true });
        if (refusal) throw refusal;
        if (input.expectedVersion != null && row.version > input.expectedVersion && row.updatedById && row.updatedById !== actor.id) {
            throw new OwnershipError("stale", "La fiche a été modifiée par un autre utilisateur entre-temps. Rechargez-la avant d'enregistrer.", row);
        }
        if (OWNER_ROLES.has(actor.role) && !row.assignedSdrId) {
            await tx.query(
                `UPDATE "MissionCompany" SET "assignedSdrId" = $2, "assignedAt" = now(), version = version + 1,
                    "updatedById" = $2, "updatedAt" = now() WHERE id = $1 RETURNING id`,
                [row.id, actor.id],
            );
        }
    });
    return target;
}

/**
 * After the Action is stored: new company status (HS wins and is never
 * overwritten), next action date, main contact when the call redirected to
 * someone, lock released. When the company becomes HS its pending callbacks
 * are cancelled and the list is kept in the audit log.
 */
export async function applyResult(
    db: Db,
    actor: Actor,
    target: Target,
    input: { result: string; callbackDate?: Date | null; primaryContactId?: string | null; actionId?: string | null },
): Promise<{ row: OwnershipRow; becameBlocking: boolean; cancelledCallbacks: string[] }> {
    return db.tx(async (tx) => {
        await ensureRow(tx, target.missionId, target.companyId);
        const before = await readOwnership(tx, target.missionId, target.companyId, true);
        if (!before) throw new OwnershipError("unknown_company", "Entreprise introuvable.");
        const status = nextCompanyStatus(before.status, input.result);
        const becameBlocking = !isBlocking(before.status) && isBlocking(status);
        const nextActionAt = becameBlocking ? null : input.callbackDate ?? (status === before.status ? before.nextActionAt : null);
        const changed = status !== before.status || (input.primaryContactId != null && input.primaryContactId !== before.primaryContactId);

        await tx.query(
            `UPDATE "MissionCompany" SET
                status = $2,
                "primaryContactId" = COALESCE($3, "primaryContactId"),
                "nextActionAt" = $4,
                "lastActivityAt" = now(),
                "assignedSdrId" = CASE WHEN "assignedSdrId" IS NULL AND $6::boolean THEN $5 ELSE "assignedSdrId" END,
                "assignedAt" = CASE WHEN "assignedSdrId" IS NULL AND $6::boolean THEN now() ELSE "assignedAt" END,
                "lockedById" = CASE WHEN "lockedById" = $5 OR $7::boolean THEN NULL ELSE "lockedById" END,
                "lockedUntil" = CASE WHEN "lockedById" = $5 OR $7::boolean THEN NULL ELSE "lockedUntil" END,
                version = version + CASE WHEN $8::boolean THEN 1 ELSE 0 END,
                "updatedById" = CASE WHEN $8::boolean THEN $5 ELSE "updatedById" END,
                "updatedAt" = now()
             WHERE id = $1 RETURNING id`,
            [before.id, status, input.primaryContactId ?? null, nextActionAt, actor.id, OWNER_ROLES.has(actor.role), becameBlocking, changed],
        );

        let cancelledCallbacks: string[] = [];
        if (becameBlocking) {
            cancelledCallbacks = await liveCallbackIds(tx, target.missionId, target.companyId, input.actionId ?? null);
            await audit(tx, actor, "CALLBACKS_CANCELLED", "Company", target.companyId,
                `Entreprise passée ${status === "HORS_CIBLE" ? "hors cible" : "en refus définitif"} : ${cancelledCallbacks.length} rappel(s) annulé(s)`,
                { missionId: target.missionId, status, callbackActionIds: cancelledCallbacks, actionId: input.actionId ?? null });
        }
        const row = await readOwnership(tx, target.missionId, target.companyId);
        return { row: row!, becameBlocking, cancelledCallbacks };
    });
}

async function ensureRow(db: Db, missionId: string, companyId: string): Promise<void> {
    await db.query(
        `INSERT INTO "MissionCompany" (id, "missionId", "companyId", status, version, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, 'NEW', 1, now(), now())
         ON CONFLICT ("missionId", "companyId") DO NOTHING RETURNING id`,
        [randomUUID(), missionId, companyId],
    );
}

/** Callback actions of the company in the mission that are still the last word on their contact (or the company). */
async function liveCallbackIds(db: Db, missionId: string, companyId: string, exceptActionId: string | null): Promise<string[]> {
    const rows = await db.query<{ id: string }>(
        `SELECT a.id FROM "Action" a
         JOIN "Campaign" c ON c.id = a."campaignId"
         WHERE c."missionId" = $1
           AND a."companyId" = $2
           AND a.result::text IN ('CALLBACK_REQUESTED','RAPPEL','RELANCE')
           AND ($3::text IS NULL OR a.id <> $3)
           AND NOT EXISTS (
               SELECT 1 FROM "Action" b JOIN "Campaign" cb ON cb.id = b."campaignId"
               WHERE cb."missionId" = $1 AND b.id <> a.id AND ($3::text IS NULL OR b.id <> $3)
                 AND (b."createdAt" > a."createdAt" OR (b."createdAt" = a."createdAt" AND b.id > a.id))
                 AND ((a."contactId" IS NOT NULL AND b."contactId" = a."contactId")
                      OR (a."contactId" IS NULL AND b."companyId" = a."companyId")))
         ORDER BY a."callbackDate" ASC NULLS LAST`,
        [missionId, companyId, exceptActionId],
    );
    return rows.map((r) => r.id);
}

// ── 3. Contact principal ────────────────────────────────────────────────────

/**
 * Sets the company's main contact in its mission. Never changes the owner and
 * never reopens an HS company. The owner, or a manager, may do it.
 */
export async function setPrimaryContact(db: Db, actor: Actor, contactId: string): Promise<OwnershipRow> {
    const target = await resolveTarget(db, { contactId });
    if (!target) throw new OwnershipError("unknown_company", "Contact introuvable.");
    return db.tx(async (tx) => {
        await ensureRow(tx, target.missionId, target.companyId);
        const row = await readOwnership(tx, target.missionId, target.companyId, true);
        if (!row) throw new OwnershipError("unknown_company", "Entreprise introuvable.");
        if (OWNER_ROLES.has(actor.role) && row.assignedSdrId && row.assignedSdrId !== actor.id) {
            throw new OwnershipError("owned_by_other", `Entreprise suivie par ${row.assignedSdrName ?? "un autre SDR"}.`, row);
        }
        if (row.primaryContactId !== contactId) {
            await tx.query(
                `UPDATE "MissionCompany" SET "primaryContactId" = $2, version = version + 1, "updatedById" = $3, "updatedAt" = now()
                 WHERE id = $1 RETURNING id`,
                [row.id, contactId, actor.id],
            );
        }
        return (await readOwnership(tx, target.missionId, target.companyId))!;
    });
}

// ── 4. Sortie d'un SDR, transfert manuel ───────────────────────────────────

export interface ExitSummary {
    returnedToPool: number;
    reassigned: { companyId: string; toSdrId: string; status: string }[];
    kept: number;
}

/**
 * The SDR left the mission (their SDRAssignment is already gone): their locks
 * are dropped at once, then each company they owned follows its status:
 * never called / no answer → common pool; callback, mail → an active SDR;
 * interested → an active SDR first; RDV, HS, refusals → unchanged. Actions,
 * notes, callback dates and their personal stats are never touched.
 */
export async function releaseSdrFromMission(db: Db, actor: Actor, missionId: string, sdrId: string): Promise<ExitSummary> {
    return db.tx(async (tx) => {
        await tx.query(
            `UPDATE "MissionCompany" SET "lockedById" = NULL, "lockedUntil" = NULL, "updatedAt" = now()
             WHERE "missionId" = $1 AND "lockedById" = $2 RETURNING id`,
            [missionId, sdrId],
        );
        const owned = await tx.query<{ id: string; companyId: string; status: string }>(
            `SELECT id, "companyId", status FROM "MissionCompany" WHERE "missionId" = $1 AND "assignedSdrId" = $2 ORDER BY "lastActivityAt" ASC NULLS FIRST FOR UPDATE`,
            [missionId, sdrId],
        );
        const summary: ExitSummary = { returnedToPool: 0, reassigned: [], kept: 0 };
        const load = await activeTeamLoad(tx, missionId, sdrId);
        const routed = owned.map((r) => ({ ...r, route: exitRoute(r.status) }));
        // « Intéressé » first: they get the least loaded colleagues.
        routed.sort((a, b) => Number(b.route === "reassign_priority") - Number(a.route === "reassign_priority"));

        for (const r of routed) {
            if (r.route === "keep") {
                summary.kept++;
                continue;
            }
            const to = r.route === "pool" ? null : pickLeastLoaded(load);
            await tx.query(
                `UPDATE "MissionCompany" SET "assignedSdrId" = $2, "assignedAt" = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END,
                    version = version + 1, "updatedById" = $3, "updatedAt" = now() WHERE id = $1 RETURNING id`,
                [r.id, to, actor.id],
            );
            if (to) {
                load.set(to, (load.get(to) ?? 0) + 1);
                summary.reassigned.push({ companyId: r.companyId, toSdrId: to, status: r.status });
            } else {
                summary.returnedToPool++;
            }
        }
        await audit(tx, actor, "PORTFOLIO_RELEASE", "Mission", missionId,
            `Sortie d'un SDR : ${summary.returnedToPool} remise(s) en circulation, ${summary.reassigned.length} réattribuée(s), ${summary.kept} conservée(s)`,
            { sdrId, ...summary });
        return summary;
    });
}

/** Companies each active teammate owns and can still prospect: the next reassignment goes to the lightest. */
async function activeTeamLoad(db: Db, missionId: string, leavingSdrId: string): Promise<Map<string, number>> {
    const rows = await db.query<{ sdrId: string; n: number | string }>(
        `SELECT s."sdrId" AS "sdrId", COUNT(mc.id) AS n
         FROM "SDRAssignment" s
         JOIN "User" u ON u.id = s."sdrId" AND u."isActive" = true AND u.role::text IN ('SDR','BUSINESS_DEVELOPER')
         LEFT JOIN "MissionCompany" mc ON mc."missionId" = s."missionId" AND mc."assignedSdrId" = s."sdrId"
              AND mc.status IN ('NEW','NO_RESPONSE','CALLBACK','INTERESTED','MAIL')
         WHERE s."missionId" = $1 AND s."sdrId" <> $2
         GROUP BY s."sdrId"
         ORDER BY s."sdrId"`,
        [missionId, leavingSdrId],
    );
    return new Map(rows.map((r) => [r.sdrId, Number(r.n)]));
}

function pickLeastLoaded(load: Map<string, number>): string | null {
    let best: string | null = null;
    for (const [id, n] of load) if (best === null || n < (load.get(best) ?? 0)) best = id;
    return best;
}

/**
 * Manual transfer by a manager or the mission's team lead: some companies, or
 * the whole portfolio of `fromSdrId`, go to `toSdrId` (who must be on the
 * mission). A company with a call in progress is left where it is and reported.
 */
export async function transferCompanies(
    db: Db,
    actor: Actor,
    input: { missionId: string; toSdrId: string; fromSdrId?: string | null; companyIds?: string[] | null },
): Promise<{ transferred: number; skippedLive: string[] }> {
    if (!input.fromSdrId && !(input.companyIds && input.companyIds.length)) {
        throw new OwnershipError("unknown_company", "Indiquez les entreprises ou le SDR d'origine.");
    }
    if (!(await isOnMission(db, input.missionId, input.toSdrId))) {
        throw new OwnershipError("not_on_mission", "Le SDR choisi ne fait pas partie de cette mission.");
    }
    return db.tx(async (tx) => {
        if (input.companyIds?.length) {
            for (const companyId of input.companyIds) await ensureRow(tx, input.missionId, companyId);
        }
        const rows = await tx.query<{ id: string; companyId: string; live: boolean }>(
            `SELECT mc.id, mc."companyId", (mc."lockedById" IS NOT NULL AND mc."lockedById" <> $4 AND ${LIVE_CALL_SQL}) AS live
             FROM "MissionCompany" mc
             WHERE mc."missionId" = $1
               AND ($2::text IS NULL OR mc."assignedSdrId" = $2)
               AND ($3::text[] IS NULL OR mc."companyId" = ANY($3::text[]))
             FOR UPDATE`,
            [input.missionId, input.fromSdrId ?? null, input.companyIds?.length ? input.companyIds : null, input.toSdrId],
        );
        const skippedLive = rows.filter((r) => r.live).map((r) => r.companyId);
        const ids = rows.filter((r) => !r.live).map((r) => r.id);
        if (ids.length) {
            await tx.query(
                `UPDATE "MissionCompany" SET "assignedSdrId" = $2, "assignedAt" = now(), "lockedById" = NULL, "lockedUntil" = NULL,
                    version = version + 1, "updatedById" = $3, "updatedAt" = now()
                 WHERE id = ANY($1::text[]) RETURNING id`,
                [ids, input.toSdrId, actor.id],
            );
        }
        await audit(tx, actor, "PORTFOLIO_TRANSFER", "Mission", input.missionId,
            `Transfert de ${ids.length} entreprise(s)${skippedLive.length ? `, ${skippedLive.length} en appel laissée(s)` : ""}`,
            { fromSdrId: input.fromSdrId ?? null, toSdrId: input.toSdrId, companyIds: rows.filter((r) => !r.live).map((r) => r.companyId), skippedLive });
        return { transferred: ids.length, skippedLive };
    });
}

async function audit(db: Db, actor: Actor, action: string, entityType: string, entityId: string, summary: string, metadata: unknown): Promise<void> {
    await db.query(
        `INSERT INTO "AuditEvent" (id, "actorId", "actorRole", action, "entityType", "entityId", summary, metadata, "createdAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, now()) RETURNING id`,
        [randomUUID(), actor.id, actor.role, action, entityType, entityId, summary, JSON.stringify(metadata)],
    );
}

/** What a screen needs to know about a company it shows. */
export function presentOwnership(row: OwnershipRow | null, viewerId: string) {
    if (!row) return { status: "NEW", version: 0, ownerId: null, ownerName: null, mine: true, blocked: false, lockedByOther: null, primaryContactId: null };
    const lockedByOther = row.lockedById && row.lockedById !== viewerId
        && (row.liveCall || (row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now()))
        ? row.lockedByName ?? "Un autre utilisateur"
        : null;
    return {
        status: row.status,
        version: row.version,
        ownerId: row.assignedSdrId,
        ownerName: row.assignedSdrName,
        mine: !row.assignedSdrId || row.assignedSdrId === viewerId,
        blocked: isBlocking(row.status),
        lockedByOther,
        primaryContactId: row.primaryContactId,
    };
}

export type OwnershipView = ReturnType<typeof presentOwnership>;
