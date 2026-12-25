export interface LLMConfig {
  selectedModel: string;
  groqKey: string;
  geminiKey: string;
  claudeKey: string;
}

export interface LLMMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AskOptions {
  system: string;
  messages: LLMMessage[];
  image?: { mimeType: string; base64: string };
  /** Answer without the image, instead of failing, when the local model cannot see. */
  imageOptional?: boolean;
  /** Slower, better reasoning. */
  smart?: boolean;
  signal?: AbortSignal;
  onChunk?: (chunk: string) => void;
}

export interface AskResult {
  content: string;
  modelUsed: string;
}

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
export const OLLAMA_URL = "http://127.0.0.1:11434";

const GROQ_MODEL = "openai/gpt-oss-120b";
const GROQ_VISION_MODEL = "qwen/qwen3.8-27b";
const GEMINI_FLASH_MODEL = "gemini-flash-latest";
const GEMINI_PRO_MODEL = "gemini-3.1-pro-preview";
export const CLAUDE_FAST_MODEL = "claude-haiku-5-5";
const CLAUDE_SMART_MODEL = "claude-opus-5-6";
// Opus would use up a plan's limits too quickly.
const CLAUDE_PLAN_SMART_MODEL = "claude-sonnet-5-6";

const MAX_HISTORY = 20;
// Reasoning models spend part of this budget before the first visible word.
const MAX_OUTPUT_TOKENS = 8192;

/** Yields complete lines, whatever way the network splits them. */
export async function* readLines(response: Response): AsyncGenerator<string> {
  if (!response.body) throw new Error("The AI provider sent no response body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines) if (line.trim()) yield line.trim();
    if (done) return;
  }
}

async function post(
  provider: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e: any) {
    if (e.name === "AbortError") throw e;
    throw new Error(
      provider === "Ollama"
        ? "Could not reach Ollama. Is it running?"
        : `Could not reach ${provider}. Check your internet connection.`,
    );
  }
  if (!response.ok) {
    const text = await response.text();
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      detail = parsed.error?.message ?? parsed.error ?? text;
    } catch {
      // Not JSON: keep the raw text.
    }
    throw new Error(
      `${provider} (${response.status}): ${String(detail).slice(0, 300)}`,
    );
  }
  return response;
}

type CloudProvider = "groq" | "gemini" | "claude";
type Provider = "ollama" | "claude-plan" | CloudProvider;
type AskPlan = (
  model: string,
  options: AskOptions,
  emit: (chunk: string) => void,
) => Promise<void>;

export class LLMHelper {
  private getConfig: () => LLMConfig;

  private askPlan?: AskPlan;

  constructor(getConfig: () => LLMConfig, askPlan?: AskPlan) {
    this.getConfig = getConfig;
    this.askPlan = askPlan;
  }

  private pickProvider(config: LLMConfig): Provider {
    // A local model was chosen for privacy, so it never falls back to the cloud.
    if (config.selectedModel.startsWith("ollama-")) return "ollama";
    // Never falls back either: another provider could charge for it.
    if (config.selectedModel === "claude-plan") return "claude-plan";
    const keys: Record<CloudProvider, string> = {
      groq: config.groqKey,
      gemini: config.geminiKey,
      claude: config.claudeKey,
    };
    const all = Object.keys(keys) as CloudProvider[];
    const selected = all.find((p) => config.selectedModel.startsWith(p));
    if (selected && keys[selected]) return selected;
    const fallback = all.find((p) => keys[p]);
    if (fallback) return fallback;
    throw new Error(
      "No AI model configured. Add a Groq, Gemini or Claude key, or pick a local Ollama model, in Settings > AI Providers.",
    );
  }

  async ask(options: AskOptions): Promise<AskResult> {
    const config = this.getConfig();
    const provider = this.pickProvider(config);
    const request = {
      ...options,
      messages: options.messages.slice(-MAX_HISTORY),
    };
    let content = "";
    const emit = (chunk: string) => {
      content += chunk;
      options.onChunk?.(chunk);
    };

    let modelUsed = "";
    try {
      if (provider === "ollama") {
        const model = config.selectedModel.slice("ollama-".length);
        modelUsed = `ollama:${model}`;
        await this.askOllama(model, request, emit);
      } else if (provider === "claude-plan") {
        const model = options.smart ? CLAUDE_PLAN_SMART_MODEL : CLAUDE_FAST_MODEL;
        modelUsed = `claude:${model}`;
        await this.askPlan!(model, request, emit);
      } else if (provider === "gemini") {
        const model =
          options.smart || config.selectedModel === "gemini-pro"
            ? GEMINI_PRO_MODEL
            : GEMINI_FLASH_MODEL;
        modelUsed = `gemini:${model}`;
        await this.askGemini(config.geminiKey, model, request, emit);
      } else if (provider === "claude") {
        const model =
          options.smart || config.selectedModel === "claude-opus"
            ? CLAUDE_SMART_MODEL
            : CLAUDE_FAST_MODEL;
        modelUsed = `claude:${model}`;
        await this.askClaude(config.claudeKey, model, request, emit);
      } else {
        const model = options.image ? GROQ_VISION_MODEL : GROQ_MODEL;
        modelUsed = `groq:${model}`;
        await this.askGroq(config.groqKey, model, request, emit);
      }
    } catch (e: any) {
      if (e.name !== "AbortError") throw e;
    }

    if (!content.trim() && !options.signal?.aborted) {
      throw new Error("The model returned an empty answer. Try again.");
    }
    return { content: content.trim(), modelUsed };
  }

