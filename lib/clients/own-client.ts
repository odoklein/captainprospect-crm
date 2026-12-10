import { AuthError } from "@/lib/api-utils";

/** A CLIENT account only ever reaches its own company's records. */
export function assertOwnClient(session: { user: { role: string; clientId?: string | null } }, clientId: string): void {
    if (session.user.role === "CLIENT" && session.user.clientId !== clientId) {
        throw new AuthError("Accès non autorisé", 403);
    }
}
