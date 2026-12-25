import type { ChatFile } from "./components/types";
import type { TranscriptLine } from "../electron/sessionText";
import type { AskAction } from "../electron/prompts";

type ThemeMode = "system" | "light" | "dark";
type ResolvedTheme = "light" | "dark";
type Theme = { mode: ThemeMode; resolved: ResolvedTheme };
type Result<T = {}> = Promise<{ success: boolean; error?: string } & Partial<T>>;
type Listen<T> = (callback: (data: T) => void) => () => void;
type Turn = { role: "user" | "assistant"; content: string };

declare global {
  interface NyxMode {
    id: string;
    name: string;
    prompt: string;
    files: Array<{ name: string; text: string }>;
  }

  interface NyxScreenshot {
    path: string;
    preview: string;
  }

  interface NyxSTTStatus {
    engine: "deepgram" | "whisper" | "google";
    hasGoogleCredentials: boolean;
    hasDeepgramKey: boolean;
    whisper: { supported: boolean; installed: boolean; progress: number | null };
  }

  interface Window {
    electronAPI: {
      startMeeting: (resume?: boolean) => Result;
      stopMeeting: () => Result;
      getSessionState: () => Promise<{
        isListening: boolean;
        startedAt: number;
        chatId: string | null;
        transcript: TranscriptLine[];
      }>;
      clearContext: () => Result;
      onAssistUpdate: Listen<any>;

      toggleOverlay: () => Result;
      showOverlay: () => Result;
      hideOverlay: () => Result;
      overlayReady: () => Promise<void>;
      isOverlayVisible: () => Promise<boolean>;
      onOverlayVisibilityChanged: Listen<boolean>;
      updateContentDimensions: (size: { width: number; height: number }) => Result;
      showLauncher: () => Result;
      openInLauncher: (target: { settingsTab?: string; chatId?: string }) => Result;
      onOpenInLauncher: Listen<{ settingsTab?: string; chatId?: string }>;
      setTitleBarOverlay: (options: { color?: string; symbolColor?: string }) => Result;
      setUndetectable: (state: boolean) => Result;
      getUndetectable: () => Promise<boolean>;
      onUndetectableChanged: Listen<boolean>;

      ask: (request: {
        id: string;
        content: string;
        action?: AskAction;
        imagePath?: string;
        imageOptional?: boolean;
        smart?: boolean;
        history: Turn[];
      }) => Result<{ chatId: string; modelUsed: string }>;
      abortAI: () => Promise<void>;
      onStreamToken: Listen<{ id: string; chunk: string }>;
      askHistory: (
        question: string,
        history: Turn[],
        chatId?: string,
      ) => Result<{ content: string; modelUsed: string }>;
      generateSummary: (
        chatId: string,
        force?: boolean,
      ) => Result<{ summary: ChatFile["summary"] }>;
      generateChatTitle: (chatId: string) => Result<{ title: string }>;
      generateFollowUpEmail: (chatId: string) => Result<{ email: string }>;

      getModes: () => Promise<{ modes: NyxMode[]; activeId: string }>;
      saveMode: (mode: NyxMode) => Result;
      deleteMode: (id: string) => Result;
      setActiveMode: (id: string) => Result;
      onModesChanged: Listen<{ modes: NyxMode[]; activeId: string }>;

      getLanguage: () => Promise<string>;
      setLanguage: (lang: string) => Result;
      getOutputLanguage: () => Promise<string>;
      setOutputLanguage: (language: string) => Result;
      getSTTProvider: () => Promise<"both" | "web" | "google">;
      setSTTProvider: (provider: "both" | "web" | "google") => Result;
      getSTTStatus: () => Promise<NyxSTTStatus>;
      onSTTStatusChanged: Listen<NyxSTTStatus>;
      setSTTEngine: (engine: NyxSTTStatus["engine"]) => Result;
      setDeepgramApiKey: (key: string) => Result;
      installWhisper: () => Result;
      removeWhisper: () => Result;
      saveGoogleCredentials: (json: string) => Result;
      removeGoogleCredentials: () => Result;

      getAllChatFiles: () => Promise<ChatFile[]>;
      getChatFile: (id: string) => Promise<ChatFile | null>;
      deleteChatFile: (id: string) => Promise<{ success: boolean }>;
      loadChatInOverlay: (chatId: string) => Result;

      takeScreenshot: () => Result<NyxScreenshot>;
      saveImageToDisk: (base64Data: string) => Result<NyxScreenshot>;
      deleteScreenshot: (filePath: string) => Result;
      onScreenshotCaptured: Listen<NyxScreenshot>;

      getTheme: () => Promise<Theme>;
      setTheme: (mode: ThemeMode) => Promise<Theme>;
      onThemeChanged: Listen<Theme>;
      getAutoLaunch: () => Promise<{ enabled: boolean; openAsHidden: boolean }>;
      setAutoLaunch: (enabled: boolean, openAsHidden?: boolean) => Result;

      setGeminiApiKey: (key: string) => Result;
      setGroqApiKey: (key: string) => Result;
      setClaudeApiKey: (key: string) => Result;
      getStoredCredentials: () => Promise<{
        hasGeminiKey: boolean;
        hasGroqKey: boolean;
        hasClaudeKey: boolean;
        hasClaudePlan: boolean;
        hasEnvGroqKey: boolean;
        selectedModel: string | null;
      }>;
      onCredentialsChanged: Listen<void>;
      setModel: (model: string) => Result;
      getOllamaModels: () => Promise<string[]>;
      startOllama: () => Result;

      getKeybinds: () => Promise<Record<string, string>>;
      setKeybind: (action: string, accelerator: string) => Result;
      resetKeybinds: () => Result;
      suspendShortcuts: (suspended: boolean) => Result;
      onKeybindAction: Listen<{ action: string }>;

      checkForUpdates: () => Promise<void>;
      getAppVersion: () => Promise<string>;
      downloadUpdate: () => Result;
      onUpdateChecking: Listen<void>;
      onUpdateAvailable: Listen<any>;
      onUpdateNotAvailable: Listen<void>;
      onUpdateDownloadProgress: Listen<number>;
      onUpdateError: Listen<string>;

      quitApp: () => void;
    };
  }
}
