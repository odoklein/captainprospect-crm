// ============================================
// QUICK SEND — one-shot email from the call screen and the CRM drawers.
// prepareQuickSend() checks access and renders the content; the route then
// sends it now, schedules it (ScheduledEmail, sent by the cron), or only
// returns a preview with what is missing before sending.
// ============================================

import prisma from "@/lib/prisma";
import { getMailboxSendAccess } from "@/lib/email/permissions";
import { emailSendingService } from "@/lib/email/services/sending-service";
import { htmlToText, lookup, looksLikeHtml, processTemplate, textToHtml } from "@/lib/email/services/template-variables";
import { resolveSender, toSendSender, type ResolvedSender } from "@/lib/email/signature";

export interface QuickSendInput {
    mailboxId?: string;
    templateId?: string;
    to?: unknown;
    contactId?: string;
    companyId?: string;
    missionId?: string;
    customSubject?: string;
    customBodyHtml?: string;
    customData?: Record<string, string>;
}

export interface PreparedQuickSend {
    mailboxId: string;
    to: { email: string }[];
    subject: string;
    bodyHtml: string;
    bodyText: string;
    contactId?: string;
    companyId?: string;
    missionId?: string;
    templateId?: string;
    sender: ResolvedSender;
    /** Variables used by the template that are empty for this prospect. */
    emptyVariables: string[];
    /** Text left to fill by hand: [prénom], XXX, … */
    placeholders: string[];
    tracked: boolean;
}

type Fail = { ok: false; status: number; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Bracketed or XXX placeholders a template author left for the SDR. */
export function findPlaceholders(text: string): string[] {
    const found = new Set<string>();
    for (const m of text.matchAll(/\[[^\]\n]{1,40}\]|\bX{3,}\b|\.{3}\s*\]/g)) found.add(m[0]);
    return [...found].slice(0, 5);
}

export async function prepareQuickSend(
    input: QuickSendInput,
    user: { id: string; role: string },
    opts: { requireContent?: boolean } = {},
): Promise<{ ok: true; data: PreparedQuickSend } | Fail> {
    const { mailboxId, templateId, contactId, companyId, missionId, customSubject, customBodyHtml, customData } = input;
    if (!mailboxId) return { ok: false, status: 400, error: "Boîte d'envoi requise" };

    const recipients = (Array.isArray(input.to) ? input.to : [])
        .map((e: { email?: string } | string) => (typeof e === "string" ? e : e?.email || ""))
        .map((email: string) => email.trim())
        .filter((email: string) => EMAIL_RE.test(email))
        .map((email: string) => ({ email }));
    if (recipients.length === 0) return { ok: false, status: 400, error: "Adresse du destinataire invalide" };

    // Same permission rule as /api/email/send (owner, manager, shared canSend,
    // or SDR assigned to the mission whose default mailbox it is)
    const access = await getMailboxSendAccess({ mailboxId, userId: user.id, userRole: user.role as never, missionId: missionId || null });
    if (!access.mailboxExists) return { ok: false, status: 404, error: "Boîte mail non trouvée" };
    if (!access.allowed) return { ok: false, status: 403, error: access.reason || "Permission d'envoi non autorisée" };

    let rawSubject = customSubject ?? "";
    let rawBodyHtml = customBodyHtml ?? "";
    let rawBodyText: string | null = null;
    if (templateId) {
        const template = await prisma.emailTemplate.findUnique({ where: { id: templateId } });
        if (!template) return { ok: false, status: 404, error: "Modèle non trouvé" };
        rawSubject = customSubject || template.subject;
        rawBodyHtml = customBodyHtml || template.bodyHtml;
        rawBodyText = customBodyHtml ? null : template.bodyText;
    } else if (opts.requireContent !== false && (!customSubject?.trim() || !customBodyHtml?.trim())) {
        return { ok: false, status: 400, error: "Objet et message requis" };
    }

    // Plain-text bodies (typed in the composer) keep their line breaks once sent as HTML.
    if (rawBodyHtml && !looksLikeHtml(rawBodyHtml)) rawBodyHtml = textToHtml(rawBodyHtml);

    const [processed, sender, mission] = await Promise.all([
        processTemplate(rawSubject, rawBodyHtml, rawBodyText, {
            contactId: contactId || undefined,
            companyId: companyId || undefined,
            missionId: missionId || undefined,
            senderId: user.id,
            mailboxId,
            customData,
        }),
        resolveSender({ senderId: user.id, missionId: missionId || null, mailboxId }),
        missionId ? prisma.mission.findUnique({ where: { id: missionId }, select: { trackEmailOpens: true } }) : null,
    ]);

    // {{name}} without a fallback ({{name|…}}) that renders empty for this prospect
    const emptyVariables = new Set<string>();
    for (const m of `${rawSubject}\n${rawBodyHtml}`.matchAll(/\{\{\s*([\w.]+)\s*(\|[^}]*)?\}\}/g)) {
        if (!m[2] && !(lookup(processed.variables, m[1]) ?? "").trim()) emptyVariables.add(m[1]);
    }

    return {
        ok: true,
        data: {
            mailboxId,
            to: recipients,
            subject: processed.subject,
            bodyHtml: processed.bodyHtml,
            bodyText: processed.bodyText || htmlToText(processed.bodyHtml),
            contactId: contactId || undefined,
            companyId: companyId || undefined,
            missionId: missionId || undefined,
            templateId: templateId || undefined,
            sender,
            emptyVariables: [...emptyVariables],
            placeholders: findPlaceholders(`${processed.subject}\n${htmlToText(processed.bodyHtml)}`),
            tracked: process.env.EMAIL_TRACKING_ENABLED !== "false" && (mission?.trackEmailOpens ?? true),
        },
    };
}

