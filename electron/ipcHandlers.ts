import { ipcMain, app } from "electron";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { googleCredentialsPath, stopBackend } from "./backend";
import { chatFileManager, ChatFile, ChatMessage } from "./db/ChatFileManager";
import { intelligenceManager } from "./IntelligenceManager";
import { findClaudeCode } from "./claudePlan";
import { llmHelper, prepareSelectedModel } from "./llm";
import { LLMMessage, OLLAMA_URL } from "./LLMHelper";
import { checkDeepgramKey } from "./audio/DeepgramSTT";
import { deleteMode, getActiveMode, getModes, Mode, saveMode, setActiveMode } from "./modes";
import { parseThinking } from "./parseThinking";
import {
  ACTION_PROMPTS,
  AskAction,
  buildAssistantPrompt,
  buildFollowUpEmailPrompt,
  buildHistoryPrompt,
  buildNotesPrompt,
  buildTitlePrompt,
} from "./prompts";
import { screenshotHelper } from "./ScreenshotHelper";
import {
  buildHistoryContext,
  chatToText,
  formatTranscript,
  parseJsonObject,
} from "./sessionText";
import {
  getKeybinds,
  refreshShortcuts,
  resetKeybinds,
  setKeybind,
  suspendShortcuts,
} from "./shortcuts";
import { getSecret, readSettings, setSecret, SecretKey, updateSettings } from "./store";
import { getSTTStatus } from "./stt";
import { ThemeManager } from "./ThemeManager";
import { updateManager } from "./UpdateManager";
import { installWhisper, removeWhisper } from "./whisper";
import { broadcast, windowHelper } from "./WindowHelper";

// Live answers only need the recent conversation; a recap needs all of it.
const LIVE_TRANSCRIPT_CHARS = 16_000;
const FULL_TRANSCRIPT_CHARS = 100_000;
// Older versions saved this error as if it were the notes.
const OLD_NOTES_ERROR = "No Groq API key available";

export interface AskRequest {
  id: string;
  /** What shows in the chat. */
  content: string;
  action?: AskAction;
  imagePath?: string;
  imageOptional?: boolean;
  smart?: boolean;
  history: LLMMessage[];
}

/** Handles a call whose failure the UI has to show. */
function handleSafely(channel: string, fn: (...args: any[]) => any) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { success: true, ...(await fn(...args)) };
    } catch (e: any) {
      console.error(`${channel} failed:`, e.message);
      return { success: false, error: e.message };
    }
  });
}

const askOnce = async (system: string, content: string) => {
  const result = await llmHelper.ask({
    system,
    messages: [{ role: "user", content }],
  });
  return { ...result, content: parseThinking(result.content).content };
};

const outputLanguage = () => readSettings().outputLanguage;

function hasNotes(chat: ChatFile): boolean {
  return (
    !!chat.summary?.overview && !chat.summary.overview.startsWith(OLD_NOTES_ERROR)
  );
}

function requireChat(chatId: string): ChatFile {
  const chat = chatFileManager.getChatById(chatId);
  if (!chat) throw new Error("Session not found");
  return chat;
}

const notesInProgress = new Map<string, ReturnType<typeof writeNotes>>();

/** Opening a session that just ended joins the notes already being written. */
function generateNotes(chatId: string, force = false) {
  let job = notesInProgress.get(chatId);
  if (!job) {
    job = writeNotes(chatId, force).finally(() => notesInProgress.delete(chatId));
    notesInProgress.set(chatId, job);
  }
  return job;
}

async function writeNotes(chatId: string, force: boolean) {
  const chat = requireChat(chatId);
  if (hasNotes(chat) && !force) return { summary: chat.summary };

  delete chat.summary;
  const { content } = await askOnce(
    "You write precise meeting notes.",
    buildNotesPrompt(chatToText(chat, FULL_TRANSCRIPT_CHARS), outputLanguage()),
  );
  const parsed = parseJsonObject(content);
  if (!parsed?.overview) {
    throw new Error("The model did not return valid notes. Try again.");
  }
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  const summary = {
    overview: String(parsed.overview),
    keyPoints: strings(parsed.keyPoints),
    actionItems: strings(parsed.actionItems),
    generatedAt: Date.now(),
  };
  chatFileManager.updateSummary(chatId, summary);
  return { summary };
}

