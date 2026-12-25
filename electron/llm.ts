import { CLAUDE_FAST_MODEL, LLMHelper } from "./LLMHelper";
import { askClaudePlan, keepClaudePlanReady } from "./claudePlan";
import { getSecret, readSettings } from "./store";

export const llmHelper = new LLMHelper(() => ({
  selectedModel: readSettings().selectedModel ?? "",
  groqKey: getSecret("groqApiKey") || process.env.GROQ_API_KEY || "",
  geminiKey: getSecret("geminiApiKey") || process.env.GEMINI_API_KEY || "",
  claudeKey: getSecret("claudeApiKey"),
}), askClaudePlan);

/** Call when the app opens and when the selected model changes. */
export const prepareSelectedModel = () =>
  keepClaudePlanReady(
    readSettings().selectedModel === "claude-plan" ? CLAUDE_FAST_MODEL : undefined,
  );