export async function sendPrepared(p: PreparedQuickSend, sentById: string) {
    const result = await emailSendingService.sendEmail(p.mailboxId, {
        to: p.to,
        subject: p.subject,
        bodyHtml: p.bodyHtml,
        bodyText: p.bodyText,
        contactId: p.contactId,
        missionId: p.missionId,
        sentById,
        templateId: p.templateId,
        sender: toSendSender(p.sender),
    });
    if (result.success && p.templateId) {
        await prisma.emailTemplate
            .update({ where: { id: p.templateId }, data: { useCount: { increment: 1 }, lastUsedAt: new Date() } })
            .catch(() => undefined);
    }
    return result;
}

export async function schedulePrepared(p: PreparedQuickSend, sentById: string, sendAt: Date) {
    return prisma.scheduledEmail.create({
        data: {
            mailboxId: p.mailboxId,
            sentById,
            missionId: p.missionId,
            contactId: p.contactId,
            companyId: p.companyId,
            templateId: p.templateId,
            to: p.to.map((t) => t.email),
            subject: p.subject,
            bodyHtml: p.bodyHtml,
            sendAt,
        },
        select: { id: true, sendAt: true },
    });
}

/**
 * Sends the scheduled emails that are due. Called by the 5-minute cron.
 * Each row is claimed (PENDING → SENDING) before sending so two runs never
 * send it twice.
 */
export async function processDueScheduledEmails(limit = 25): Promise<{ sent: number; failed: number }> {
    const due = await prisma.scheduledEmail.findMany({
        where: { status: "PENDING", sendAt: { lte: new Date() } },
        orderBy: { sendAt: "asc" },
        take: limit,
    });
    let sent = 0;
    let failed = 0;
    for (const s of due) {
        const claimed = await prisma.scheduledEmail.updateMany({ where: { id: s.id, status: "PENDING" }, data: { status: "SENDING" } });
        if (claimed.count === 0) continue;
        try {
            const sender = await resolveSender({ senderId: s.sentById, missionId: s.missionId, mailboxId: s.mailboxId });
            const result = await emailSendingService.sendEmail(s.mailboxId, {
                to: s.to.map((email) => ({ email })),
                subject: s.subject,
                bodyHtml: s.bodyHtml,
                bodyText: htmlToText(s.bodyHtml),
                contactId: s.contactId ?? undefined,
                missionId: s.missionId ?? undefined,
                sentById: s.sentById,
                templateId: s.templateId ?? undefined,
                sender: toSendSender(sender),
            });
            await prisma.scheduledEmail.update({
                where: { id: s.id },
                data: result.success
                    ? { status: "SENT", emailId: result.emailId ?? null, error: null }
                    : { status: "FAILED", error: (result.error || "Échec de l'envoi").slice(0, 1000) },
            });
            if (result.success) sent++;
            else failed++;
        } catch (err) {
            failed++;
            await prisma.scheduledEmail
                .update({ where: { id: s.id }, data: { status: "FAILED", error: (err as Error).message?.slice(0, 1000) ?? "Erreur" } })
                .catch(() => undefined);
        }
    }
    return { sent, failed };
}