async function generateTitle(chatId: string) {
  const chat = requireChat(chatId);
  if (chat.titleGenerated) return { title: chat.title };
  const { content } = await askOnce(
    "You name sessions.",
    buildTitlePrompt(chatToText(chat, 6_000)),
  );
  const title = content.split("\n")[0].replace(/^["'#*\s]+|["'*.\s]+$/g, "").slice(0, 80);
  if (!title) throw new Error("The model did not return a title");
  chatFileManager.updateTitle(chatId, title);
  return { title };
}

let currentAsk: AbortController | null = null;

async function ask(sender: Electron.WebContents, request: AskRequest) {
  currentAsk?.abort();
  const controller = new AbortController();
  currentAsk = controller;

  const userMessage: ChatMessage = {
    role: "user",
    content: request.content,
    timestamp: Date.now(),
    images: request.imagePath ? [request.imagePath] : undefined,
  };
  let chatId = intelligenceManager.getState().chatId;
  if (!chatId || !chatFileManager.appendMessage(chatId, userMessage)) {
    chatId = chatFileManager.createChat(userMessage);
    intelligenceManager.attachChat(chatId);
    broadcast("assist_update", { type: "chat_created", chatId });
  }

  const instruction = request.action && ACTION_PROMPTS[request.action];
  const prompt =
    request.action === "answer" || request.action === "reply"
      ? `${instruction}\n\n"${request.content}"`
      : (instruction ?? request.content);

  let raw = "";
  const save = (modelUsed: string) => {
    const { content, thinking } = parseThinking(raw);
    if (!content) return;
    chatFileManager.appendMessage(chatId!, {
      role: "assistant",
      content,
      thinking,
      modelUsed,
      timestamp: Date.now(),
    });
  };
  try {
    const { modelUsed } = await llmHelper.ask({
      system: buildAssistantPrompt({
        mode: getActiveMode(),
        transcript: formatTranscript(
          intelligenceManager.getContext(),
          request.action === "recap" ? FULL_TRANSCRIPT_CHARS : LIVE_TRANSCRIPT_CHARS,
        ),
        outputLanguage: outputLanguage(),
      }),
      messages: [
        // A reply follows what was really said (the transcript), not what Nyx suggested before.
        ...(request.action === "reply" ? [] : request.history),
        { role: "user", content: prompt },
      ],
      image: request.imagePath
        ? screenshotHelper.read(request.imagePath)
        : undefined,
      imageOptional: request.imageOptional,
      smart: request.smart,
      signal: controller.signal,
      onChunk: (chunk) => {
        raw += chunk;
        if (!sender.isDestroyed()) {
          sender.send("ai-stream:token", { id: request.id, chunk });
        }
      },
    });
    save(modelUsed);
    return { chatId, modelUsed };
  } catch (e) {
    // Keep what was already on screen when the connection drops midway.
    save("");
    throw e;
  } finally {
    if (currentAsk === controller) currentAsk = null;
  }
}

function notifyKeyChange() {
  broadcast("credentials-changed");
}

export function registerHandlers() {
  const themeManager = ThemeManager.getInstance();

  ipcMain.on("quit-app", () => app.quit());

  // ─── Session ───────────────────────────────────────────────────────────────

  handleSafely("start-meeting", (resume?: boolean) => {
    windowHelper.showOverlay();
    intelligenceManager.start(resume);
  });
  handleSafely("stop-meeting", () => intelligenceManager.stop());
  ipcMain.handle("get-session-state", () => intelligenceManager.getState());
  handleSafely("clear-context", () => {
    currentAsk?.abort();
    intelligenceManager.clearContext();
  });
  intelligenceManager.onSessionEnd = async (chatId) => {
    try {
      await generateTitle(chatId);
      await generateNotes(chatId);
    } catch (e: any) {
      // Opening the session tries again and shows the error there.
      console.error("Automatic notes failed:", e.message);
    }
    broadcast("assist_update", { type: "chat_updated", chatId });
  };

  ipcMain.handle("get-language", () => intelligenceManager.getLanguage());
  handleSafely("set-language", (lang: string) => intelligenceManager.setLanguage(lang));
  ipcMain.handle("get-output-language", () => outputLanguage() ?? "");
  handleSafely("set-output-language", (language: string) =>
    updateSettings({ outputLanguage: language || undefined }),
  );
  ipcMain.handle("get-stt-provider", () => intelligenceManager.getSTTProvider());
  handleSafely("set-stt-provider", (provider) =>
    intelligenceManager.setSTTProvider(provider),
  );

  const statusChanged = () => broadcast("stt-status-changed", getSTTStatus());
  const statusHandler = (channel: string, fn: (arg: any) => any) =>
    handleSafely(channel, async (arg) => {
      try {
        await fn(arg);
      } finally {
        statusChanged();
      }
    });
  ipcMain.handle("get-stt-status", () => getSTTStatus());
  statusHandler("set-stt-engine", (sttEngine) => updateSettings({ sttEngine }));
  statusHandler("set-deepgram-api-key", async (value: string) => {
    const key = value.trim();
    if (key) await checkDeepgramKey(key);
    setSecret("deepgramApiKey", key);
  });
  statusHandler("install-whisper", () => installWhisper(statusChanged));
  statusHandler("remove-whisper", () => {
    if (intelligenceManager.isListening) throw new Error("End the session first.");
    return removeWhisper();
  });

  statusHandler("save-google-credentials", (json: string) => {
    const key = JSON.parse(json);
    if (!key.client_email || !key.private_key) {
      throw new Error("This is not a service account key file");
    }
    fs.writeFileSync(googleCredentialsPath, json, "utf-8");
    stopBackend();
  });
  statusHandler("remove-google-credentials", () => {
    fs.rmSync(googleCredentialsPath, { force: true });
    stopBackend();
  });

  // ─── AI ────────────────────────────────────────────────────────────────────

  ipcMain.handle("ask-ai", async (event, request: AskRequest) => {
    try {
      return { success: true, ...(await ask(event.sender, request)) };
    } catch (e: any) {
      console.error("ask-ai failed:", e.message);
      return { success: false, error: e.message };
    }
  });
  ipcMain.handle("abort-ai", () => currentAsk?.abort());

  handleSafely(
    "ask-history",
    async (question: string, history: LLMMessage[], chatId?: string) => {
      const context = chatId
        ? chatToText(requireChat(chatId), LIVE_TRANSCRIPT_CHARS * 2)
        : buildHistoryContext(chatFileManager.getAllChats(), question);
      const result = await llmHelper.ask({
        system: buildHistoryPrompt(context, outputLanguage()),
        messages: [...history, { role: "user", content: question }],
      });
      return {
        content: parseThinking(result.content).content,
        modelUsed: result.modelUsed,
      };
    },
  );

  handleSafely("generate-summary", generateNotes);
  handleSafely("generate-chat-title", generateTitle);
  handleSafely("generate-follow-up-email", async (chatId: string) => {
    const { content } = await askOnce(
      "You write short, natural business emails.",
      buildFollowUpEmailPrompt(
        chatToText(requireChat(chatId), FULL_TRANSCRIPT_CHARS),
        outputLanguage(),
      ),
    );
    const { summary } = requireChat(chatId);
    if (summary) {
      chatFileManager.updateSummary(chatId, { ...summary, followUpEmail: content });
    }
    return { email: content };
  });

  // ─── Modes ─────────────────────────────────────────────────────────────────

  ipcMain.handle("get-modes", () => getModes());
  const modeHandler = (channel: string, fn: (arg: any) => void) =>
    handleSafely(channel, (arg) => {
      fn(arg);
      broadcast("modes-changed", getModes());
    });
  modeHandler("save-mode", (mode: Mode) =>
    saveMode({ ...mode, id: mode.id || randomUUID() }),
  );
  modeHandler("delete-mode", deleteMode);
  modeHandler("set-active-mode", setActiveMode);

  // ─── Windows ───────────────────────────────────────────────────────────────

  handleSafely("toggle-overlay", () => windowHelper.toggleOverlay());
  handleSafely("show-overlay", () => windowHelper.showOverlay());
  handleSafely("hide-overlay", () => windowHelper.hideOverlay());
  ipcMain.handle("overlay-ready", () => windowHelper.markOverlayReady());
  ipcMain.handle("is-overlay-visible", () => windowHelper.isOverlayVisible());
  handleSafely("show-launcher", () => {
    windowHelper.showLauncher();
  });
  handleSafely("open-in-launcher", (target: { settingsTab?: string; chatId?: string }) =>
    windowHelper.sendToLauncher("open-in-launcher", target),
  );
  handleSafely("update-content-dimensions", ({ width, height }) =>
    windowHelper.setOverlayDimensions(width, height),
  );
  handleSafely("set-titlebar-overlay", (options) =>
    windowHelper.setTitleBarOverlay(options),
  );
  handleSafely("set-undetectable", (state: boolean) =>
    windowHelper.setUndetectable(state),
  );
  ipcMain.handle("get-undetectable", () => windowHelper.getUndetectable());

  const theme = () => ({
    mode: themeManager.getMode(),
    resolved: themeManager.getResolvedTheme(),
  });
  ipcMain.handle("theme:get", theme);
  ipcMain.handle("theme:set", (_event, mode: "system" | "light" | "dark") => {
    themeManager.setMode(mode);
    return theme();
  });

  // ─── Saved chats ───────────────────────────────────────────────────────────

  ipcMain.handle("get-all-chat-files", () => chatFileManager.getAllChats());
  ipcMain.handle("get-chat-file", (_event, id: string) =>
    chatFileManager.getChatById(id),
  );
  ipcMain.handle("delete-chat-file", (_event, id: string) => {
    const success = chatFileManager.deleteChat(id);
    if (success) {
      if (intelligenceManager.getState().chatId === id) {
        intelligenceManager.setChat(null);
      }
      broadcast("assist_update", { type: "chat_deleted", chatId: id });
    }
    return { success };
  });
  handleSafely("load-chat-in-overlay", (chatId: string) => {
    const chat = requireChat(chatId);
    intelligenceManager.stop();
    intelligenceManager.setChat(chatId);
    windowHelper.showOverlay();
    windowHelper.sendToOverlay("assist_update", { type: "load_chat", chat });
  });

  // ─── Screenshots ───────────────────────────────────────────────────────────

  handleSafely("take-screenshot", () => screenshotHelper.takeScreenshot());
  handleSafely("save-image-to-disk", (data: string) =>
    screenshotHelper.saveBase64Image(data),
  );
  handleSafely("delete-screenshot", (filePath: string) =>
    screenshotHelper.deleteScreenshot(filePath),
  );

  // ─── Settings ──────────────────────────────────────────────────────────────

  ipcMain.handle("get-auto-launch", () => {
    const { openAtLogin, openAsHidden } = app.getLoginItemSettings();
    return { enabled: openAtLogin, openAsHidden };
  });
  handleSafely("set-auto-launch", (enabled: boolean, openAsHidden = false) => {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      openAsHidden,
      path: process.execPath,
    });
  });

  const keyHandler = (channel: string, key: SecretKey) =>
    handleSafely(channel, (value: string) => {
      setSecret(key, value.trim());
      notifyKeyChange();
    });
  keyHandler("set-gemini-api-key", "geminiApiKey");
  keyHandler("set-groq-api-key", "groqApiKey");
  keyHandler("set-claude-api-key", "claudeApiKey");
  ipcMain.handle("get-stored-credentials", () => ({
    hasGeminiKey: !!getSecret("geminiApiKey"),
    hasGroqKey: !!getSecret("groqApiKey"),
    hasClaudeKey: !!getSecret("claudeApiKey"),
    hasClaudeCode: !!findClaudeCode(),
    hasEnvGroqKey: !!process.env.GROQ_API_KEY,
    selectedModel: readSettings().selectedModel ?? null,
  }));
  handleSafely("set-model", (selectedModel: string) => {
    updateSettings({ selectedModel });
    prepareSelectedModel();
    notifyKeyChange();
  });

  ipcMain.handle("get-available-ollama-models", async () => {
    try {
      const response = await fetch(`${OLLAMA_URL}/api/tags`);
      if (!response.ok) return [];
      const data = await response.json();
      return data.models?.map((m: any) => m.name) || [];
    } catch {
      return [];
    }
  });
  handleSafely("force-restart-ollama", async () => {
    const { spawn } = await import("child_process");
    await new Promise<void>((resolve, reject) => {
      const child = spawn("ollama", ["serve"], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.on("error", reject);
      child.on("spawn", () => {
        child.unref();
        resolve();
      });
    });
  });

  ipcMain.handle("get-keybinds", () => getKeybinds());
  handleSafely("set-keybind", (action: string, accelerator: string) => {
    const error = setKeybind(action, accelerator);
    if (error) throw new Error(error);
  });
  handleSafely("reset-keybinds", resetKeybinds);
  handleSafely("suspend-shortcuts", suspendShortcuts);

  ipcMain.handle("check-for-updates", () => updateManager.checkForUpdates());
  ipcMain.handle("get-app-version", () => updateManager.getAppVersion());
  handleSafely("download-update", () => updateManager.downloadAndInstallUpdate());

  windowHelper.onOverlayVisibility = refreshShortcuts;
  refreshShortcuts();
}
