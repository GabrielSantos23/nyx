import * as fs from "node:fs";
import { BackendSTT } from "./audio/BackendSTT";
import { DeepgramSTT } from "./audio/DeepgramSTT";
import { SocketSTT } from "./audio/SocketSTT";
import { WhisperSTT } from "./audio/WhisperSTT";
import { googleCredentialsPath } from "./backend";
import { getSecret, readSettings, STTEngine } from "./store";
import {
  isWhisperInstalled,
  isWhisperSupported,
  warmUpWhisper,
  whisperProgress,
} from "./whisper";

export function getSTTStatus() {
  const hasGoogleCredentials = fs.existsSync(googleCredentialsPath);
  // Whoever already set up Google keeps it until they pick something else.
  const engine: STTEngine =
    readSettings().sttEngine ?? (hasGoogleCredentials ? "google" : "deepgram");
  return {
    engine,
    hasGoogleCredentials,
    hasDeepgramKey: !!getSecret("deepgramApiKey"),
    whisper: {
      supported: isWhisperSupported,
      installed: isWhisperInstalled(),
      progress: whisperProgress(),
    },
  };
}

/** Throws a message for the user when the chosen engine is not set up. Call before a session starts. */
export function prepareSTT(): void {
  const { engine, hasDeepgramKey, whisper } = getSTTStatus();
  if (engine === "deepgram" && !hasDeepgramKey) {
    throw new Error("Add your free Deepgram key in Settings > Audio to transcribe.");
  }
  if (engine === "whisper") {
    if (!whisper.installed) throw new Error("Download local Whisper in Settings > Audio first.");
    warmUpWhisper();
  }
}

export function createSTT(): SocketSTT | WhisperSTT {
  const { engine } = getSTTStatus();
  if (engine === "whisper") return new WhisperSTT();
  return engine === "google" ? new BackendSTT() : new DeepgramSTT();
}
