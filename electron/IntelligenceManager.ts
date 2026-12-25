import { MicCapture } from "./audio/MicCapture";
import { hasWords } from "./audio/speech";
import { SystemAudioCapture } from "./audio/SystemAudioCapture";
import { chatFileManager } from "./db/ChatFileManager";
import { addLine, Speaker, TranscriptLine } from "./sessionText";
import { readSettings, STTProvider, updateSettings } from "./store";
import { createSTT, prepareSTT } from "./stt";
import { stopWhisper } from "./whisper";
import { broadcast } from "./WindowHelper";

interface Source {
  speaker: Speaker;
  capture: MicCapture | SystemAudioCapture;
  stt: ReturnType<typeof createSTT>;
  interim: string;
}

export interface SessionState {
  isListening: boolean;
  startedAt: number;
  chatId: string | null;
  transcript: TranscriptLine[];
}

class IntelligenceManager {
  private sources: Source[] = [];
  private startedAt = 0;
  private chatId: string | null = null;
  private transcript: TranscriptLine[] = [];
  /** Lines before this one were cleared by the user and no longer go to the AI. */
  private contextStart = 0;
  onSessionEnd: ((chatId: string) => void) | null = null;

  get isListening(): boolean {
    return this.sources.length > 0;
  }

  getState(): SessionState {
    return {
      isListening: this.isListening,
      startedAt: this.startedAt,
      chatId: this.chatId,
      transcript: this.transcript,
    };
  }

  getContext(): TranscriptLine[] {
    return this.transcript.slice(this.contextStart);
  }

  /** The chat that questions and transcript lines are saved to. */
  setChat(chatId: string | null): void {
    this.chatId = chatId;
    this.transcript = chatId
      ? (chatFileManager.getChatById(chatId)?.transcript ?? [])
      : [];
    this.contextStart = 0;
  }

  /** Links a chat created by a typed question, keeping what was already heard. */
  attachChat(chatId: string): void {
    this.chatId = chatId;
  }

  start(resume = false): void {
    if (this.isListening) return;
    try {
      prepareSTT();
    } catch (e: any) {
      this.reportError(e);
      throw e;
    }
    if (!resume) this.setChat(null);

    const provider = this.getSTTProvider();
    if (provider !== "web") this.addSource("them");
    if (provider !== "google") this.addSource("me");
    if (!this.isListening) {
      throw new Error("Could not capture any audio. Check Settings > Audio.");
    }
    this.startedAt = Date.now();
    broadcast("assist_update", { type: "meeting_started", ...this.getState() });
  }

  private addSource(speaker: Speaker): void {
    const source: Source = {
      speaker,
      capture: speaker === "me" ? new MicCapture() : new SystemAudioCapture(),
      stt: createSTT(),
      interim: "",
    };
    const { capture, stt } = source;
    capture.on("data", (audio: Buffer) => stt.write(audio));
    capture.on("error", (e: Error) => {
      this.reportError(e);
      this.removeSource(source);
    });
    stt.on("error", (e: Error) => this.reportError(e));
    stt.on("stopped", () => this.removeSource(source));
    stt.on("transcript", ({ text, isFinal }: { text: string; isFinal: boolean }) => {
      if (isFinal) {
        source.interim = "";
        this.handleLine(speaker, text);
      } else {
        source.interim = text;
        broadcast("assist_update", { type: "interim", speaker, text });
      }
    });

    try {
      capture.start();
    } catch (e: any) {
      // Keep going with the other source when only one fails.
      this.reportError(e);
      return;
    }
    stt.start(this.getLanguage());
    this.sources.push(source);
  }

  private removeSource(source: Source): void {
    if (!this.sources.includes(source)) return;
    if (this.sources.length === 1) {
      this.stop();
      return;
    }
    this.closeSource(source);
    this.sources = this.sources.filter((s) => s !== source);
  }

  private closeSource({ capture, stt }: Source): void {
    capture.stop();
    capture.removeAllListeners();
    stt.stop();
    stt.removeAllListeners();
  }

  stop(): void {
    if (!this.isListening) return;
    const sources = this.sources;
    for (const source of sources) {
      this.closeSource(source);
      // The last sentence may not have been confirmed yet.
      if (hasWords(source.interim)) this.handleLine(source.speaker, source.interim);
    }
    this.sources = [];
    stopWhisper();

    const chatId = this.chatId;
    if (chatId) {
      chatFileManager.addDuration(chatId, Date.now() - this.startedAt);
    }
    broadcast("assist_update", { type: "meeting_stopped", chatId });
    if (chatId) this.onSessionEnd?.(chatId);
  }

  /** Drops the current context. While listening, the session keeps being saved in full. */
  clearContext(): void {
    if (this.isListening) this.contextStart = this.transcript.length;
    else this.setChat(null);
  }

  getLanguage(): string {
    return readSettings().language ?? "en-US";
  }

  setLanguage(language: string): void {
    updateSettings({ language });
  }

  getSTTProvider(): STTProvider {
    return readSettings().sttProvider ?? "both";
  }

  setSTTProvider(sttProvider: STTProvider): void {
    updateSettings({ sttProvider });
  }

  private reportError(e: Error): void {
    console.error("[Session]", e.message);
    broadcast("assist_update", { type: "error", message: e.message });
  }

  private handleLine(speaker: Speaker, text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    const line = { speaker, text: trimmed, timestamp: Date.now() };
    this.transcript = addLine(this.transcript, line);

    // Saved line by line, so a crash loses nothing.
    if (!this.chatId || !chatFileManager.saveTranscript(this.chatId, this.transcript)) {
      this.chatId = chatFileManager.createSession(line);
      chatFileManager.saveTranscript(this.chatId, this.transcript);
      broadcast("assist_update", { type: "chat_created", chatId: this.chatId });
    }
    broadcast("assist_update", {
      type: "transcription",
      speaker,
      chatId: this.chatId,
      transcript: this.transcript,
    });
  }
}

export const intelligenceManager = new IntelligenceManager();
