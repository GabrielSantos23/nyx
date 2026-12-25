export const isMac = navigator.platform.toUpperCase().includes("MAC");

const NAMES: Record<string, string> = {
  CommandOrControl: isMac ? "⌘" : "Ctrl",
  Shift: isMac ? "⇧" : "Shift",
  Alt: isMac ? "⌥" : "Alt",
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
};

/** "CommandOrControl+Shift+H" to the labels of each key. */
export const keyLabels = (accelerator: string): string[] =>
  accelerator ? accelerator.split("+").map((k) => NAMES[k] ?? k) : [];

const CODES: Record<string, string> = {
  Space: "Space",
  Enter: "Enter",
  Tab: "Tab",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};

/** Electron accelerator for a key press, or null until it is a complete one. */
export function toAccelerator(e: {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): string | null {
  const key =
    CODES[e.code] ??
    e.code.match(/^Key([A-Z])$/)?.[1] ??
    e.code.match(/^Digit(\d)$/)?.[1] ??
    e.code.match(/^F\d{1,2}$/)?.[0];
  if (!key) return null;
  const mods = [
    (e.ctrlKey || e.metaKey) && "CommandOrControl",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
  ].filter(Boolean);
  // A plain letter would stop working in every app.
  const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
  if (!hasModifier && !/^F\d/.test(key)) return null;
  return [...mods, key].join("+");
}
