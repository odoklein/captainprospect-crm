// ============================================
// EMAIL SIGNATURE RENDERING — pure, safe on the client too (live previews in
// « Ma signature » and the mission settings). lib/email/signature.ts resolves
// which text applies and renders it with these helpers.
// ============================================

import { escapeHtml, renderTemplateString } from "@/lib/email/template-render";

export interface SenderIdentity {
    name: string;
    firstName: string;
    title: string;
    phone: string;
    email: string;
}

export const SENDER_FIELD_LABELS: Record<string, string> = {
    senderTitle: "poste",
    senderPhone: "téléphone",
};

function linkify(escaped: string): string {
    return escaped
        .replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, (url) => `<a href="${url}" style="color:#2563eb">${url}</a>`)
        .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, (mail) => `<a href="mailto:${mail}" style="color:#2563eb">${mail}</a>`);
}

/**
 * Plain-text signature → email HTML. Variables are filled first, then
 * everything is escaped, so neither the text nor the values can inject HTML.
 * Lines whose only content was an empty variable disappear.
 */
export function renderSignature(text: string, variables: Record<string, string>, logoUrl?: string | null): string {
    const lines = text
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => {
            const hadVariable = /\{\{[^}]+\}\}/.test(line);
            let rendered = renderTemplateString(line, variables).replace(/\s+$/, "");
            // "{{senderTitle}}, {{clientName}}" without a title: no leading comma
            if (hadVariable) rendered = rendered.replace(/^[\s,|\-–—:]+/, "");
            // "{{senderPhone}}" alone on a line, empty for this SDR: drop the line
            if (hadVariable && !rendered.replace(/[\s|,.\-–—:]/g, "")) return null;
            return rendered;
        })
        .filter((l): l is string => l !== null);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    while (lines.length && !lines[0].trim()) lines.shift();
    if (!lines.length && !logoUrl) return "";

    const body = lines.map((l, i) => (i === 0 ? `<strong>${linkify(escapeHtml(l))}</strong>` : linkify(escapeHtml(l)))).join("<br>");
    const safeLogo = logoUrl && /^https:\/\//i.test(logoUrl) ? escapeHtml(logoUrl) : null;
    const logo = safeLogo ? `<img src="${safeLogo}" alt="" style="display:block;max-height:48px;max-width:180px;margin:0 0 8px 0;border:0" />` : "";
    return `<div class="cp-signature" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#475569">${logo}${body}</div>`;
}

export function senderVariables(sender: Pick<SenderIdentity, "name" | "firstName" | "title" | "phone" | "email">, mission: { name: string; clientName: string | null } | null): Record<string, string> {
    return {
        senderName: sender.name,
        senderFirstName: sender.firstName,
        senderLastName: sender.name.split(/\s+/).slice(1).join(" "),
        senderTitle: sender.title,
        senderPhone: sender.phone,
        senderEmail: sender.email,
        missionName: mission?.name ?? "",
        clientName: mission?.clientName ?? "",
    };
}

/** Variables a signature text uses that are empty for this sender. */
export function missingSenderFields(text: string, vars: Record<string, string>): string[] {
    const out: string[] = [];
    for (const key of Object.keys(SENDER_FIELD_LABELS)) {
        if (new RegExp(`\\{\\{\\s*${key}\\b`, "i").test(text) && !vars[key]) out.push(SENDER_FIELD_LABELS[key]);
    }
    return out;
}
