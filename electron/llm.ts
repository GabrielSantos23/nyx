import { app } from "electron";
import { CLAUDE_FAST_MODEL, LLMHelper } from "./LLMHelper";
import { askClaudePlan, findClaudeCode, keepClaudePlanReady } from "./claudePlan";
import { getSecret, readSettings } from "./store";

// Anthropic does not let an app offer plan logins to other people, so the installer leaves it out.
export const hasClaudePlan = () => !app.isPackaged && !!findClaudeCode();

export const llmHelper = new LLMHelper(() => ({
  selectedModel: readSettings().selectedModel ?? "",
  groqKey: getSecret("groqApiKey") || process.env.GROQ_API_KEY || "",
  geminiKey: getSecret("geminiApiKey") || process.env.GEMINI_API_KEY || "",
  claudeKey: getSecret("claudeApiKey"),
}), async (...args) => {
  if (app.isPackaged)
    throw new Error("Claude (my plan) is not available in the installed app. Pick another model in Settings > AI Providers.");
  await askClaudePlan(...args);
});

/** Call when the app opens and when the selected model changes. */
export const prepareSelectedModel = () =>
  keepClaudePlanReady(
    hasClaudePlan() && readSettings().selectedModel === "claude-plan" ? CLAUDE_FAST_MODEL : undefined,
  );
