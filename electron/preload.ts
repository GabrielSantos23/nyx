import { ipcRenderer, contextBridge } from "electron";

const call =
  (channel: string) =>
  (...args: any[]) =>
    ipcRenderer.invoke(channel, ...args);

const on = (channel: string) => (callback: (data: any) => void) => {
  const handler = (_event: any, data: any) => callback(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

contextBridge.exposeInMainWorld("electronAPI", {
  startMeeting: call("start-meeting"),
  stopMeeting: call("stop-meeting"),
  getSessionState: call("get-session-state"),
  clearContext: call("clear-context"),
  onAssistUpdate: on("assist_update"),

  toggleOverlay: call("toggle-overlay"),
  showOverlay: call("show-overlay"),
  hideOverlay: call("hide-overlay"),
  overlayReady: call("overlay-ready"),
  isOverlayVisible: call("is-overlay-visible"),
  onOverlayVisibilityChanged: on("overlay-visibility-changed"),
  updateContentDimensions: call("update-content-dimensions"),
  showLauncher: call("show-launcher"),
  openInLauncher: call("open-in-launcher"),
  onOpenInLauncher: on("open-in-launcher"),
  setTitleBarOverlay: call("set-titlebar-overlay"),
  setUndetectable: call("set-undetectable"),
  getUndetectable: call("get-undetectable"),
  onUndetectableChanged: on("undetectable-changed"),

  ask: call("ask-ai"),
  abortAI: call("abort-ai"),
  onStreamToken: on("ai-stream:token"),
  askHistory: call("ask-history"),
  generateSummary: call("generate-summary"),
  generateChatTitle: call("generate-chat-title"),
  generateFollowUpEmail: call("generate-follow-up-email"),

  getModes: call("get-modes"),
  saveMode: call("save-mode"),
  deleteMode: call("delete-mode"),
  setActiveMode: call("set-active-mode"),
  onModesChanged: on("modes-changed"),

  getLanguage: call("get-language"),
  setLanguage: call("set-language"),
  getOutputLanguage: call("get-output-language"),
  setOutputLanguage: call("set-output-language"),
  getSTTProvider: call("get-stt-provider"),
  setSTTProvider: call("set-stt-provider"),
  getSTTStatus: call("get-stt-status"),
  onSTTStatusChanged: on("stt-status-changed"),
  setSTTEngine: call("set-stt-engine"),
  setDeepgramApiKey: call("set-deepgram-api-key"),
  installWhisper: call("install-whisper"),
  removeWhisper: call("remove-whisper"),
  saveGoogleCredentials: call("save-google-credentials"),
  removeGoogleCredentials: call("remove-google-credentials"),

  getAllChatFiles: call("get-all-chat-files"),
  getChatFile: call("get-chat-file"),
  deleteChatFile: call("delete-chat-file"),
  loadChatInOverlay: call("load-chat-in-overlay"),

  takeScreenshot: call("take-screenshot"),
  saveImageToDisk: call("save-image-to-disk"),
  deleteScreenshot: call("delete-screenshot"),
  onScreenshotCaptured: on("screenshot-captured"),

  getTheme: call("theme:get"),
  setTheme: call("theme:set"),
  onThemeChanged: on("theme:changed"),
  getAutoLaunch: call("get-auto-launch"),
  setAutoLaunch: call("set-auto-launch"),

  setGeminiApiKey: call("set-gemini-api-key"),
  setGroqApiKey: call("set-groq-api-key"),
  setClaudeApiKey: call("set-claude-api-key"),
  getStoredCredentials: call("get-stored-credentials"),
  onCredentialsChanged: on("credentials-changed"),
  setModel: call("set-model"),
  getOllamaModels: call("get-available-ollama-models"),
  startOllama: call("force-restart-ollama"),

  getKeybinds: call("get-keybinds"),
  setKeybind: call("set-keybind"),
  resetKeybinds: call("reset-keybinds"),
  suspendShortcuts: call("suspend-shortcuts"),
  onKeybindAction: on("keybind-action"),

  checkForUpdates: call("check-for-updates"),
  getAppVersion: call("get-app-version"),
  downloadUpdate: call("download-update"),
  onUpdateChecking: on("update-checking"),
  onUpdateAvailable: on("update-available"),
  onUpdateNotAvailable: on("update-not-available"),
  onUpdateDownloadProgress: on("update-download-progress"),
  onUpdateError: on("update-error"),

  quitApp: () => ipcRenderer.send("quit-app"),
});
