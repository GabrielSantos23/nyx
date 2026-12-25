import { useRef, useState } from "react";
import { AudioLines, Download, Trash2, Upload } from "lucide-react";
import { CustomSelect } from "./CustomSelect";

type Engine = NyxSTTStatus["engine"];

const ENGINES: Record<Engine, { label: string; hint: string }> = {
  deepgram: {
    label: "Deepgram (live, free credit)",
    hint: "Shows words as people speak. New accounts get free credit, no card needed. Audio is sent to Deepgram.",
  },
  whisper: {
    label: "Whisper on this computer (free)",
    hint: "No limits, and audio never leaves this computer. Text arrives after each sentence and uses more processor.",
  },
  google: {
    label: "Google Cloud",
    hint: "Shows words as people speak. Needs a Google Cloud service account. Audio is sent to Google.",
  },
};

const options = Object.entries(ENGINES).map(
  ([deviceId, { label }]) => ({ deviceId, label }) as MediaDeviceInfo,
);

const button =
  "text-xs bg-bg-input hover:bg-bg-secondary text-text-primary px-3 py-2 rounded-lg transition-colors flex items-center gap-2 border border-border-subtle disabled:opacity-50";

const Ready = ({ text, onRemove }: { text: string; onRemove: () => void }) => (
  <div className="flex items-center justify-between">
    <div className="flex items-center gap-2">
      <div className="w-2 h-2 bg-green-500 rounded-full" />
      <span className="text-xs text-text-secondary">{text}</span>
    </div>
    <button
      onClick={onRemove}
      className="text-xs bg-red-500/10 hover:bg-red-500/20 text-red-400 px-3 py-2 rounded-lg transition-colors flex items-center gap-2"
    >
      <Trash2 size={12} />
      Remove
    </button>
  </div>
);

export default function TranscriptionSettings({ status }: { status: NyxSTTStatus }) {
  const [key, setKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { engine, whisper } = status;
  const api = window.electronAPI;

  const run = async (action: Promise<{ success: boolean; error?: string }>) => {
    setError(null);
    const result = await action;
    if (!result.success) setError(result.error ?? "Something went wrong. Try again.");
    return result.success;
  };

  const saveKey = async () => {
    if (!key.trim() || isSaving) return;
    setIsSaving(true);
    if (await run(api.setDeepgramApiKey(key))) setKey("");
    setIsSaving(false);
  };

  const uploadFile = async (file?: File) => {
    if (file) await run(api.saveGoogleCredentials(await file.text()));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div>
      <CustomSelect
        label="Transcription"
        icon={<AudioLines size={16} />}
        value={engine}
        options={options}
        onChange={(value) => void run(api.setSTTEngine(value as Engine))}
      />

      <div className="mt-3 p-4 space-y-3 bg-bg-card rounded-xl border border-border-subtle">
        <p className="text-xs text-text-secondary leading-relaxed">{ENGINES[engine].hint}</p>

        {engine === "deepgram" &&
          (status.hasDeepgramKey ? (
            <Ready text="Key saved" onRemove={() => void run(api.setDeepgramApiKey(""))} />
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  type="password"
                  aria-label="Deepgram API key"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void saveKey()}
                  placeholder="Deepgram API key"
                  className="flex-1 min-w-0 bg-bg-input border border-border-subtle rounded-lg px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-accent-primary transition-colors"
                />
                <button onClick={saveKey} disabled={!key.trim() || isSaving} className={button}>
                  {isSaving ? "Checking…" : "Save key"}
                </button>
              </div>
              <a
                href="https://console.deepgram.com/signup"
                target="_blank"
                rel="noreferrer"
                className="inline-block text-xs text-accent-primary hover:underline"
              >
                Get a free key
              </a>
            </>
          ))}

        {engine === "whisper" &&
          (whisper.progress !== null ? (
            <div>
              <p className="text-xs text-text-primary mb-2" role="status">
                Downloading… {whisper.progress}%
              </p>
              <div className="h-1.5 bg-bg-input rounded-full overflow-hidden">
                <div
                  className="h-full bg-green-500 transition-all"
                  style={{ width: `${whisper.progress}%` }}
                />
              </div>
            </div>
          ) : whisper.installed ? (
            <Ready text="Ready to use" onRemove={() => void run(api.removeWhisper())} />
          ) : whisper.supported ? (
            <button onClick={() => void run(api.installWhisper())} className={button}>
              <Download size={12} />
              Download Whisper (200 MB)
            </button>
          ) : (
            <p className="text-xs text-text-primary">Only available on Windows for now.</p>
          ))}

        {engine === "google" &&
          (status.hasGoogleCredentials ? (
            <Ready text="Key saved" onRemove={() => void run(api.removeGoogleCredentials())} />
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                aria-label="Google Cloud key file"
                onChange={(e) => void uploadFile(e.target.files?.[0])}
                className="hidden"
              />
              <button onClick={() => fileInputRef.current?.click()} className={button}>
                <Upload size={12} />
                Upload key file (.json)
              </button>
            </>
          ))}

        {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
