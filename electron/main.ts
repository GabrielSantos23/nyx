import { app, BrowserWindow, Tray, Menu, nativeImage } from "electron";
import path from "node:path";
import dotenv from "dotenv";
import { existsSync } from "fs";

const envPaths = [
  path.join(__dirname, "..", ".env"),
  path.join(__dirname, ".env"),
  path.join(process.resourcesPath || "", ".env"),
];
const envPath = envPaths.find((p) => existsSync(p));
dotenv.config({ path: envPath });

import { windowHelper } from "./WindowHelper";
import { registerHandlers } from "./ipcHandlers";
import { stopBackend } from "./backend";
import { keepClaudePlanReady } from "./claudePlan";
import { prepareSelectedModel } from "./llm";
import { dbRequest } from "./db/DatabaseManager";
import { intelligenceManager } from "./IntelligenceManager";
import { encryptStoredSecrets } from "./store";
import { ThemeManager } from "./ThemeManager";
import { stopWhisper } from "./whisper";
import { screenshotHelper } from "./ScreenshotHelper";

process.env.APP_ROOT = path.join(__dirname, "..");
export const VITE_DEV_SERVER_URL = process.env["VITE_DEV_SERVER_URL"];
export const MAIN_DIST = path.join(process.env.APP_ROOT, "dist-electron");
export const RENDERER_DIST = path.join(process.env.APP_ROOT, "dist");

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, "public")
  : RENDERER_DIST;

let tray: Tray | null = null;

function createTray() {
  const iconPath = path.join(process.env.VITE_PUBLIC || "", "app-icon.png");
  let icon: Electron.NativeImage;

  try {
    icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) {
      icon = nativeImage.createEmpty();
    }
  } catch {
    icon = nativeImage.createEmpty();
  }

  tray = new Tray(icon);

  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Show Nyx",
      click: () => windowHelper.showLauncher(),
    },
    {
      label: "Toggle Overlay",
      click: () => {
        windowHelper.toggleOverlay();
      },
    },
    {
      label: "Take Screenshot",
      click: async () => {
        if (
          windowHelper.overlayWindow &&
          windowHelper.isOverlayVisible()
        ) {
          try {
            const result = await screenshotHelper.takeScreenshot();
            if (result.path) {
              windowHelper.sendToOverlay("screenshot-captured", result);
            }
          } catch (e) {
            console.error("Tray screenshot error:", e);
          }
        }
      },
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        app.quit();
      },
    },
  ]);

  tray.setToolTip("Nyx");
  tray.setContextMenu(contextMenu);

  tray.on("double-click", () => windowHelper.showLauncher());
}

app.on("window-all-closed", () => {});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    windowHelper.createLauncher();
  }
});

// Opening Nyx again shows the running one instead of starting a second copy.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => windowHelper.showLauncher());

  app.whenReady().then(() => {
    encryptStoredSecrets();
    prepareSelectedModel();
    dbRequest.init();
    ThemeManager.getInstance();
    registerHandlers();
    windowHelper.createLauncher();
    createTray();
  });
}

app.on("before-quit", () => {
  // Notes are written when the session is opened next time.
  intelligenceManager.onSessionEnd = null;
  intelligenceManager.stop();
  tray?.destroy();
  tray = null;
  stopBackend();
  keepClaudePlanReady();
  stopWhisper();
});
