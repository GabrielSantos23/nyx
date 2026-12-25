export const formatTime = (ms: number) => {
  const date = new Date(ms);
  return date
    .toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    .toLowerCase();
};

/** 754000 to "12:34", with hours only when there are any. */
export const formatDuration = (ms: number) => {
  const total = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return hours
    ? `${hours}:${pad(minutes)}:${pad(total % 60)}`
    : `${minutes}:${pad(total % 60)}`;
};

export const getModelDisplayName = (modelId: string) => {
  if (modelId.startsWith("ollama:")) {
    return modelId.replace("ollama:", "") + " (Local)";
  }
  if (modelId.startsWith("gemini:")) {
    return modelId.includes("pro") ? "Gemini Pro" : "Gemini Flash";
  }
  if (modelId.startsWith("claude:")) {
    if (modelId.includes("opus")) return "Claude Opus";
    return modelId.includes("sonnet") ? "Claude Sonnet" : "Claude Haiku";
  }
  if (modelId.startsWith("groq:")) {
    return modelId.includes("qwen") ? "Groq Qwen" : "Groq GPT-OSS";
  }
  return modelId;
};
