import { getServerSession } from "next-auth";
import type { Session } from "next-auth";
import { authOptions } from "@/lib/auth";

/**
 * The signed-in user, sent with the page so the portals do not start by asking /api/auth/session.
 * Display only: every API route still checks the session and the role itself.
 *
 * Undefined means "ask the server as before": signed out, database unreachable, or an account
 * just deactivated (that request also rewrites the cookie the middleware reads).
 */
export async function getInitialSession(): Promise<Session | undefined> {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id || session.user.isActive === false) return undefined;
        return JSON.parse(JSON.stringify(session)) as Session;
    } catch (error) {
        console.error("[initial-session] not available, the browser will ask for it:", error);
        return undefined;
    }
}
