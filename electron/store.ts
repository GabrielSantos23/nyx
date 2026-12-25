import { app, safeStorage } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Mode } from "./modes";

export type STTProvider = "both" | "web" | "google";
export type STTEngine = "deepgram" | "whisper" | "google";
export type SecretKey = "groqApiKey" | "geminiApiKey" | "claudeApiKey" | "deepgramApiKey";

export interface Settings {
  groqApiKey?: string;
  geminiApiKey?: string;
  claudeApiKey?: string;
  deepgramApiKey?: string;
  selectedModel?: string;
  /** "web" = microphone only, "google" = system audio only (names kept from older versions). */
  sttProvider?: STTProvider;
  /** The service that turns speech into text. */
  sttEngine?: STTEngine;
  language?: string;
  outputLanguage?: string;
  undetectable?: boolean;
  modes?: Mode[];
  activeModeId?: string;
  keybinds?: Record<string, string>;
}

const settingsPath = path.join(app.getPath("userData"), "credentials.json");
const ENCRYPTED_PREFIX = "enc:";

export function readSettings(): Settings {
  try {
    if (fs.existsSync(settingsPath)) {
      return JSON.parse(fs.readFileSync(settingsPath, "utf-8"));
    }
  } catch (e) {
    console.error("Failed to read settings:", e);
  }
  return {};
}

export function writeJsonFile(filePath: string, data: unknown): void {
  // Write then rename, so a crash midway never leaves a truncated file.
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

export function updateSettings(patch: Partial<Settings>): void {
  writeJsonFile(settingsPath, { ...readSettings(), ...patch });
}

export function setSecret(key: SecretKey, value: string): void {
  updateSettings({
    [key]:
      value && safeStorage.isEncryptionAvailable()
        ? ENCRYPTED_PREFIX + safeStorage.encryptString(value).toString("base64")
        : value,
  });
}

export function getSecret(key: SecretKey): string {
  const stored = readSettings()[key] ?? "";
  if (!stored.startsWith(ENCRYPTED_PREFIX)) return stored;
  try {
    return safeStorage.decryptString(
      Buffer.from(stored.slice(ENCRYPTED_PREFIX.length), "base64"),
    );
  } catch (e) {
    console.error(`Failed to decrypt ${key}:`, e);
    return "";
  }
}

/** Older versions saved the API keys as plain text. Call once the app is ready. */
export function encryptStoredSecrets(): void {
  for (const key of ["groqApiKey", "geminiApiKey"] as const) {
    const stored = readSettings()[key];
    if (stored && !stored.startsWith(ENCRYPTED_PREFIX)) setSecret(key, stored);
  }
}
