import React, { useCallback, useEffect, useState } from "react";
import { keyLabels, toAccelerator } from "@/lib/keys";

const GROUPS = [
  {
    title: "General",
    items: [
      { action: "toggle", label: "Show or hide Nyx" },
      { action: "center", label: "Show and center Nyx" },
      { action: "assist", label: "Get help with the screen and conversation" },
      { action: "reset", label: "New chat" },
      { action: "screenshot", label: "Take a screenshot" },
      { action: "selective-screenshot", label: "Screenshot part of the screen" },
    ],
  },
  {
    title: "Window",
    items: [
      { action: "move-up", label: "Move up" },
      { action: "move-down", label: "Move down" },
      { action: "move-left", label: "Move left" },
      { action: "move-right", label: "Move right" },
    ],
  },
];

export const KeybindsSettings: React.FC = () => {
  const [keybinds, setKeybinds] = useState<Record<string, string>>({});
  const [recording, setRecording] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () => window.electronAPI.getKeybinds().then(setKeybinds),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!recording) return;
    void window.electronAPI.suspendShortcuts(true);

    const onKeyDown = async (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const clears = e.key === "Backspace" || e.key === "Delete";
      const accelerator = clears ? "" : toAccelerator(e);
      if (accelerator === null) return;
      setRecording(null);
      await window.electronAPI.suspendShortcuts(false);
      const result = await window.electronAPI.setKeybind(recording, accelerator);
      setError(result.success ? null : (result.error ?? "Could not save"));
      void load();
    };
    const cancel = () => setRecording(null);

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", cancel);
      void window.electronAPI.suspendShortcuts(false);
    };
  }, [recording, load]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-text-primary mb-1">
            Keyboard shortcuts
          </h3>
          <p className="text-xs text-text-secondary">
            Click a shortcut and press the new keys. Backspace turns it off. All
            but the first two only work while the overlay is visible.
          </p>
        </div>
        <button
          onClick={async () => {
            await window.electronAPI.resetKeybinds();
            setError(null);
            void load();
          }}
          className="shrink-0 px-3 py-2 rounded-lg text-xs font-medium bg-bg-component hover:bg-bg-input text-text-primary"
        >
          Reset all
        </button>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}

      {GROUPS.map((group) => (
        <div key={group.title}>
          <h4 className="text-sm font-bold text-text-primary mb-2">
            {group.title}
          </h4>
          {group.items.map(({ action, label }) => (
            <div key={action} className="flex items-center justify-between py-1">
              <span className="text-sm text-text-secondary">{label}</span>
              <button
                onClick={() => setRecording(action)}
                aria-label={`Change shortcut: ${label}`}
                className="flex items-center gap-1 p-1 rounded-lg hover:bg-bg-item-active min-h-8"
              >
                {recording === action ? (
                  <span className="px-2 text-xs text-accent-primary">
                    Press the keys
                  </span>
                ) : keybinds[action] ? (
                  keyLabels(keybinds[action]).map((key) => (
                    <kbd
                      key={key}
                      className="bg-bg-input text-text-secondary px-2 py-1 rounded-md text-xs font-sans min-w-6 text-center border border-border-muted"
                    >
                      {key}
                    </kbd>
                  ))
                ) : (
                  <span className="px-2 text-xs text-text-secondary">Off</span>
                )}
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
