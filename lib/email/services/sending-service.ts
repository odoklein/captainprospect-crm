// ============================================
// EMAIL SENDING SERVICE
// Handles email sending with tracking
// ============================================

import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/encryption";
import { inlineHtmlForEmail } from "./inline-styles";
import {
  getEmailProvider,
  OAuthTokens,
  SendEmailParams,
  EmailAddress,
} from "../providers";
import { Mailbox } from "@prisma/client";
import { randomUUID } from "crypto";
import { crmLinkingService, type ResolvedLinks } from "./linking-service";
import { classifyHit, hashIp, injectPixel, wrapLinks } from "../tracking";

/** Placeholder the inbox composer puts where the mailbox signature belongs. */
export const SIGNATURE_MARKER = "<!--cp-signature-->";

/** Message time for ordering: received (inbound/synced), else sent, else created. */
function messageTime(m: { receivedAt: Date | null; sentAt: Date | null; createdAt: Date }): number {
  return (m.receivedAt ?? m.sentAt ?? m.createdAt).getTime();
}

// ============================================
// TYPES
// ============================================

export interface SendOptions {
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  subject: string;
  bodyHtml?: string;
  bodyText?: string;
  attachments?: {
    filename: string;
    content: Buffer;
    mimeType: string;
  }[];
  trackPixelId?: string; // Legacy support
  trackingPixelId?: string;
  inReplyTo?: string;
  threadId?: string;
  /** Outreach / mission context (quick-send from SDR) */
  contactId?: string;
  missionId?: string;
  sentById?: string;
  templateId?: string;
  trackOpens?: boolean;
  /** false = links are sent as written (defaults to trackOpens). */
  trackClicks?: boolean;
  /**
   * Signature and From name resolved for the sender (lib/email/signature.ts).
   * Absent = the mailbox signature and name, as before.
   */
  sender?: { signatureHtml: string | null; fromName: string | null };
}

export interface SendResult {
  success: boolean;
  messageId?: string;
  threadId?: string;
  emailId?: string;
  error?: string;
}

// ============================================
// SENDING SERVICE CLASS
// ============================================

export class EmailSendingService {
  // ============================================
  // SEND EMAIL
  // ============================================