  private async askGroq(
    key: string,
    model: string,
    { system, messages, image, smart, signal }: AskOptions,
    emit: (chunk: string) => void,
  ) {
    const last = messages[messages.length - 1];
    const response = await post(
      "Groq",
      GROQ_URL,
      { Authorization: `Bearer ${key}` },
      {
        model,
        stream: true,
        // Groq counts this against the tokens-per-minute limit, which is 8k on free keys.
        max_completion_tokens: smart ? 4096 : 2048,
        messages: [
          { role: "system", content: system },
          ...messages.slice(0, -1),
          image
            ? {
                role: "user",
                content: [
                  { type: "text", text: last.content },
                  {
                    type: "image_url",
                    image_url: {
                      url: `data:${image.mimeType};base64,${image.base64}`,
                    },
                  },
                ],
              }
            : last,
        ],
        ...(model === GROQ_MODEL
          ? { include_reasoning: false, reasoning_effort: smart ? "high" : "low" }
          : { reasoning_format: "hidden", reasoning_effort: smart ? "high" : "none" }),
      },
      signal,
    );
    for await (const line of readLines(response)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      const parsed = JSON.parse(data);
      if (parsed.error) throw new Error(`Groq: ${parsed.error.message}`);
      const text = parsed.choices?.[0]?.delta?.content;
      if (text) emit(text);
    }
  }

  private async askClaude(
    key: string,
    model: string,
    { system, messages, image, smart, signal }: AskOptions,
    emit: (chunk: string) => void,
  ) {
    const last = messages[messages.length - 1];
    // Claude rejects empty messages and a conversation that starts with the assistant.
    const history = messages.slice(0, -1).filter((m) => m.content.trim());
    while (history[0]?.role === "assistant") history.shift();

    const fast = model === CLAUDE_FAST_MODEL;
    const response = await post(
      "Claude",
      CLAUDE_URL,
      {
        "x-api-key": key,
        "anthropic-version": "2026-10-21",
        ...(fast ? {} : { "anthropic-beta": "server-side-fallback-2026-07-01" }),
      },
      {
        model,
        stream: true,
        max_tokens: MAX_OUTPUT_TOKENS,
        system,
        messages: [
          ...history,
          image
            ? {
                role: "user",
                content: [
                  {
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: image.mimeType,
                      data: image.base64,
                    },
                  },
                  { type: "text", text: last.content },
                ],
              }
            : last,
        ],
        output_config: { effort: smart ? "medium" : "low" },
        // Thinking delays the first word. Opus cannot turn it off; Haiku has no `fallbacks`.
        ...(fast ? { thinking: { type: "disabled" } } : { fallbacks: "default" }),
      },
      signal,
    );
    for await (const line of readLines(response)) {
      if (!line.startsWith("data:")) continue;
      const event = JSON.parse(line.slice(5));
      if (event.type === "error") throw new Error(`Claude: ${event.error.message}`);
      if (event.delta?.type === "text_delta") emit(event.delta.text);
      if (event.delta?.stop_reason === "refusal")
        throw new Error("Claude declined to answer this. Rephrase it or pick another model.");
    }
  }

  private async askGemini(
    key: string,
    model: string,
    { system, messages, image, signal }: AskOptions,
    emit: (chunk: string) => void,
  ) {
    const contents = messages.map((m, i) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [
        { text: m.content },
        ...(image && i === messages.length - 1
          ? [{ inlineData: { mimeType: image.mimeType, data: image.base64 } }]
          : []),
      ],
    }));
    const response = await post(
      "Gemini",
      `${GEMINI_URL}/${model}:streamGenerateContent?alt=sse`,
      { "x-goog-api-key": key },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
      },
      signal,
    );
    for await (const line of readLines(response)) {
      if (!line.startsWith("data:")) continue;
      const parts = JSON.parse(line.slice(5)).candidates?.[0]?.content?.parts;
      for (const part of parts ?? []) {
        if (part.text && !part.thought) emit(part.text);
      }
    }
  }

  private async askOllama(
    model: string,
    { system, messages, image, imageOptional, signal }: AskOptions,
    emit: (chunk: string) => void,
  ) {
    let images = image ? [image.base64] : undefined;
    if (images) {
      const info = await (
        await post("Ollama", `${OLLAMA_URL}/api/show`, {}, { model }, signal)
      ).json();
      if (info.capabilities && !info.capabilities.includes("vision")) {
        if (!imageOptional) {
          throw new Error(
            `${model} cannot read images. Pick a vision model in Settings > AI Providers.`,
          );
        }
        images = undefined;
      }
    }
    const last = messages[messages.length - 1];
    const response = await post(
      "Ollama",
      `${OLLAMA_URL}/api/chat`,
      {},
      {
        model,
        stream: true,
        // The small default context silently drops the start of the prompt.
        options: { num_ctx: 8192 },
        messages: [
          { role: "system", content: system },
          ...messages.slice(0, -1),
          { ...last, images },
        ],
      },
      signal,
    );
    let thinking = false;
    for await (const line of readLines(response)) {
      const data = JSON.parse(line);
      if (data.error) throw new Error(`Ollama: ${data.error}`);
      if (data.message?.thinking) {
        emit((thinking ? "" : "<think>") + data.message.thinking);
        thinking = true;
      }
      if (data.message?.content) {
        emit((thinking ? "</think>" : "") + data.message.content);
        thinking = false;
      }
    }
  }
}
