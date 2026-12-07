import { brand as defaultBrand, type Brand } from "@/lib/brand";
// Brand colours for inline email styles (instance brand: getBrand()).
function emailBrandColors(b: Brand) {
  return {
    primary: b.palette.primarySeed,
    onPrimaryMuted: b.palette.primary[200],
  };
}

export interface RdvNotificationData {
  contactFirstName?: string | null;
  contactLastName?: string | null;
  companyName?: string | null;
  missionName?: string | null;
  scheduledAt?: Date | null;
  meetingType?: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null;
  meetingChannel?: "CALL" | "EMAIL" | "LINKEDIN" | null;
  meetingJoinUrl?: string | null;
  meetingAddress?: string | null;
  meetingPhone?: string | null;
  appUrl?: string;
  /** Override the portal path used in the CTA button. Defaults to /client/portal/meetings. */
  portalPath?: string;
  /**
   * "rescheduled" re-uses this layout to announce a date change rather than a
   * new booking: the wording changes and the old slot is shown struck through.
   * "cancelled" announces a cancellation: no join link / address, and a
   * reminder to remove the RDV from the recipient's own calendar.
   * "feedback" asks, once the RDV is over, how it went (or whether the
   * prospect was absent, within the 48 h reporting window).
   * "absent" confirms to the client that the absence was recorded and that
   * the team calls the prospect back to place a new RDV.
   */
  variant?: "new" | "rescheduled" | "cancelled" | "feedback" | "absent";
  /** The slot the RDV used to occupy. Only read when variant is "rescheduled". */
  previousScheduledAt?: Date | null;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("fr-FR", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
  });
}

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function meetingTypeLabel(type?: string | null): string {
  if (type === "VISIO") return "Visioconférence";
  if (type === "PHYSIQUE") return "Présentiel";
  if (type === "TELEPHONIQUE") return "Téléphonique";
  return "Non précisé";
}

function meetingTypeBadgeColor(type?: string | null): {
  bg: string;
  text: string;
} {
  if (type === "VISIO") return { bg: "#dbeafe", text: "#1d4ed8" };
  if (type === "PHYSIQUE") return { bg: "#dcfce7", text: "#15803d" };
  if (type === "TELEPHONIQUE") return { bg: "#fef9c3", text: "#854d0e" };
  return { bg: "#f3f4f6", text: "#374151" };
}

function meetingChannelLabel(channel?: string | null): string {
  if (channel === "CALL") return "Appel";
  if (channel === "EMAIL") return "Email";
  if (channel === "LINKEDIN") return "LinkedIn";
  return "Appel";
}