  async sendEmail(
    mailboxId: string,
    options: SendOptions,
  ): Promise<SendResult> {
    try {
      // Get mailbox
      const mailbox = await prisma.mailbox.findUnique({
        where: { id: mailboxId },
      });

      if (!mailbox) {
        return { success: false, error: "Mailbox not found" };
      }

      if (!mailbox.isActive) {
        return { success: false, error: "Mailbox is inactive" };
      }

      // Check daily send limit
      await this.checkAndResetDailyLimit(mailbox);

      if (mailbox.sentToday >= mailbox.dailySendLimit) {
        return { success: false, error: "Daily send limit reached" };
      }

      // Tracking: global switch, the caller's choice, then the mission's switch.
      const globalTrackingEnabled =
        process.env.EMAIL_TRACKING_ENABLED !== "false";
      let missionTracks = true;
      if (options.missionId) {
        const mission = await prisma.mission.findUnique({
          where: { id: options.missionId },
          select: { trackEmailOpens: true },
        });
        missionTracks = mission?.trackEmailOpens ?? true;
      }
      const shouldTrackOpens =
        globalTrackingEnabled && missionTracks && options.trackOpens !== false;
      const shouldTrackClicks =
        shouldTrackOpens && (options.trackClicks ?? options.trackOpens) !== false;

      const trackingPixelId = shouldTrackOpens
        ? options.trackingPixelId || options.trackPixelId || randomUUID()
        : undefined;

      // Signature: the sender's (resolved by the caller) or the mailbox's.
      // The inbox composer marks where it goes (above a quoted reply/forward)
      // with SIGNATURE_MARKER; otherwise it goes last.
      const signatureHtml = options.sender
        ? options.sender.signatureHtml
        : mailbox.signatureHtml;
      const fromName = options.sender?.fromName || mailbox.displayName || undefined;
      let bodyHtml = options.bodyHtml;
      if (bodyHtml && bodyHtml.includes(SIGNATURE_MARKER)) {
        bodyHtml = bodyHtml.replace(
          SIGNATURE_MARKER,
          signatureHtml ? `<br/>${signatureHtml}` : "",
        );
      } else if (signatureHtml && bodyHtml) {
        bodyHtml = `${bodyHtml}<br/><br/>${signatureHtml}`;
      } else if (!options.sender && mailbox.signature && options.bodyText) {
        options.bodyText = `${options.bodyText}\n\n${mailbox.signature}`;
      }

      // Inline CSS for email client compatibility (Gmail, Outlook, etc.)
      if (bodyHtml) {
        bodyHtml = inlineHtmlForEmail(bodyHtml);
      }

      // What leaves carries tracked links and the pixel; what we store is the
      // clean copy, so reading it in the CRM never counts as an open.
      let sentHtml = bodyHtml;
      if (sentHtml && trackingPixelId) {
        const trackingDomain = mailbox.trackingDomain || undefined;
        if (shouldTrackClicks) sentHtml = wrapLinks(sentHtml, trackingPixelId, trackingDomain);
        sentHtml = injectPixel(sentHtml, trackingPixelId, trackingDomain);
      }

      // Replying inside a CRM thread: options.threadId is OUR thread id. The
      // provider needs its own thread id (Gmail threadId, Outlook conversation…)
      // and the RFC Message-ID of the message we answer (In-Reply-To).
      // A thread of another mailbox is ignored: the email starts a new thread.
      const existingThread = options.threadId
        ? await prisma.emailThread.findFirst({
            where: { id: options.threadId, mailboxId },
            select: {
              id: true,
              providerThreadId: true,
              participantEmails: true,
              contactId: true,
              missionId: true,
              clientId: true,
            },
          })
        : null;

      let inReplyTo = options.inReplyTo;
      if (!inReplyTo && existingThread) {
        const lastMessages = await prisma.email.findMany({
          where: { threadId: existingThread.id, providerMessageId: { not: null } },
          select: { providerMessageId: true, receivedAt: true, sentAt: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 10,
        });
        const latest = lastMessages
          .sort((a, b) => messageTime(b) - messageTime(a))
          .find((m) => m.providerMessageId?.includes("@"));
        // Only RFC Message-IDs (<x@y>) make sense in an In-Reply-To header
        if (latest?.providerMessageId) {
          const id = latest.providerMessageId.trim();
          inReplyTo = id.startsWith("<") ? id : `<${id}>`;
        }
      }

      // Build send params
      const sendParams: SendEmailParams = {
        from: {
          email: mailbox.email,
          name: fromName,
        },
        to: options.to,
        cc: options.cc,
        bcc: options.bcc,
        subject: options.subject,
        bodyHtml: sentHtml,
        bodyText: options.bodyText,
        attachments: options.attachments?.map((a) => ({
          filename: a.filename,
          mimeType: a.mimeType,
          size: a.content.length,
          content: a.content,
        })),
        trackingPixelId: trackingPixelId || undefined,
        inReplyTo,
        threadId: existingThread?.providerThreadId || undefined,
      };

      let result: {
        success: boolean;
        messageId?: string;
        threadId?: string;
        error?: string;
      };

      // Handle different provider types
      if (mailbox.provider === "CUSTOM") {
        // IMAP/SMTP - use password-based auth
        if (!mailbox.password || !mailbox.smtpHost) {
          return { success: false, error: "SMTP configuration incomplete" };
        }

        // Import ImapProvider dynamically to avoid circular deps
        const { ImapProvider } = await import("../providers/imap");

        const imapConfig = {
          email: mailbox.email,
          password: decrypt(mailbox.password),
          imapHost: mailbox.imapHost || "",
          imapPort: mailbox.imapPort || 993,
          smtpHost: mailbox.smtpHost,
          smtpPort: mailbox.smtpPort || 587,
        };

        const imapProvider = new ImapProvider(imapConfig);
        result = await imapProvider.sendEmail({} as OAuthTokens, sendParams);
      } else if ((mailbox.provider as string) === "REACHINBOX") {
        // ReachInbox - API key auth via accessToken
        if (!mailbox.accessToken) {
          return { success: false, error: "ReachInbox API key missing" };
        }

        const provider = getEmailProvider(mailbox.provider);
        const tokens: OAuthTokens = { accessToken: decrypt(mailbox.accessToken) };
        result = await provider.sendEmail(tokens, sendParams);
      } else {
        // OAuth providers (Gmail, Outlook)
        const provider = getEmailProvider(mailbox.provider);
        let tokens = this.getTokensFromMailbox(mailbox);

        // Check if tokens need refresh
        if (mailbox.tokenExpiry && new Date() >= mailbox.tokenExpiry) {
          if (!mailbox.refreshToken) {
            return { success: false, error: "Token expired" };
          }

          const refreshedTokens = await provider.refreshTokens(
            decrypt(mailbox.refreshToken),
          );

          // Update mailbox with new tokens
          await prisma.mailbox.update({
            where: { id: mailboxId },
            data: {
              accessToken: refreshedTokens.accessToken,
              refreshToken:
                refreshedTokens.refreshToken || mailbox.refreshToken,
              tokenExpiry: refreshedTokens.expiresAt,
            },
          });

          tokens = refreshedTokens;
        }

        result = await provider.sendEmail(tokens, sendParams);
      }

      if (!result.success) {
        return { success: false, error: result.error };
      }

      // CRM links carried by the email (contact → mission → client), so a
      // thread started from the call screen or a sequence is linked from birth.
      const links =
        options.contactId || options.missionId
          ? await crmLinkingService
              .resolveOutboundLinks({ contactId: options.contactId, missionId: options.missionId })
              .catch(() => ({}) as ResolvedLinks)
          : ({} as ResolvedLinks);

      const recipients = [
        ...options.to.map((t) => t.email),
        ...(options.cc?.map((c) => c.email) ?? []),
      ].map((e) => e.toLowerCase());

      // Create or update thread
      let thread: { id: string } | null = existingThread;

      if (!thread && result.threadId) {
        // Try to find by provider thread ID
        thread = await prisma.emailThread.findFirst({
          where: {
            mailboxId,
            providerThreadId: result.threadId,
          },
          select: { id: true },
        });
      }

      if (!thread) {
        // Create new thread, linked from birth
        thread = await prisma.emailThread.create({
          data: {
            mailboxId,
            subject: options.subject,
            snippet: options.bodyText?.substring(0, 200),
            participantEmails: Array.from(new Set(recipients)),
            providerThreadId: result.threadId,
            lastEmailAt: new Date(),
            isRead: true,
            contactId: links.contactId,
            missionId: links.missionId,
            clientId: links.clientId,
          },
          select: { id: true },
        });
      } else {
        // Existing thread: complete missing links and participants (never overwrite)
        const current = await prisma.emailThread.findUnique({
          where: { id: thread.id },
          select: { participantEmails: true, contactId: true, missionId: true, clientId: true },
        });
        if (current) {
          const participants = Array.from(new Set([...current.participantEmails, ...recipients]));
          await prisma.emailThread.update({
            where: { id: thread.id },
            data: {
              ...(participants.length !== current.participantEmails.length && { participantEmails: participants }),
              ...(!current.contactId && links.contactId && { contactId: links.contactId }),
              ...(!current.missionId && links.missionId && { missionId: links.missionId }),
              ...(!current.clientId && links.clientId && { clientId: links.clientId }),
            },
          });
        }
      }

      // Create email record
      const email = await prisma.email.create({
        data: {
          mailboxId,
          threadId: thread.id,
          fromAddress: mailbox.email,
          fromName: fromName ?? null,
          toAddresses: options.to.map((t) => t.email),
          ccAddresses: options.cc?.map((c) => c.email) || [],
          bccAddresses: options.bcc?.map((b) => b.email) || [],
          subject: options.subject,
          bodyHtml,
          bodyText: options.bodyText,
          snippet: options.bodyText?.substring(0, 200),
          direction: "OUTBOUND",
          status: "SENT",
          trackingPixelId,
          providerMessageId: result.messageId,
          providerThreadId: result.threadId,
          sentAt: new Date(),
          contactId: options.contactId ?? undefined,
          missionId: options.missionId ?? undefined,
          sentById: options.sentById ?? undefined,
          templateId: options.templateId ?? undefined,
        },
      });

      await prisma.emailThread.update({
        where: { id: thread.id },
        data: {
          lastEmailAt: new Date(),
          snippet: options.bodyText?.substring(0, 200),
          // A new message brings the conversation back out of the trash
          isTrashed: false,
        },
      });

      // Increment sent count
      await prisma.mailbox.update({
        where: { id: mailboxId },
        data: { sentToday: { increment: 1 } },
      });

      return {
        success: true,
        messageId: result.messageId,
        threadId: thread.id,
        emailId: email.id,
      };
    } catch (error) {
      console.error("Send email error:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  }

  // ============================================
  // SCHEDULE SEND (Queue)
  // ============================================

  async scheduleSend(
    mailboxId: string,
    options: SendOptions,
    _scheduledAt?: Date,
  ): Promise<{ success: boolean; jobId?: string; error?: string }> {
    try {
      void _scheduledAt;

      const { scheduleEmailSend } = await import("../queue");

      const job = await scheduleEmailSend({
        mailboxId,
        to: options.to,
        cc: options.cc,
        bcc: options.bcc,
        subject: options.subject,
        bodyHtml: options.bodyHtml,
        bodyText: options.bodyText,
        trackingPixelId: options.trackingPixelId,
        inReplyTo: options.inReplyTo,
      });

      return {
        success: true,
        jobId: job.id,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to schedule",
      };
    }
  }

  // ============================================
  // TRACKING
  // ============================================

  async recordOpen(
    trackingPixelId: string,
    metadata?: {
      ipAddress?: string;
      userAgent?: string;
      fromCrmUser?: boolean;
    },
  ): Promise<void> {
    await this.recordHit("OPEN", trackingPixelId, metadata);
  }

  async recordClick(
    trackingPixelId: string,
    url: string,
    metadata?: {
      ipAddress?: string;
      userAgent?: string;
      fromCrmUser?: boolean;
    },
  ): Promise<void> {
    await this.recordHit("CLICK", trackingPixelId, { ...metadata, url });
  }

  /**
   * One open or click: an EmailEvent row, the raw counters, and the human
   * counters and status only when a person (not a scanner, nor one of us)
   * is behind it.
   */
  private async recordHit(
    type: "OPEN" | "CLICK",
    trackingPixelId: string,
    metadata?: { ipAddress?: string; userAgent?: string; fromCrmUser?: boolean; url?: string },
  ): Promise<void> {
    const email = await prisma.email.findUnique({
      where: { trackingPixelId },
      select: { id: true, status: true, sentAt: true, firstHumanOpenAt: true, sequenceStepId: true },
    });
    if (!email) return;

    const now = new Date();
    const recentClicks =
      type === "CLICK"
        ? await prisma.emailEvent.count({
            where: { emailId: email.id, type: "CLICK", at: { gte: new Date(now.getTime() - 2000) } },
          })
        : 0;
    const { isMachine, reason } = classifyHit({
      type,
      sentAt: email.sentAt,
      at: now,
      userAgent: metadata?.userAgent ?? null,
      fromCrmUser: !!metadata?.fromCrmUser,
      recentClicks,
    });

    await prisma.emailEvent.create({
      data: {
        emailId: email.id,
        type,
        at: now,
        url: metadata?.url?.slice(0, 2000),
        userAgent: metadata?.userAgent?.slice(0, 500),
        ipHash: hashIp(metadata?.ipAddress ?? null),
        isMachine,
        reason,
      },
    });

    const settled = email.status === "REPLIED" || email.status === "BOUNCED";
    if (type === "OPEN") {
      await prisma.email.update({
        where: { id: email.id },
        data: {
          openCount: { increment: 1 },
          ...(isMachine
            ? {}
            : {
                humanOpenCount: { increment: 1 },
                firstHumanOpenAt: email.firstHumanOpenAt ? undefined : now,
                firstOpenedAt: email.firstHumanOpenAt ? undefined : now,
                lastOpenedAt: now,
                status: email.status === "SENT" || email.status === "DELIVERED" ? "OPENED" : undefined,
              }),
        },
      });
    } else {
      await prisma.email.update({
        where: { id: email.id },
        data: {
          clickCount: { increment: 1 },
          ...(isMachine
            ? {}
            : {
                humanClickCount: { increment: 1 },
                status: settled ? undefined : "CLICKED",
              }),
        },
      });
    }

    if (!isMachine && email.sequenceStepId) {
      await prisma.emailSequenceStep.update({
        where: { id: email.sequenceStepId },
        data: type === "OPEN" ? { totalOpened: { increment: 1 } } : { totalClicked: { increment: 1 } },
      });
    }
  }

  // ============================================
  // HELPERS
  // ============================================

  private getTokensFromMailbox(mailbox: Mailbox): OAuthTokens {
    if (!mailbox.accessToken) {
      throw new Error("No access token available");
    }

    return {
      accessToken: decrypt(mailbox.accessToken),
      refreshToken: mailbox.refreshToken
        ? decrypt(mailbox.refreshToken)
        : undefined,
      expiresAt: mailbox.tokenExpiry || undefined,
    };
  }

  private async checkAndResetDailyLimit(mailbox: Mailbox): Promise<void> {
    const now = new Date();
    const lastReset = mailbox.lastSendReset;

    // Reset if last reset was on a different day
    if (
      lastReset.getDate() !== now.getDate() ||
      lastReset.getMonth() !== now.getMonth() ||
      lastReset.getFullYear() !== now.getFullYear()
    ) {
      await prisma.mailbox.update({
        where: { id: mailbox.id },
        data: {
          sentToday: 0,
          lastSendReset: now,
        },
      });
      mailbox.sentToday = 0;
    }
  }
}

// ============================================
// EXPORT SINGLETON
// ============================================

export const emailSendingService = new EmailSendingService();
