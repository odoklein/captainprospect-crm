// ============================================
// BROADCAST FIRING
// Sends the custom broadcasts a manager set to fire on an RDV event.
// ============================================

import { prisma } from "@/lib/prisma";
import { sendTransactionalEmail } from "@/lib/email/transactional";
import {
  substituteTemplateVariables,
  type RdvNotificationData,
} from "@/lib/email/templates/rdv-notification";
import { getBrand } from "@/lib/brand/server";
import { extractAutomationFromHtml } from "./compiler";
import type { BroadcastAutomation, BroadcastTriggerEvent } from "./types";

export interface RdvBroadcastContext extends RdvNotificationData {
  clientId: string;
  interlocuteurId?: string;
  /** User who took the RDV (Action.sdrId). */
  bookerId?: string;
}

/** Emails kept in ClientInterlocuteur.emails (strings or { value }) plus the portal login. */
function interlocuteurEmails(row: { emails: unknown; portalUser: { email: string | null } | null }): string[] {
  const out: string[] = [];
  const raw = Array.isArray(row.emails) ? row.emails : [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) out.push(item.trim());
    else if (item && typeof item === "object") {
      const v = (item as { value?: unknown }).value;
      if (typeof v === "string" && v.trim()) out.push(v.trim());
    }
  }
  if (row.portalUser?.email) out.push(row.portalUser.email);
  return out;
}

const PARIS_DATE = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Paris",
});
const PARIS_TIME = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Paris",
});

/** The wizard offers the rdv_notification variables; fill them, then the RDV mail's own ones. */
function render(template: string, ctx: RdvBroadcastContext, brand: Awaited<ReturnType<typeof getBrand>>): string {
  const typeLabel =
    ctx.meetingType === "VISIO" ? "Visioconférence" : ctx.meetingType === "PHYSIQUE" ? "Présentiel" : ctx.meetingType === "TELEPHONIQUE" ? "Téléphonique" : "";
  const date = ctx.scheduledAt ? PARIS_DATE.format(ctx.scheduledAt) : "";
  const vars: Record<string, string> = {
    "{{contactFirstName}}": ctx.contactFirstName ?? "",
    "{{contactLastName}}": ctx.contactLastName ?? "",
    "{{scheduledDate}}": date ? date.charAt(0).toUpperCase() + date.slice(1) : "",
    "{{scheduledTime}}": ctx.scheduledAt ? PARIS_TIME.format(ctx.scheduledAt) : "",
    "{{meetingType}}": typeLabel,
    "{{appUrl}}": ctx.appUrl || brand.appUrl,
  };
  const first = Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(k, v), template);
  return substituteTemplateVariables(first, ctx, brand);
}

async function recipientsFor(
  audience: BroadcastAutomation["audience"],
  ctx: RdvBroadcastContext
): Promise<{ client: string[]; commercial: string[] }> {
  if (audience === "BOOKER") {
    if (!ctx.bookerId) return { client: [], commercial: [] };
    const booker = await prisma.user.findUnique({ where: { id: ctx.bookerId }, select: { email: true } });
    return { client: booker?.email ? [booker.email] : [], commercial: [] };
  }

  if (audience === "INTERNAL_TEAM") {
    const managers = await prisma.user.findMany({
      where: { role: "MANAGER", isActive: true },
      select: { email: true },
    });
    return { client: managers.map((m) => m.email).filter(Boolean) as string[], commercial: [] };
  }

  const clientSide = async () => {
    const [users, client] = await Promise.all([
      prisma.user.findMany({ where: { role: "CLIENT", clientId: ctx.clientId, isActive: true }, select: { email: true } }),
      prisma.client.findUnique({ where: { id: ctx.clientId }, select: { email: true } }),
    ]);
    return [...users.map((u) => u.email), client?.email].filter(Boolean) as string[];
  };

  if (audience === "ALL_CLIENTS") return { client: await clientSide(), commercial: [] };

  if (audience === "ALL_COMMERCIALS") {
    const rows = await prisma.clientInterlocuteur.findMany({
      where: { clientId: ctx.clientId, isActive: true },
      select: { emails: true, portalUser: { select: { email: true } } },
    });
    return { client: [], commercial: rows.flatMap(interlocuteurEmails) };
  }

  // EVENT: the client's people and the commercial the RDV was booked for.
  const row = ctx.interlocuteurId
    ? await prisma.clientInterlocuteur.findUnique({
        where: { id: ctx.interlocuteurId },
        select: { emails: true, portalUser: { select: { email: true } } },
      })
    : null;
  return { client: await clientSide(), commercial: row ? interlocuteurEmails(row) : [] };
}

/**
 * Sends every custom broadcast whose trigger is `event` and whose email action
 * is on. Returns true when one of them targets the event's own people
 * (audience EVENT), so the caller skips its built-in email and nobody gets two.
 * Client-facing audiences honour the per-client RDV email opt-out
 * (managers and the booker are always mailed). Never throws.
 */
export async function fireRdvBroadcasts(
  event: BroadcastTriggerEvent,
  ctx: RdvBroadcastContext
): Promise<{ replacesBuiltIn: boolean }> {
  let replacesBuiltIn = false;
  try {
    const templates: { key: string; subject: string; bodyHtml: string }[] = await (
      prisma as any
    ).systemEmailTemplate.findMany({
      where: { key: { startsWith: "custom_" } },
      select: { key: true, subject: true, bodyHtml: true },
    });
    const matching = templates
      .map((t) => ({ ...t, automation: extractAutomationFromHtml(t.bodyHtml) }))
      .filter((t) => t.automation?.trigger === event && t.automation.actions.email);
    if (matching.length === 0) return { replacesBuiltIn };

    const [brand, client] = await Promise.all([
      getBrand(),
      prisma.client.findUnique({ where: { id: ctx.clientId }, select: { rdvEmailNotificationsEnabled: true } }),
    ]);
    const clientOptedOut = client?.rdvEmailNotificationsEnabled === false;

    for (const t of matching) {
      const audience = t.automation!.audience;
      if (audience === "EVENT") replacesBuiltIn = true;
      if (clientOptedOut && audience !== "INTERNAL_TEAM" && audience !== "BOOKER") continue;

      const { client: clientEmails, commercial } = await recipientsFor(audience, ctx);
      const commercialSet = new Set(commercial);
      const sends: Promise<unknown>[] = [];
      const forClient = { ...ctx };
      const forCommercial = { ...ctx, portalPath: "/commercial/portal/meetings" };
      for (const to of new Set(clientEmails)) {
        if (commercialSet.has(to)) continue;
        sends.push(sendTransactionalEmail({ to, subject: render(t.subject, forClient, brand), html: render(t.bodyHtml, forClient, brand) }));
      }
      for (const to of commercialSet) {
        sends.push(sendTransactionalEmail({ to, subject: render(t.subject, forCommercial, brand), html: render(t.bodyHtml, forCommercial, brand) }));
      }
      await Promise.allSettled(sends);
    }
  } catch (err) {
    console.warn(`[broadcast] ${event} broadcasts not sent:`, err);
  }
  return { replacesBuiltIn };
}
