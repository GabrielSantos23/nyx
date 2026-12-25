import React, { useEffect, useRef, useState } from "react";
import { FileText, Plus, Trash2, Upload, X } from "lucide-react";
import { useToast } from "@/contexts/ToastContext";

const MAX_FILE_CHARS = 30_000;
const EMPTY: NyxMode = { id: "", name: "", prompt: "", files: [] };

const field =
  "w-full bg-bg-input border border-border-muted rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:border-accent-primary";

export const ModesSettings: React.FC = () => {
  const { show } = useToast();
  const [modes, setModes] = useState<NyxMode[]>([]);
  const [draft, setDraft] = useState<NyxMode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    window.electronAPI.getModes().then(({ modes, activeId }) => {
      setModes(modes);
      setDraft(modes.find((m) => m.id === activeId) ?? modes[0]);
    });
    return window.electronAPI.onModesChanged(({ modes }) => setModes(modes));
  }, []);

  if (!draft) return null;

  const saved = modes.find((m) => m.id === draft.id) ?? EMPTY;
  const isDirty = JSON.stringify(saved) !== JSON.stringify(draft);

  const save = async () => {
    const mode = { ...draft, id: draft.id || crypto.randomUUID(), name: draft.name.trim() };
    const result = await window.electronAPI.saveMode(mode);
    if (result.success) setDraft(mode);
    show({
      title: result.success ? "Mode saved" : "Could not save the mode",
      description: result.error,
      variant: result.success ? "success" : "error",
      duration: 4000,
    });
  };

  const remove = async () => {
    const result = await window.electronAPI.deleteMode(draft.id);
    if (result.success) setDraft(modes.find((m) => m.id !== draft.id)!);
  };

  const addFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    const added = await Promise.all(
      files.map(async (file) => ({ name: file.name, text: await file.text() })),
    );
    const all = [...draft.files, ...added];
    if (all.reduce((sum, f) => sum + f.text.length, 0) > MAX_FILE_CHARS) {
      show({
        title: "Files are too long",
        description: "Keep the files of a mode under 30,000 characters in total.",
        variant: "error",
        duration: 6000,
      });
      return;
    }
    setDraft({ ...draft, files: all });
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-bold text-text-primary mb-1">Modes</h3>
        <p className="text-xs text-text-secondary">
          Tell Nyx how to help in each kind of conversation. Switch modes in the
          overlay.
        </p>
      </div>

      <div className="flex gap-6">
        <div className="w-44 shrink-0 space-y-1">
          {modes.map((mode) => (
            <button
              key={mode.id}
              onClick={() => setDraft(mode)}
              aria-current={mode.id === draft.id}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm truncate transition-colors ${mode.id === draft.id ? "bg-bg-item-active text-text-primary" : "text-text-secondary hover:text-text-primary hover:bg-bg-item-active/50"}`}
            >
              {mode.name}
            </button>
          ))}
          <button
            onClick={() => setDraft(EMPTY)}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-accent-primary hover:bg-bg-item-active/50"
          >
            <Plus size={14} /> New mode
          </button>
        </div>

        <form
          className="flex-1 min-w-0 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="block">
            <span className="block text-xs font-medium text-text-primary mb-2">
              Name
            </span>
            <input
              className={field}
              value={draft.name}
              maxLength={40}
              placeholder="Client onboarding"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-text-primary mb-2">
              Instructions
            </span>
            <textarea
              className={`${field} h-40 resize-y leading-relaxed`}
              value={draft.prompt}
              placeholder="Who you are, what you want from the conversation, and how Nyx should answer."
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
            />
          </label>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-text-primary">
                Reference files
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 text-xs text-accent-primary hover:underline"
              >
                <Upload size={12} /> Add text files
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.csv,.json"
              onChange={addFiles}
              className="hidden"
            />
            {draft.files.length === 0 ? (
              <p className="text-xs text-text-secondary">
                Price list, product facts, your notes. Nyx reads them in every
                answer.
              </p>
            ) : (
              <ul className="space-y-1">
                {draft.files.map((file, index) => (
                  <li
                    key={`${file.name}-${index}`}
                    className="flex items-center gap-2 text-sm text-text-secondary bg-bg-input rounded-lg pl-3 pr-1 py-1"
                  >
                    <FileText size={14} className="shrink-0" />
                    <span className="flex-1 truncate">{file.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          files: draft.files.filter((_, i) => i !== index),
                        })
                      }
                      className="p-2 hover:text-text-primary"
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            {draft.id && modes.length > 1 ? (
              <button
                type="button"
                onClick={remove}
                className="flex items-center gap-2 text-xs text-red-400 hover:underline"
              >
                <Trash2 size={12} /> Delete mode
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={!isDirty || !draft.name.trim()}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-accent-primary text-white disabled:opacity-40"
            >
              Save mode
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
