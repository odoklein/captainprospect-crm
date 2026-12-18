// Which model each step of the « Brief du matin » runs on.
import { getAssistantModelConfig } from "@/lib/ai/agent/models";

/** Economic default for both steps of the brief; PILOTAGE_BRIEF_MODEL / PILOTAGE_BRIEF_DEEP_MODEL override. */
export const BRIEF_DEFAULT_MODEL = "gpt-4.1-mini";

/** A DeepSeek-only agency keeps its DeepSeek models: it has no OpenAI key for gpt-4.1-mini. */
export function briefModel(step: "mission" | "final", env: Record<string, string | undefined> = process.env): string {
    const set = (step === "mission" ? env.PILOTAGE_BRIEF_MODEL : env.PILOTAGE_BRIEF_DEEP_MODEL)?.trim();
    if (set) return set;
    const cfg = getAssistantModelConfig(env as NodeJS.ProcessEnv);
    if (cfg.primary.startsWith("deepseek")) return step === "mission" ? cfg.primary : cfg.deepModel;
    return BRIEF_DEFAULT_MODEL;
}