function connectionBlock(data: RdvNotificationData): string {
  if (data.meetingType === "VISIO" && data.meetingJoinUrl) {
    return `
      <tr>
        <td style="padding: 0 0 24px 0;">
          <table cellpadding="0" cellspacing="0" width="100%" style="background-color: #eff6ff; border-radius: 8px; border: 1px solid #bfdbfe;">
            <tr>
              <td style="padding: 16px 20px;">
                <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 600; color: #1d4ed8; text-transform: uppercase; letter-spacing: 0.05em;">
                  Lien de connexion
                </p>
                <a href="${data.meetingJoinUrl}" style="color: #1d4ed8; font-size: 14px; word-break: break-all; text-decoration: none; font-weight: 500;">
                  ${data.meetingJoinUrl}
                </a>
                <br/>
                <a href="${data.meetingJoinUrl}" style="display: inline-block; margin-top: 12px; padding: 10px 20px; background-color: #1d4ed8; color: #ffffff; font-size: 13px; font-weight: 600; border-radius: 6px; text-decoration: none;">
                  Rejoindre le meeting →
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
  }

  if (data.meetingType === "PHYSIQUE" && data.meetingAddress) {
    return `
      <tr>
        <td style="padding: 0 0 24px 0;">
          <table cellpadding="0" cellspacing="0" width="100%" style="background-color: #f0fdf4; border-radius: 8px; border: 1px solid #bbf7d0;">
            <tr>
              <td style="padding: 16px 20px;">
                <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 600; color: #15803d; text-transform: uppercase; letter-spacing: 0.05em;">
                  Adresse
                </p>
                <p style="margin: 0; font-size: 14px; color: #166534; font-weight: 500; line-height: 1.5;">
                  ${data.meetingAddress}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
  }

  if (data.meetingType === "TELEPHONIQUE" && data.meetingPhone) {
    return `
      <tr>
        <td style="padding: 0 0 24px 0;">
          <table cellpadding="0" cellspacing="0" width="100%" style="background-color: #fefce8; border-radius: 8px; border: 1px solid #fde68a;">
            <tr>
              <td style="padding: 16px 20px;">
                <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 600; color: #854d0e; text-transform: uppercase; letter-spacing: 0.05em;">
                  Numéro de téléphone
                </p>
                <p style="margin: 0; font-size: 16px; color: #78350f; font-weight: 700; letter-spacing: 0.05em;">
                  ${data.meetingPhone}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
  }

  return "";
}

/**
 * Builds the HTML body for a new RDV notification email.
 */
export function buildRdvNotificationEmail(data: RdvNotificationData, brand: Brand = defaultBrand): {
  subject: string;
  html: string;
} {
  const EMAIL_BRAND = emailBrandColors(brand);
  const appUrl = data.appUrl || brand.appUrl;
  const portalPath = data.portalPath || "/client/portal/meetings";

  const contactName = [data.contactFirstName, data.contactLastName]
    .filter(Boolean)
    .join(" ")
    .trim() || "un contact";

  const company = data.companyName || "une entreprise";
  const mission = data.missionName || "votre mission";

  const badgeColor = meetingTypeBadgeColor(data.meetingType);
  const typeLabel = meetingTypeLabel(data.meetingType);
  const channelLabel = meetingChannelLabel(data.meetingChannel);

  const isRescheduled = data.variant === "rescheduled";
  const isCancelled = data.variant === "cancelled";
  const isFeedback = data.variant === "feedback";
  const isAbsent = data.variant === "absent";

  const subject = isAbsent
    ? `Prospect absent au RDV — ${contactName} (${company})`
    : isFeedback
    ? `Votre avis sur le RDV avec ${contactName} (${company})`
    : isCancelled
    ? `RDV annulé — ${contactName} (${company})`
    : isRescheduled
      ? `RDV déplacé — ${contactName} (${company})`
      : `Nouveau RDV confirmé — ${contactName} (${company})`;

  const tone = isAbsent
    ? { bg: "#fffbeb", border: "#fcd34d", text: "#b45309", badge: "Prospect absent", title: "Le prospect ne s'est pas présenté" }
    : isFeedback
    ? { bg: "#eff6ff", border: "#93c5fd", text: "#1d4ed8", badge: "Votre avis", title: "Comment s'est passé ce rendez-vous ?" }
    : isCancelled
    ? { bg: "#fef2f2", border: "#fca5a5", text: "#b91c1c", badge: "RDV annulé", title: "Un rendez-vous a été annulé" }
    : isRescheduled
      ? { bg: "#fffbeb", border: "#fcd34d", text: "#b45309", badge: "RDV déplacé", title: "Votre rendez-vous a été déplacé" }
      : { bg: "#f0fdf4", border: "#86efac", text: "#15803d", badge: "Nouveau RDV confirmé", title: "Un rendez-vous a été réservé" };

  const intro = isAbsent
    ? `L'absence de <strong style="color: #0f172a;">${contactName}</strong> (${company}) au rendez-vous de votre mission <strong style="color: #0f172a;">${mission}</strong> a bien été enregistrée. Notre équipe le rappelle en priorité pour replacer un rendez-vous, et vous prévient dès qu'il est confirmé.`
    : isFeedback
    ? `Le rendez-vous avec <strong style="color: #0f172a;">${contactName}</strong> (${company}) sur votre mission <strong style="color: #0f172a;">${mission}</strong> a eu lieu. Dites-nous en 30 secondes comment il s'est passé. <strong style="color: #0f172a;">Si le prospect était absent, signalez-le sous 48 h</strong> : nous le rappelons pour replacer le RDV.`
    : isCancelled
    ? `Le rendez-vous avec <strong style="color: #0f172a;">${contactName}</strong> (${company}) sur votre mission <strong style="color: #0f172a;">${mission}</strong> a été annulé. Il n'aura pas lieu au créneau indiqué ci-dessous.`
    : isRescheduled
      ? `La date du rendez-vous avec <strong style="color: #0f172a;">${contactName}</strong> (${company}) sur votre mission <strong style="color: #0f172a;">${mission}</strong> a changé. Voici le nouveau créneau :`
      : `Un nouveau rendez-vous a été réservé sur votre mission <strong style="color: #0f172a;">${mission}</strong>.`;

  const agendaReminder = isCancelled
    ? `<table cellpadding="0" cellspacing="0" width="100%" style="background-color: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; margin-bottom: 24px;">
        <tr>
          <td style="padding: 14px 18px; font-size: 14px; color: #92400e; line-height: 1.5;">
            <strong>Pensez à supprimer ce rendez-vous de votre agenda</strong> (Google Agenda, Outlook…) pour qu'il ne reste pas planifié.
          </td>
        </tr>
      </table>`
    : "";

  const previousDateRow =
    isRescheduled && data.previousScheduledAt
      ? `<tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
          <table cellpadding="0" cellspacing="0" width="100%">
            <tr>
              <td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Ancien créneau</td>
              <td style="font-size: 13px; color: #9ca3af; font-weight: 500; text-decoration: line-through;">${capitalize(formatDate(data.previousScheduledAt))} à ${formatTime(data.previousScheduledAt)}</td>
            </tr>
          </table>
        </td>
      </tr>`
      : "";

  const dateRow = data.scheduledAt
    ? `<tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
          <table cellpadding="0" cellspacing="0" width="100%">
            <tr>
              <td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Date</td>
              <td style="font-size: 13px; color: #111827; font-weight: 600;">${capitalize(formatDate(data.scheduledAt))}</td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
          <table cellpadding="0" cellspacing="0" width="100%">
            <tr>
              <td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Heure</td>
              <td style="font-size: 13px; color: #111827; font-weight: 600;">${formatTime(data.scheduledAt)} (Paris)</td>
            </tr>
          </table>
        </td>
      </tr>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">

  <!-- Wrapper -->
  <table cellpadding="0" cellspacing="0" width="100%" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%;">

          <!-- HEADER -->
          <tr>
            <td style="background-color: ${EMAIL_BRAND.primary}; border-radius: 12px 12px 0 0; padding: 28px 36px; text-align: center;">
              <img src="${appUrl}${brand.logos.fullInverse}" alt="${brand.name}" height="30" style="height: 30px; width: auto; border: 0; display: inline-block;" />
              <p style="margin: 10px 0 0; font-size: 13px; color: ${EMAIL_BRAND.onPrimaryMuted}; letter-spacing: 0.04em; text-transform: uppercase;">
                Notification · Rendez-vous
              </p>
            </td>
          </tr>

          <!-- BODY CARD -->
          <tr>
            <td style="background-color: #ffffff; padding: 36px 36px 28px; border-left: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0;">

              <!-- Success badge -->
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background-color: ${tone.bg}; border: 1px solid ${tone.border}; border-radius: 20px; padding: 5px 14px; display: inline-block;">
                    <span style="font-size: 12px; font-weight: 700; color: ${tone.text}; text-transform: uppercase; letter-spacing: 0.06em;">
                      ${tone.badge}
                    </span>
                  </td>
                </tr>
              </table>

              <h1 style="margin: 18px 0 8px; font-size: 22px; font-weight: 800; color: #0f172a; line-height: 1.3;">
                ${tone.title}
              </h1>
              <p style="margin: 0 0 24px; font-size: 15px; color: #475569; line-height: 1.6;">
                ${intro}
              </p>

              ${agendaReminder}

              <!-- Details table -->
              <table cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc; border-radius: 10px; border: 1px solid #e2e8f0; margin-bottom: 24px;">
                ${previousDateRow}
                <tr>
                  <td style="padding: 20px 20px 0;">
                    <p style="margin: 0 0 12px; font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.08em;">
                      Détails du rendez-vous
                    </p>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 0 20px 16px;">
                    <table cellpadding="0" cellspacing="0" width="100%">
                      ${dateRow}
                      <tr>
                        <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
                          <table cellpadding="0" cellspacing="0" width="100%">
                            <tr>
                              <td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Contact</td>
                              <td style="font-size: 13px; color: #111827; font-weight: 600;">${contactName}</td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
                          <table cellpadding="0" cellspacing="0" width="100%">
                            <tr>
                              <td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Entreprise</td>
                              <td style="font-size: 13px; color: #111827; font-weight: 600;">${company}</td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
                          <table cellpadding="0" cellspacing="0" width="100%">
                            <tr>
                              <td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Canal</td>
                              <td style="font-size: 13px; color: #111827; font-weight: 600;">${channelLabel}</td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding: 8px 0;">
                          <table cellpadding="0" cellspacing="0" width="100%">
                            <tr>
                              <td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Format</td>
                              <td>
                                <span style="display: inline-block; padding: 2px 10px; background-color: ${badgeColor.bg}; color: ${badgeColor.text}; font-size: 12px; font-weight: 700; border-radius: 12px;">
                                  ${typeLabel}
                                </span>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Connection block (VISIO / PHYSIQUE / TELEPHONIQUE) -->
              <table cellpadding="0" cellspacing="0" width="100%">
                ${isCancelled || isFeedback || isAbsent ? "" : connectionBlock(data)}
              </table>

              <!-- CTA button -->
              <table cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center" style="padding: 8px 0 0;">
                    <a href="${appUrl}${portalPath}"
                       style="display: inline-block; padding: 13px 32px; background-color: ${EMAIL_BRAND.primary}; color: #ffffff; font-size: 14px; font-weight: 700; border-radius: 8px; text-decoration: none; letter-spacing: 0.01em;">
                      ${isFeedback ? "Donner mon avis →" : "Voir tous mes RDVs →"}
                    </a>
                  </td>
                </tr>
              </table>

            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none; padding: 20px 36px; text-align: center;">
              <p style="margin: 0 0 4px; font-size: 12px; color: #94a3b8;">
                <strong style="color: #64748b;">${brand.name}</strong> · ${brand.tagline}
              </p>
              <p style="margin: 0; font-size: 11px; color: #cbd5e1; line-height: 1.5;">
                Vous recevez cet email car vous êtes client sur la plateforme ${brand.name}.<br/>
                Pour toute question, contactez votre chargé de compte.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>

</body>
</html>`;

  return { subject, html };
}

// ============================================
// VARIABLE SUBSTITUTION (for manager-editable templates)
// ============================================

/** All variables available in the editable template */
export const RDV_TEMPLATE_VARIABLES: { name: string; description: string }[] = [
  { name: "{{contactName}}", description: "Nom complet du contact (prénom + nom)" },
  { name: "{{companyName}}", description: "Nom de l'entreprise du contact" },
  { name: "{{missionName}}", description: "Nom de la mission" },
  { name: "{{meetingDate}}", description: "Date du RDV (ex: lundi 10 mars 2026)" },
  { name: "{{meetingTime}}", description: "Heure du RDV (ex: 14:30)" },
  { name: "{{meetingTypeLabel}}", description: "Format du RDV (Visioconférence / Présentiel / Téléphonique)" },
  { name: "{{meetingChannelLabel}}", description: "Canal du RDV (Appel / Email / LinkedIn)" },
  { name: "{{meetingJoinUrl}}", description: "Lien de connexion (VISIO uniquement)" },
  { name: "{{meetingAddress}}", description: "Adresse (PHYSIQUE uniquement)" },
  { name: "{{meetingPhone}}", description: "Numéro de téléphone (TÉLÉPHONIQUE uniquement)" },
  { name: "{{portalUrl}}", description: "Lien vers le portail client (mes RDVs)" },
];

/** Substitute {{variables}} in a template string with actual values */
export function substituteTemplateVariables(
  template: string,
  data: RdvNotificationData,
  brand: Brand = defaultBrand
): string {
  const appUrl = data.appUrl || brand.appUrl;
  const portalPath = data.portalPath || "/client/portal/meetings";

  const contactName = [data.contactFirstName, data.contactLastName]
    .filter(Boolean)
    .join(" ")
    .trim() || "un contact";

  const vars: Record<string, string> = {
    "{{contactName}}": contactName,
    "{{companyName}}": data.companyName || "une entreprise",
    "{{missionName}}": data.missionName || "votre mission",
    "{{meetingDate}}": data.scheduledAt
      ? capitalize(formatDate(data.scheduledAt))
      : "Date non définie",
    "{{meetingTime}}": data.scheduledAt
      ? formatTime(data.scheduledAt) + " (Paris)"
      : "",
    "{{meetingTypeLabel}}": meetingTypeLabel(data.meetingType),
    "{{meetingChannelLabel}}": meetingChannelLabel(data.meetingChannel),
    "{{meetingJoinUrl}}": data.meetingJoinUrl || "",
    "{{meetingAddress}}": data.meetingAddress || "",
    "{{meetingPhone}}": data.meetingPhone || "",
    "{{portalUrl}}": `${appUrl}${portalPath}`,
  };

  return Object.entries(vars).reduce(
    (str, [key, val]) => str.replaceAll(key, val),
    template
  );
}

/**
 * Build the email using a manager-saved custom template (with {{variable}} substitution).
 * Falls back to the dynamic default if no custom template is provided.
 */
export function buildRdvEmailFromCustomTemplate(
  customSubject: string,
  customBodyHtml: string,
  data: RdvNotificationData,
  brand: Brand = defaultBrand
): { subject: string; html: string } {
  return {
    subject: substituteTemplateVariables(customSubject, data, brand),
    html: substituteTemplateVariables(customBodyHtml, data, brand),
  };
}

// ============================================
// DEFAULT TEMPLATE CONSTANTS (for the manager editor)
// ============================================

export const DEFAULT_RDV_TEMPLATE_SUBJECT =
  "Nouveau RDV confirmé — {{contactName}} ({{companyName}})";

/** Starting HTML for the manager's RDV template editor, in the given brand. */
export function defaultRdvTemplateHtml(brand: Brand = defaultBrand): string {
  const EMAIL_BRAND = emailBrandColors(brand);
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Nouveau RDV confirmé</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table cellpadding="0" cellspacing="0" width="100%" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%;">

          <!-- HEADER -->
          <tr>
            <td style="background-color: ${EMAIL_BRAND.primary}; border-radius: 12px 12px 0 0; padding: 28px 36px; text-align: center;">
              <p style="margin: 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: -0.02em;">${brand.name}</p>
              <p style="margin: 6px 0 0; font-size: 13px; color: ${EMAIL_BRAND.onPrimaryMuted}; letter-spacing: 0.04em; text-transform: uppercase;">Notification · Rendez-vous</p>
            </td>
          </tr>

          <!-- BODY CARD -->
          <tr>
            <td style="background-color: #ffffff; padding: 36px 36px 28px; border-left: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0;">

              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background-color: #f0fdf4; border: 1px solid #86efac; border-radius: 20px; padding: 5px 14px;">
                    <span style="font-size: 12px; font-weight: 700; color: #15803d; text-transform: uppercase; letter-spacing: 0.06em;">Nouveau RDV confirmé</span>
                  </td>
                </tr>
              </table>

              <h1 style="margin: 18px 0 8px; font-size: 22px; font-weight: 800; color: #0f172a; line-height: 1.3;">Un rendez-vous a été réservé</h1>
              <p style="margin: 0 0 24px; font-size: 15px; color: #475569; line-height: 1.6;">
                Un nouveau rendez-vous a été réservé sur votre mission <strong style="color: #0f172a;">{{missionName}}</strong>.
              </p>

              <!-- Details table -->
              <table cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc; border-radius: 10px; border: 1px solid #e2e8f0; margin-bottom: 24px;">
                <tr><td style="padding: 20px 20px 0;"><p style="margin: 0 0 12px; font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.08em;">Détails du rendez-vous</p></td></tr>
                <tr>
                  <td style="padding: 0 20px 16px;">
                    <table cellpadding="0" cellspacing="0" width="100%">
                      <tr><td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;"><table cellpadding="0" cellspacing="0" width="100%"><tr><td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Date</td><td style="font-size: 13px; color: #111827; font-weight: 600;">{{meetingDate}}</td></tr></table></td></tr>
                      <tr><td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;"><table cellpadding="0" cellspacing="0" width="100%"><tr><td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Heure</td><td style="font-size: 13px; color: #111827; font-weight: 600;">{{meetingTime}}</td></tr></table></td></tr>
                      <tr><td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;"><table cellpadding="0" cellspacing="0" width="100%"><tr><td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Contact</td><td style="font-size: 13px; color: #111827; font-weight: 600;">{{contactName}}</td></tr></table></td></tr>
                      <tr><td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;"><table cellpadding="0" cellspacing="0" width="100%"><tr><td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Entreprise</td><td style="font-size: 13px; color: #111827; font-weight: 600;">{{companyName}}</td></tr></table></td></tr>
                      <tr><td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;"><table cellpadding="0" cellspacing="0" width="100%"><tr><td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Format</td><td style="font-size: 13px; color: #111827; font-weight: 600;">{{meetingTypeLabel}}</td></tr></table></td></tr>
                      <tr><td style="padding: 8px 0;"><table cellpadding="0" cellspacing="0" width="100%"><tr><td width="40%" style="font-size: 13px; color: #6b7280; font-weight: 500;">Canal</td><td style="font-size: 13px; color: #111827; font-weight: 600;">{{meetingChannelLabel}}</td></tr></table></td></tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA -->
              <table cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center" style="padding: 8px 0 0;">
                    <a href="{{portalUrl}}" style="display: inline-block; padding: 13px 32px; background-color: ${EMAIL_BRAND.primary}; color: #ffffff; font-size: 14px; font-weight: 700; border-radius: 8px; text-decoration: none; letter-spacing: 0.01em;">Voir tous mes RDVs →</a>
                  </td>
                </tr>
              </table>

            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none; padding: 20px 36px; text-align: center;">
              <p style="margin: 0 0 4px; font-size: 12px; color: #94a3b8;"><strong style="color: #64748b;">${brand.name}</strong> · ${brand.tagline}</p>
              <p style="margin: 0; font-size: 11px; color: #cbd5e1; line-height: 1.5;">Vous recevez cet email car vous êtes client sur la plateforme ${brand.name}.<br/>Pour toute question, contactez votre chargé de compte.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Default-brand snapshot; prefer defaultRdvTemplateHtml(await getBrand()). */
export const DEFAULT_RDV_TEMPLATE_HTML = defaultRdvTemplateHtml();
