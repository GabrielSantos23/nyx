import { globalShortcut } from "electron";
import { screenshotHelper, ScreenshotResult } from "./ScreenshotHelper";
import { readSettings, updateSettings } from "./store";
import { windowHelper } from "./WindowHelper";

const DEFAULT_KEYBINDS: Record<string, string> = {
  toggle: "CommandOrControl+B",
  center: "CommandOrControl+Shift+Space",
  assist: "CommandOrControl+Enter",
  reset: "CommandOrControl+R",
  screenshot: "CommandOrControl+H",
  "selective-screenshot": "CommandOrControl+Shift+H",
  "move-up": "CommandOrControl+Up",
  "move-down": "CommandOrControl+Down",
  "move-left": "CommandOrControl+Left",
  "move-right": "CommandOrControl+Right",
};

/** The others only exist while the overlay is on screen, so Ctrl+R and friends keep working in other apps. */
const ALWAYS_ON = ["toggle", "center"];

async function capture(take: () => Promise<ScreenshotResult>) {
  try {
    windowHelper.sendToOverlay("screenshot-captured", await take());
  } catch (e: any) {
    console.error("Screenshot shortcut error:", e);
    windowHelper.sendToOverlay("assist_update", {
      type: "error",
      message: e.message,
    });
  }
}

const HANDLERS: Record<string, () => void> = {
  toggle: () => windowHelper.toggleOverlay(),
  center: () => {
    windowHelper.showOverlay();
    windowHelper.centerOverlay();
  },
  assist: () => windowHelper.sendToOverlay("keybind-action", { action: "assist" }),
  reset: () => windowHelper.sendToOverlay("keybind-action", { action: "reset" }),
  screenshot: () => void capture(() => screenshotHelper.takeScreenshot()),
  "selective-screenshot": () =>
    void capture(() => screenshotHelper.takeSelectiveScreenshot()),
  "move-up": () => windowHelper.moveOverlay("up"),
  "move-down": () => windowHelper.moveOverlay("down"),
  "move-left": () => windowHelper.moveOverlay("left"),
  "move-right": () => windowHelper.moveOverlay("right"),
};

/** Action to accelerator. An empty accelerator means the shortcut is off. */
export function getKeybinds(): Record<string, string> {
  return { ...DEFAULT_KEYBINDS, ...readSettings().keybinds };
}

let suspended = false;

function register(action: string, accelerator: string): boolean {
  if (!accelerator) return true;
  try {
    return globalShortcut.register(accelerator, HANDLERS[action]);
  } catch {
    return false;
  }
}

export function refreshShortcuts(): void {
  globalShortcut.unregisterAll();
  if (suspended) return;
  const overlayVisible = windowHelper.isOverlayVisible();
  for (const [action, accelerator] of Object.entries(getKeybinds())) {
    if (!HANDLERS[action] || (!overlayVisible && !ALWAYS_ON.includes(action))) continue;
    if (!register(action, accelerator)) {
      console.warn(`Shortcut ${accelerator} (${action}) is in use by another app`);
    }
  }
}

/** While a new shortcut is being typed in Settings, the current ones must not fire. */
export function suspendShortcuts(value: boolean): void {
  suspended = value;
  refreshShortcuts();
}

export function setKeybind(action: string, accelerator: string): string | null {
  if (!HANDLERS[action]) return "Unknown shortcut";
  const keybinds = getKeybinds();
  if (accelerator) {
    if (Object.entries(keybinds).some(([a, k]) => a !== action && k === accelerator)) {
      return "Nyx already uses this shortcut for something else";
    }
    globalShortcut.unregisterAll();
    const available = register(action, accelerator);
    refreshShortcuts();
    if (!available) return "Another app already uses this shortcut";
  }
  updateSettings({ keybinds: { ...readSettings().keybinds, [action]: accelerator } });
  refreshShortcuts();
  return null;
}

export function resetKeybinds(): void {
  updateSettings({ keybinds: {} });
  refreshShortcuts();
}
