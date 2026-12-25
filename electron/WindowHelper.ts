import { BrowserWindow, screen, app, shell } from "electron";
import path from "path";

import { ThemeManager } from "./ThemeManager";
import { readSettings, updateSettings } from "./store";

const MARGIN = 12;
const MOVE_STEP = 40;

export function broadcast(channel: string, data?: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    // Waits while the overlay loads, so a session that fails right away still says why.
    if (win === windowHelper.overlayWindow) windowHelper.sendToOverlay(channel, data);
    else win.webContents.send(channel, data);
  }
}

export class WindowHelper {
  public launcherWindow: BrowserWindow | null = null;
  public overlayWindow: BrowserWindow | null = null;
  private isUndetectable = readSettings().undetectable ?? false;
  private overlayReady = false;
  private pendingOverlayMessages: Array<[string, unknown]> = [];
  onOverlayVisibility: ((visible: boolean) => void) | null = null;

  private loadPage(win: BrowserWindow, route: string): void {
    const devServer = process.env.VITE_DEV_SERVER_URL;
    if (devServer) win.loadURL(`${devServer}#${route}`);
    else win.loadFile(path.join(__dirname, "../dist/index.html"), { hash: route });

    // Links in AI answers open in the browser, never in a window with access to the app.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event) => event.preventDefault());
  }

  private webPreferences(): Electron.WebPreferences {
    return {
      preload: path.join(__dirname, "preload.js"),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      // The dev server page is http and still has to show local screenshots.
      webSecurity: !process.env.VITE_DEV_SERVER_URL,
    };
  }

  public createLauncher(): BrowserWindow {
    const themeManager = ThemeManager.getInstance();
    const resolvedTheme = themeManager.getResolvedTheme();

    const win = new BrowserWindow({
      width: 1200,
      height: 800,
      minWidth: 900,
      minHeight: 600,
      frame: false,
      titleBarStyle: "hidden",
      icon: path.join(process.env.VITE_PUBLIC || "", "app-icon.png"),

      titleBarOverlay: {
        color: resolvedTheme === "light" ? "#ebe7e0" : "#050505",
        symbolColor: resolvedTheme === "light" ? "#000000" : "#ffffff",
        height: 32,
      },
      webPreferences: this.webPreferences(),
    });
    this.launcherWindow = win;
    win.on("closed", () => {
      this.launcherWindow = null;
    });
    this.applyUndetectable();
    this.loadPage(win, "/launcher");

    if (process.env.VITE_DEV_SERVER_URL) win.webContents.openDevTools();

    return win;
  }

  public showLauncher(): BrowserWindow {
    if (!this.launcherWindow) return this.createLauncher();
    if (this.launcherWindow.isMinimized()) this.launcherWindow.restore();
    this.launcherWindow.show();
    this.launcherWindow.focus();
    return this.launcherWindow;
  }

  /** Shows the launcher and sends it a message, waiting for the page if it was closed. */
  public sendToLauncher(channel: string, data: unknown): void {
    const existed = !!this.launcherWindow;
    const win = this.showLauncher();
    const send = () => win.webContents.send(channel, data);
    if (existed && !win.webContents.isLoading()) send();
    // The start-up animation runs before the launcher starts to listen.
    else win.webContents.once("did-finish-load", () => setTimeout(send, 3500));
  }

  public createOverlay(): BrowserWindow {
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const win = new BrowserWindow({
      width: 600,
      height: 60,
      x: Math.round(workArea.x + (workArea.width - 600) / 2),
      y: workArea.y + MARGIN,
      frame: false,
      transparent: true,
      hasShadow: false,
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      type: "toolbar",
      webPreferences: this.webPreferences(),
    });
    win.setAlwaysOnTop(true, "screen-saver");
    this.overlayWindow = win;
    this.overlayReady = false;
    win.on("show", () => this.notifyOverlayVisibility(true));
    win.on("hide", () => this.notifyOverlayVisibility(false));
    win.on("closed", () => {
      this.overlayWindow = null;
      this.overlayReady = false;
      this.notifyOverlayVisibility(false);
    });
    this.applyUndetectable();
    this.loadPage(win, "/overlay");
    this.notifyOverlayVisibility(true);

    return win;
  }

  private notifyOverlayVisibility(visible: boolean): void {
    this.launcherWindow?.webContents.send("overlay-visibility-changed", visible);
    this.onOverlayVisibility?.(visible);
  }

