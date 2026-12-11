// ============================================
// POST /api/ai/openai/rdv-fiche
// Extract structured "fiche RDV" sections from a transcription.
// ============================================

import { NextRequest } from "next/server";
import {
  successResponse,
  errorResponse,
  requireAuth,
  withErrorHandler,
  validateRequest,
} from "@/lib/api-utils";
import { z } from "zod";
import { getBrand } from "@/lib/brand/server";
import { integrationKey } from "@/lib/integrations/keys";
import {
  TAILEE_RUN_HEADER,
  isTaileeActive,
  newTaileeRunId,
  reportTaileeOutcome,
  taileeBaseUrl,
  taileeModelId,
} from "@/lib/ai/providers/tailee";

const schema = z.object({
  transcription: z.string().min(20, "Transcription requise").max(120_000, "Transcription trop longue"),
});

const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";
const OPENAI_MODEL = "gpt-4o-mini";

export const POST = withErrorHandler(async (request: NextRequest) => {
  await requireAuth(request);

  // tailee pilot (AI_GATEWAY=tailee): same prompt and parameters, tailee's
  // endpoint and key, one run per sheet. Success = the reply is a JSON object
  // (the check below); anything else reports a failure.
  const tailee = isTaileeActive();
  const keyName = tailee ? "TAILEE_API_KEY" : "OPENAI_API_KEY";
  const apiKey = integrationKey(keyName);
  if (!apiKey) return errorResponse(`${keyName} non configurée`, 503);
  const runId = tailee ? newTaileeRunId("rdv-fiche") : undefined;
  const fail = (message: string, status: number) => {
    if (runId) void reportTaileeOutcome(runId, "failure", { apiKey });
    return errorResponse(message, status);
  };

  const { transcription } = await validateRequest(request, schema);

  const brand = await getBrand();
  const systemPrompt = `Tu es un assistant de compte-rendu commercial (CRM ${brand.name}).

Ta tâche: à partir d'une transcription d'échange (appel / RDV), extraire et structurer les informations dans une "fiche RDV".

Retourne UNIQUEMENT un JSON valide avec EXACTEMENT ces clés (toutes présentes, même si vides):
- "contexte"
- "besoinsProblemes"
- "solutionsEnPlace"
- "objectionsFreins"
- "notesImportantes"

Contraintes:
- Écris en français.
- Pas de blabla, pas de Markdown, pas de texte hors JSON.
- Chaque champ doit être une chaîne de caractères (string).`;

  const userPrompt = `Transcription (source brute) :

${transcription.trim()}

Extrais les sections demandées. Si une section est absente, mets une chaîne vide.`;

  let response: Response;
  try {
    response = await fetch(tailee ? `${taileeBaseUrl()}/chat/completions` : OPENAI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      ...(runId ? { [TAILEE_RUN_HEADER]: runId } : {}),
    },
    body: JSON.stringify({
      model: tailee ? taileeModelId(OPENAI_MODEL) : OPENAI_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
      max_tokens: 1200,
      response_format: { type: "json_object" },
    }),
  });
  } catch (err) {
    if (runId) void reportTaileeOutcome(runId, "failure", { apiKey });
    throw err;
  }

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    console.error("OpenAI rdv-fiche error:", err);
    return fail(
      (err as { error?: { message?: string } })?.error?.message || "Erreur OpenAI",
      response.status
    );
  }

  const result = await response.json();
  const content = result.choices?.[0]?.message?.content?.trim();
  if (!content) return fail("Réponse vide d'OpenAI", 500);

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    console.error("Failed to parse OpenAI response:", content);
    return fail("Impossible de parser la réponse d'OpenAI", 500);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fail("Réponse OpenAI invalide", 500);
  }

  const obj = parsed as Record<string, unknown>;
  const fiche = {
    contexte: typeof obj.contexte === "string" ? obj.contexte.trim() : "",
    besoinsProblemes: typeof obj.besoinsProblemes === "string" ? obj.besoinsProblemes.trim() : "",
    solutionsEnPlace: typeof obj.solutionsEnPlace === "string" ? obj.solutionsEnPlace.trim() : "",
    objectionsFreins: typeof obj.objectionsFreins === "string" ? obj.objectionsFreins.trim() : "",
    notesImportantes: typeof obj.notesImportantes === "string" ? obj.notesImportantes.trim() : "",
  };

  if (runId) void reportTaileeOutcome(runId, "success", { apiKey });
  return successResponse({ fiche, usage: result.usage });
});
