import React, { useState, useEffect } from "react";
import { Check, AlertCircle, CheckCircle, RefreshCw, Plus } from "lucide-react";
import { useToast } from "@/contexts/ToastContext";

interface ModelOption {
  id: string;
  name: string;
}

interface ModelSelectProps {
  value: string;
  options: ModelOption[];
  onChange: (value: string) => void;
  placeholder?: string;
}

const ModelSelect: React.FC<ModelSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = "Select model",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedOption = options.find((o) => o.id === value);

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-40 bg-bg-input border border-border-subtle rounded-lg px-3 py-1.5 text-xs text-text-primary focus:outline-none focus:border-accent-primary flex items-center justify-between hover:bg-bg-elevated transition-colors"
        type="button"
      >
        <span className="truncate pr-2">
          {selectedOption ? selectedOption.name : placeholder}
        </span>
        <span
          className={`text-text-secondary transition-transform ${isOpen ? "rotate-180" : ""}`}
        >
          ▼
        </span>
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-1 w-full bg-bg-elevated border border-border-subtle rounded-lg shadow-xl z-50 max-h-60 overflow-y-auto animated fadeIn">
          <div className="p-1 space-y-0.5">
            {options.map((option) => (
              <button
                key={option.id}
                onClick={() => {
                  onChange(option.id);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-2 text-xs rounded-md flex items-center justify-between group transition-colors ${value === option.id ? "bg-bg-input hover:bg-bg-elevated text-text-primary" : "text-text-secondary hover:bg-bg-input hover:text-text-primary"}`}
                type="button"
              >
                <span className="truncate">{option.name}</span>
                {value === option.id && (
                  <Check
                    size={14}
                    className="text-accent-primary shrink-0 ml-2"
                  />
                )}
              </button>
            ))}
            {options.length === 0 && (
              <div className="px-3 py-2 text-xs text-gray-500 italic">
                No models available
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const AIProvidersSettings: React.FC = () => {
  const { show: showToast } = useToast();

  const [apiKey, setApiKey] = useState("");
  const [groqApiKey, setGroqApiKey] = useState("");
  const [claudeApiKey, setClaudeApiKey] = useState("");

  const [savedStatus, setSavedStatus] = useState<Record<string, boolean>>({});
  const [savingStatus, setSavingStatus] = useState<Record<string, boolean>>({});
  const [hasStoredKey, setHasStoredKey] = useState<Record<string, boolean>>({});
  const [hasEnvGroqKey, setHasEnvGroqKey] = useState(false);

  const [hasClaudePlan, setHasClaudePlan] = useState(false);

  const [defaultModel, setDefaultModel] = useState<string>("gemini");

  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaStatus, setOllamaStatus] = useState<
    "idle" | "checking" | "detected" | "not-found" | "fixing"
  >("idle");
  const [ollamaRestarted, setOllamaRestarted] = useState(false);
  const [isRefreshingOllama, setIsRefreshingOllama] = useState(false);

  useEffect(() => {
    const loadCredentials = async () => {
      try {
        const creds = await window.electronAPI?.getStoredCredentials?.();
        if (creds) {
          setHasStoredKey({
            gemini: creds.hasGeminiKey,
            groq: creds.hasGroqKey,
            claude: creds.hasClaudeKey,
          });
          if (creds.selectedModel) {
            setDefaultModel(creds.selectedModel);
          }
        }

        setHasEnvGroqKey(!!creds?.hasEnvGroqKey);
        setHasClaudePlan(!!creds?.hasClaudePlan);
      } catch (e) {
        console.error("Failed to load settings:", e);
      }
    };
    loadCredentials();
    window.electronAPI.getOllamaModels().then((models) => {
      if (models.length > 0) {
        setOllamaModels(models);
        setOllamaStatus("detected");
      }
    });
  }, []);

  const checkOllama = async (isInitial = true) => {
    if (isInitial) setOllamaStatus("checking");
    try {
      const models = await window.electronAPI.getOllamaModels();
      if (models && models.length > 0) {
        setOllamaModels(models);
        setOllamaStatus("detected");
      } else {
        if (isInitial && !ollamaRestarted) {
          handleFixOllama();
        } else {
          setOllamaStatus("not-found");
        }
      }
    } catch (e) {
      console.warn("Ollama check failed:", e);
      if (isInitial && !ollamaRestarted) {
        handleFixOllama();
      } else {
        setOllamaStatus("not-found");
      }
    }
  };

  const handleFixOllama = async () => {
    setOllamaStatus("fixing");
    try {
      const result = await window.electronAPI.startOllama();
      if (result && result.success) {
        setOllamaRestarted(true);
        setTimeout(() => checkOllama(false), 2000);
      } else {
        setOllamaStatus("not-found");
      }
    } catch (e) {
      console.error("Fix failed", e);
      setOllamaStatus("not-found");
    }
  };

  const handleSaveKey = async (
    provider: string,
    key: string,
    setter: (val: string) => void,
  ) => {
    if (!key.trim()) return;
    setSavingStatus((prev) => ({ ...prev, [provider]: true }));
    try {
      let result;
      if (provider === "gemini")
        result = await window.electronAPI.setGeminiApiKey(key);
      if (provider === "groq")
        result = await window.electronAPI.setGroqApiKey(key);
      if (provider === "claude")
        result = await window.electronAPI.setClaudeApiKey(key);

      if (result && result.success) {
        setSavedStatus((prev) => ({ ...prev, [provider]: true }));
        setHasStoredKey((prev) => ({ ...prev, [provider]: true }));
        setter("");
        showToast({
          title: "API Key Saved",
          description: `Your ${provider.charAt(0).toUpperCase() + provider.slice(1)} API key has been saved successfully.`,
          variant: "success",
        });
        setTimeout(
          () => setSavedStatus((prev) => ({ ...prev, [provider]: false })),
          2000,
        );
      } else {
        throw new Error(result?.error);
      }
    } catch (e) {
      console.error(`Failed to save ${provider} key:`, e);
      showToast({
        title: "Error",
        description: `Failed to save ${provider} API key.`,
        variant: "error",
      });
    } finally {
      setSavingStatus((prev) => ({ ...prev, [provider]: false }));
    }
  };

  return (
    <div className="space-y-8 animated fadeIn pb-10">
      <div>
        <h3 className="text-lg font-bold text-text-primary mb-1">
          Default Model for Chat
        </h3>
        <p className="text-xs text-text-secondary mb-2">
          Cloud models fall back to each other when a key is missing. A local model never sends anything to the cloud.
        </p>

        <div className="bg-bg-item-surface rounded-xl p-5 border border-border-subtle flex items-center justify-between">
          <div>
            <label className="block text-xs font-medium text-text-primary uppercase tracking-wide mb-0">
              Active Model
            </label>
            <p className="text-[10px] text-text-secondary">
              Used for answers, notes and titles.
            </p>
          </div>
          <ModelSelect
            value={defaultModel}
            options={[
              ...(hasStoredKey.gemini
                ? [
                    { id: "gemini", name: "Gemini Flash" },
                    { id: "gemini-pro", name: "Gemini Pro" },
                  ]
                : []),
              ...(hasStoredKey.groq || hasEnvGroqKey
                ? [{ id: "llama", name: "Groq GPT-OSS 120B" }]
                : []),
              ...(hasClaudePlan
                ? [{ id: "claude-plan", name: "Claude (my plan)" }]
                : []),
              ...(hasStoredKey.claude
                ? [
                    { id: "claude", name: "Claude Haiku (fast)" },
                    { id: "claude-opus", name: "Claude Opus" },
                  ]
                : []),
              ...ollamaModels.map((m) => ({
                id: `ollama-${m}`,
                name: `${m} (Local)`,
              })),
            ]}
            onChange={(val) => {
              setDefaultModel(val);
              void window.electronAPI.setModel(val);
            }}
          />
        </div>
      </div>

      <div>
        <h3 className="text-lg font-bold text-text-primary mb-1">
          Cloud Providers
        </h3>
        <p className="text-xs text-text-secondary mb-2">
          Add API keys to unlock cloud AI models.
          {hasClaudePlan &&
            ' "Claude (my plan)" needs no key: it uses the Claude Code installed and signed in on this PC.'}
        </p>

        <div className="space-y-4">
          {(
            [
              ["gemini", "Gemini", "AIzaSy...", apiKey, setApiKey],
              ["claude", "Claude", "sk-ant-...", claudeApiKey, setClaudeApiKey],
            ] as const
          ).map(([id, name, example, value, setValue]) => (
            <div
              key={id}
              className="bg-bg-item-surface rounded-xl p-5 border border-border-subtle"
            >
              <label className="block text-xs font-medium text-text-primary uppercase tracking-wide mb-1">
                {name} API Key
                {hasStoredKey[id] && (
                  <span className="ml-2 text-green-500 normal-case">✓ Saved</span>
                )}
              </label>
              <div className="flex gap-3">
                <input
                  type="password"
                  aria-label={`${name} API key`}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={hasStoredKey[id] ? "••••••••••••" : example}
                  className="flex-1 bg-bg-input border border-border-subtle rounded-lg px-4 py-2.5 text-xs text-text-primary focus:outline-none focus:border-accent-primary transition-colors"
                />
                <button
                  onClick={() => handleSaveKey(id, value, setValue)}
                  disabled={savingStatus[id] || !value.trim()}
                  className={`px-5 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                    savedStatus[id]
                      ? "bg-green-500/20 text-green-400"
                      : "bg-bg-input hover:bg-bg-secondary border border-border-subtle text-text-primary disabled:opacity-50"
                  }`}
                >
                  {savingStatus[id]
                    ? "Saving..."
                    : savedStatus[id]
                      ? "Saved!"
                      : "Save"}
                </button>
              </div>
            </div>
          ))}

          <div className="bg-bg-item-surface rounded-xl p-5 border border-border-subtle">
            <label className="block text-xs font-medium text-text-primary uppercase tracking-wide mb-1">
              Groq API Key
              {hasStoredKey.groq && (
                <span className="ml-2 text-green-500 normal-case">✓ Saved</span>
              )}
              {!hasStoredKey.groq && hasEnvGroqKey && (
                <span className="ml-2 text-yellow-500 normal-case text-[10px]">
                  Using fallback key. (limited)
                </span>
              )}
            </label>
            <p className="text-[10px] text-text-secondary mb-2">
              {hasEnvGroqKey && !hasStoredKey.groq
                ? "A fallback API key is available. Enter your own key to override it."
                : hasStoredKey.groq
                  ? "Your custom key is being used."
                  : "Enter your Groq API key to enable Groq models."}
            </p>
            <div className="flex gap-3">
              <input
                type="password"
                value={groqApiKey}
                onChange={(e) => setGroqApiKey(e.target.value)}
                placeholder={hasStoredKey.groq ? "••••••••••••" : "gsk_..."}
                className="flex-1 bg-bg-input border border-border-subtle rounded-lg px-4 py-2.5 text-xs text-text-primary focus:outline-none focus:border-accent-primary transition-colors"
              />
              <button
                onClick={() => handleSaveKey("groq", groqApiKey, setGroqApiKey)}
                disabled={savingStatus.groq || !groqApiKey.trim()}
                className={`px-5 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                  savedStatus.groq
                    ? "bg-green-500/20 text-green-400"
                    : "bg-bg-input hover:bg-bg-secondary border border-border-subtle text-text-primary disabled:opacity-50"
                }`}
              >
                {savingStatus.groq
                  ? "Saving..."
                  : savedStatus.groq
                    ? "Saved!"
                    : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="h-px bg-border-subtle" />

      <div>
        <div className="flex items-center justify-between mb-2">
          <div>
            <h3 className="text-lg font-bold text-text-primary mb-1">
              Local Models (Ollama)
            </h3>
            <p className="text-xs text-text-secondary">
              Run open-source models locally.
            </p>
          </div>
          <button
            onClick={async () => {
              setIsRefreshingOllama(true);
              await checkOllama(false);
              setTimeout(() => setIsRefreshingOllama(false), 500);
            }}
            className="p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-input transition-colors"
            title="Refresh Ollama"
            disabled={isRefreshingOllama}
          >
            <RefreshCw
              size={18}
              className={isRefreshingOllama ? "animate-spin" : ""}
            />
          </button>
        </div>

        <div className="bg-bg-item-surface rounded-xl p-5 border border-border-subtle">
          {ollamaStatus === "idle" && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-text-secondary">
                Ollama status not checked.
              </p>
              <button
                onClick={() => checkOllama(true)}
                className="px-4 py-2 text-xs font-medium bg-bg-input hover:bg-bg-elevated text-text-primary border border-border-subtle rounded-lg transition-colors"
              >
                Check for Ollama
              </button>
            </div>
          )}

          {ollamaStatus === "checking" && (
            <div className="flex items-center gap-2 text-xs text-text-secondary">
              <span className="animate-spin">⏳</span> Checking for Ollama...
            </div>
          )}

          {ollamaStatus === "fixing" && (
            <div className="flex items-center gap-2 text-xs text-text-secondary">
              <span className="animate-spin">🔧</span> Attempting to auto-fix
              connection...
            </div>
          )}

          {ollamaStatus === "not-found" && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs text-red-400">
                <AlertCircle size={14} />
                <span>Ollama not detected</span>
              </div>
              <div className="flex items-center gap-2">
                <p className="text-xs text-text-secondary">
                  Ensure Ollama is running (`ollama serve`).
                </p>
                <button
                  onClick={handleFixOllama}
                  className="text-[10px] bg-bg-elevated hover:bg-bg-input px-2 py-1 rounded border border-border-subtle"
                >
                  Auto-Fix Connection
                </button>
              </div>
            </div>
          )}

          {ollamaStatus === "detected" && ollamaModels.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-green-400 mb-3">
                <CheckCircle size={14} />
                <span>Ollama connected</span>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {ollamaModels.map((model) => (
                  <div
                    key={model}
                    className="flex items-center justify-between p-2 bg-bg-input rounded-lg border border-border-subtle"
                  >
                    <span className="text-xs text-text-primary font-mono">
                      {model}
                    </span>
                    <span className="text-[10px] text-bg-elevated bg-text-secondary px-1.5 py-0.5 rounded-full font-bold">
                      LOCAL
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {ollamaStatus === "detected" && ollamaModels.length === 0 && (
            <div className="text-xs text-text-secondary">
              Ollama is running but no models found. Run `ollama pull llama3` to
              get started.
            </div>
          )}
        </div>
      </div>

      <div className="h-px bg-border-subtle" />

      <div>
        <div className="flex items-center justify-between mb-2">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <h3 className="text-lg font-bold text-text-primary">
                Custom Providers
              </h3>
              <span className="px-1.5 py-0 rounded-full text-[7px] font-bold bg-yellow-500/10 text-yellow-500 uppercase tracking-widest border border-yellow-500/20 leading-loose mt-0.5">
                Coming Soon
              </span>
            </div>
            <p className="text-xs text-text-secondary">
              Add your own AI endpoints via cURL.
            </p>
          </div>
          <button
            disabled
            className="flex items-center gap-2 px-3 py-1.5 bg-bg-input hover:bg-bg-elevated border border-border-subtle rounded-lg text-xs font-medium text-text-secondary cursor-not-allowed opacity-50 transition-colors"
          >
            <Plus size={14} /> Add Provider
          </button>
        </div>

        <div className="text-center py-8 bg-bg-item-surface rounded-xl border border-border-subtle border-dashed">
          <p className="text-xs text-text-tertiary">
            Custom provider configuration coming soon.
          </p>
        </div>
      </div>
    </div>
  );
};