  public setOverlayDimensions(width: number, height: number): void {
    if (!this.overlayWindow) return;

    const bounds = this.overlayWindow.getBounds();
    const { workArea } = screen.getDisplayMatching(bounds);
    const newHeight = Math.min(height, workArea.height - 2 * MARGIN);
    const bottom = workArea.y + workArea.height - MARGIN;

    this.overlayWindow.setBounds({
      x: bounds.x,
      // Growing must not push the input below the screen.
      y: Math.max(workArea.y, Math.min(bounds.y, bottom - newHeight)),
      width: Math.min(width, workArea.width - 2 * MARGIN),
      height: newHeight,
    });
  }

  public showOverlay(): void {
    if (!this.overlayWindow) this.createOverlay();
    else if (!this.overlayWindow.isVisible()) this.overlayWindow.show();
  }

  public hideOverlay(): void {
    this.overlayWindow?.hide();
  }

  public toggleOverlay(): void {
    if (this.isOverlayVisible()) this.hideOverlay();
    else this.showOverlay();
  }

  public isOverlayVisible(): boolean {
    return this.overlayWindow?.isVisible() ?? false;
  }

  public sendToOverlay(channel: string, data: unknown): void {
    if (!this.overlayWindow) return;
    if (this.overlayReady) this.overlayWindow.webContents.send(channel, data);
    else this.pendingOverlayMessages.push([channel, data]);
  }

  /** The overlay calls this once it listens to events. */
  public markOverlayReady(): void {
    this.overlayReady = true;
    const pending = this.pendingOverlayMessages;
    this.pendingOverlayMessages = [];
    for (const [channel, data] of pending) this.sendToOverlay(channel, data);
  }

  public setTitleBarOverlay(options: {
    color?: string;
    symbolColor?: string;
  }): void {
    this.launcherWindow?.setTitleBarOverlay(options);
  }

  private applyUndetectable(): void {
    this.launcherWindow?.setContentProtection(this.isUndetectable);
    this.launcherWindow?.setSkipTaskbar(this.isUndetectable);
    this.overlayWindow?.setContentProtection(this.isUndetectable);
    if (process.platform === "darwin") {
      if (this.isUndetectable) app.dock?.hide();
      else app.dock?.show();
    }
  }

  public setUndetectable(state: boolean): void {
    this.isUndetectable = state;
    updateSettings({ undetectable: state });
    this.applyUndetectable();
    broadcast("undetectable-changed", state);
  }

  public getUndetectable(): boolean {
    return this.isUndetectable;
  }

  /** Runs a screen capture that never includes Nyx itself, without hiding or refocusing windows. */
  public async withoutNyx<T>(capture: () => Promise<T>): Promise<T> {
    const windows = [this.launcherWindow, this.overlayWindow];
    if (process.platform === "linux") {
      // No content protection there: hide the overlay instead.
      const visible = this.isOverlayVisible();
      this.overlayWindow?.hide();
      try {
        await new Promise((r) => setTimeout(r, 150));
        return await capture();
      } finally {
        if (visible) this.overlayWindow?.showInactive();
      }
    }
    for (const win of windows) win?.setContentProtection(true);
    try {
      // One composed frame, so the capture sees the change.
      await new Promise((r) => setTimeout(r, this.isUndetectable ? 0 : 100));
      return await capture();
    } finally {
      this.applyUndetectable();
    }
  }

  public getOverlayDisplay(): Electron.Display {
    return this.overlayWindow
      ? screen.getDisplayMatching(this.overlayWindow.getBounds())
      : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  }

  public centerOverlay(): void {
    if (!this.overlayWindow) return;
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const [width, height] = this.overlayWindow.getSize();
    this.overlayWindow.setPosition(
      Math.round(workArea.x + (workArea.width - width) / 2),
      Math.round(workArea.y + (workArea.height - height) / 2),
    );
  }

  public moveOverlay(direction: "up" | "down" | "left" | "right"): void {
    if (!this.overlayWindow) return;
    const [x, y] = this.overlayWindow.getPosition();
    const dx = { left: -MOVE_STEP, right: MOVE_STEP, up: 0, down: 0 }[direction];
    const dy = { up: -MOVE_STEP, down: MOVE_STEP, left: 0, right: 0 }[direction];
    this.overlayWindow.setPosition(x + dx, y + dy);
  }
}

export const windowHelper = new WindowHelper();
