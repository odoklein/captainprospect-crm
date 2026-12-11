// ============================================
// EMAIL SIGNATURE — who signs an email sent for a mission.
//
// Signatures are written as plain text with {{variables}} (never raw HTML:
// what an SDR types is escaped), then rendered for the sender:
//
//   1. the SDR's own signature for this mission  (MissionSenderProfile.signature)
//   2. the mission's signature, filled per SDR   (Mission.emailSignature)
//   3. the SDR's personal signature              (User.emailSignature)
//   4. the mailbox signature, as before          (Mailbox.signatureHtml)
//
// The From name on a shared mailbox is the profile's displayName when the
// manager set one, else the mailbox's name.
// ============================================

import prisma from "@/lib/prisma";
import { missingSenderFields, renderSignature, senderVariables, type SenderIdentity } from "@/lib/email/signature-render";

export { renderSignature, type SenderIdentity } from "@/lib/email/signature-render";

export type SignatureSource = "profile" | "mission" | "user" | "mailbox" | null;

export const SIGNATURE_SOURCE_LABELS: Record<Exclude<SignatureSource, null>, string> = {
    profile: "Signature propre à cette mission",
    mission: "Signature de la mission",
    user: "Signature personnelle",
    mailbox: "Signature de la boîte mail",
};

export interface ResolvedSender {
    signatureHtml: string | null;
    source: SignatureSource;
    fromName: string | null;
    sender: SenderIdentity;
    /** Fields the signature uses that are empty for this SDR (e.g. senderPhone). */
    missingFields: string[];
}

/** Phone shown to prospects: the profile's, else the number they were called from, else the user's. */
function pickPhone(profilePhone: string | null | undefined, user: { kavkomCallerId: string | null; phone: string | null }) {
    return (profilePhone || user.kavkomCallerId || user.phone || "").trim();
}

export async function resolveSender(opts: { senderId: string; missionId?: string | null; mailboxId?: string | null }): Promise<ResolvedSender> {
    const [user, mission, profile, mailbox] = await Promise.all([
        prisma.user.findUnique({
            where: { id: opts.senderId },
            select: { name: true, email: true, phone: true, kavkomCallerId: true, jobTitle: true, emailSignature: true },
        }),
        opts.missionId
            ? prisma.mission.findUnique({
                  where: { id: opts.missionId },
                  select: { name: true, emailSignature: true, emailSignatureLogoUrl: true, client: { select: { name: true } } },
              })
            : null,
        opts.missionId
            ? prisma.missionSenderProfile.findUnique({ where: { missionId_userId: { missionId: opts.missionId, userId: opts.senderId } } })
            : null,
        opts.mailboxId
            ? prisma.mailbox.findUnique({ where: { id: opts.mailboxId }, select: { email: true, displayName: true, signatureHtml: true } })
            : null,
    ]);

    const name = (user?.name ?? "").trim();
    const sender: SenderIdentity = {
        name,
        firstName: name.split(/\s+/)[0] ?? "",
        title: (profile?.title || user?.jobTitle || "").trim(),
        phone: user ? pickPhone(profile?.phone, user) : (profile?.phone ?? ""),
        email: mailbox?.email ?? user?.email ?? "",
    };
    const missionInfo = mission ? { name: mission.name, clientName: mission.client?.name ?? null } : null;
    const vars = senderVariables(sender, missionInfo);
    const fromName = profile?.displayName?.trim() || null;
    const logo = mission?.emailSignatureLogoUrl ?? null;

    const candidates: [SignatureSource, string | null | undefined, string | null][] = [
        ["profile", profile?.signature, logo],
        ["mission", mission?.emailSignature, logo],
        ["user", user?.emailSignature, null],
    ];
    for (const [source, text, logoUrl] of candidates) {
        if (text?.trim()) {
            return { signatureHtml: renderSignature(text, vars, logoUrl) || null, source, fromName, sender, missingFields: missingSenderFields(text, vars) };
        }
    }
    if (mailbox?.signatureHtml?.trim()) {
        return { signatureHtml: mailbox.signatureHtml, source: "mailbox", fromName, sender, missingFields: [] };
    }
    return { signatureHtml: null, source: null, fromName, sender, missingFields: [] };
}

/** The sender block sendEmail() expects. */
export function toSendSender(r: ResolvedSender): { signatureHtml: string | null; fromName: string | null } {
    return { signatureHtml: r.signatureHtml, fromName: r.fromName };
}

/** Default text offered when a manager starts a mission signature. */
export const DEFAULT_MISSION_SIGNATURE = "{{senderName}}\n{{senderTitle}}, {{clientName}}\n{{senderPhone}}\n{{senderEmail}}";
