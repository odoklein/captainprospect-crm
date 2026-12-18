/**
 * The AI half of the script companion (app/api/campaigns/[id]/script-companion):
 * read a campaign and its last week of call notes, ask the model for an
 * improved script. Saving it in the campaign rules stays in the route.
 */

import { prisma } from "@/lib/prisma";
import { integrationKey } from "@/lib/integrations/keys";
import { chatCompletionsFetch } from "@/lib/ai/providers/chat-fetch";

/** SCRIPT_COMPANION_MODEL overrides the model, read per call (scripts/tailee-runs.ts sets a cheaper one). */
const companionModel = () => process.env.SCRIPT_COMPANION_MODEL?.trim() || "gpt-4o";

export function parseScriptContent(script: string | null): string {
    if (!script) return "";
    try {
        const parsed = JSON.parse(script) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object") return script;
        const ordered = ["intro", "discovery", "objection", "closing"]
            .map((key) => {
                const value = parsed[key];
                return typeof value === "string" ? value.trim() : "";
            })
            .filter(Boolean);
        return ordered.join("\n\n");
    } catch {
        return script;
    }
}

export interface ImprovedScriptInput {
    campaignId: string;
    campaignName: string;
    missionName: string;
    objective: string;
    clientName: string;
    channel: string;
    icp: string;
    pitch: string;
    currentScript: string;
    notes: string[];
}

/** One « script-companion » model call: the campaign's script rewritten from recent call notes. Null when there is nothing to work from or the call fails. */
export async function buildImprovedAiScript(params: ImprovedScriptInput): Promise<string | null> {
    const apiKey = integrationKey("OPENAI_API_KEY");
    if (!apiKey) return null;
    if (params.notes.length === 0) return null;

    const topNotes = params.notes.slice(0, 40).map((n, i) => `${i + 1}. ${n}`).join("\n");
    const prompt = `
Tu es un coach SDR expert. Ta mission: améliorer un script existant en te basant sur les retours d'appels réels.

Contexte:
- Client: ${params.clientName}
- Mission: ${params.missionName}
- Campagne: ${params.campaignName}
- Canal: ${params.channel}
- Objectif: ${params.objective}
- ICP: ${params.icp}
- Pitch: ${params.pitch}

Script actuel:
${params.currentScript || "(vide)"}

Commentaires d'appels (notes SDR):
${topNotes}

Instructions:
- Produis UN SEUL script amélioré, prêt à être utilisé tel quel.
- Le script doit corriger les points faibles vus dans les notes.
- Garde un style naturel, concret, orienté RDV.
- Français uniquement.
- Réponds uniquement avec le script final (pas d'explication).
`.trim();

    const response = await chatCompletionsFetch("script-companion", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model: companionModel(),
            messages: [
                { role: "system", content: "Tu améliores des scripts SDR B2B à partir de feedback terrain." },
                { role: "user", content: prompt },
            ],
            temperature: 0.5,
            max_tokens: 1800,
        }),
    });
    if (!response.ok) return null;
    const json = await response.json();
    const content = json?.choices?.[0]?.message?.content;
    return typeof content === "string" ? content.trim() : null;
}

/** The campaign and its call notes of the 7 days before `now`; null when the campaign does not exist. */
export async function loadImprovedScriptInput(campaignId: string, now: Date = new Date()): Promise<ImprovedScriptInput | null> {
    const campaign = await prisma.campaign.findUnique({
        where: { id: campaignId },
        select: {
            id: true,
            name: true,
            script: true,
            icp: true,
            pitch: true,
            mission: {
                select: {
                    name: true,
                    objective: true,
                    channel: true,
                    client: { select: { name: true } },
                },
            },
        },
    });
    if (!campaign) return null;

    const fromDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const actions = await prisma.action.findMany({
        where: {
            campaignId: campaignId,
            createdAt: { gte: fromDate },
            note: { not: null },
        },
        select: { note: true },
        orderBy: { createdAt: "desc" },
        take: 80,
    });
    const notes = actions
        .map((a) => a.note?.trim() || "")
        .filter(Boolean);

    return {
        campaignId: campaign.id,
        campaignName: campaign.name,
        missionName: campaign.mission.name,
        objective: campaign.mission.objective,
        clientName: campaign.mission.client.name,
        channel: campaign.mission.channel,
        icp: campaign.icp,
        pitch: campaign.pitch,
        currentScript: parseScriptContent(campaign.script),
        notes,
    };
}
