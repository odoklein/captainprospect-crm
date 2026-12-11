// Prisma binding of the anti-doublon rules (lib/ownership/core.ts).

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { OwnershipError, applyResult, guardResult, resolveTarget, type Actor, type Db } from "./core";

export * from "./core";

function bind(client: Prisma.TransactionClient | typeof prisma, inTx: boolean): Db {
    return {
        query: <T,>(text: string, values: unknown[] = []) => client.$queryRawUnsafe<T[]>(text, ...values),
        tx: <T,>(fn: (db: Db) => Promise<T>) =>
            inTx ? fn(bind(client, true)) : prisma.$transaction((tx) => fn(bind(tx, true)), { timeout: 15_000 }),
    };
}

/** The application database, for lib/ownership/core functions. */
export const ownershipDb: Db = bind(prisma, false);


/**
 * For entry points other than POST /api/actions (calendar booking, post-call
 * proposals): the refusal message, or null when the result may be stored.
 */
export async function ownershipRefusal(actor: Actor, input: { companyId?: string | null; contactId?: string | null }, result: string): Promise<string | null> {
    try {
        await guardResult(ownershipDb, actor, { ...input, result });
        return null;
    } catch (err) {
        if (err instanceof OwnershipError) return err.reason === "unknown_company" ? null : err.message;
        throw err;
    }
}

/** Keeps the company's status in step with an Action stored elsewhere. Never throws. */
export async function syncOwnershipAfterAction(
    actor: Actor,
    action: { id: string; contactId: string | null; companyId: string | null; result: string; callbackDate: Date | null },
): Promise<void> {
    try {
        const target = await resolveTarget(ownershipDb, { companyId: action.contactId ? null : action.companyId, contactId: action.contactId });
        if (target) await applyResult(ownershipDb, actor, target, { result: action.result, callbackDate: action.callbackDate, actionId: action.id });
    } catch (err) {
        console.error("Anti-doublon sync after action failed:", err);
    }
}
