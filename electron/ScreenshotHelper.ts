import { desktopCapturer, app, clipboard, shell } from "electron";
import { exec } from "child_process";
import { randomUUID } from "crypto";
import { promisify } from "util";
import * as fs from "fs";
import * as path from "path";
import { windowHelper } from "./WindowHelper";

const execAsync = promisify(exec);
const SNIP_TIMEOUT_MS = 30_000;

export interface ScreenshotResult {
  path: string;
  preview: string;
}

export class ScreenshotHelper {
  private screenshotDir: string;

  constructor() {
    this.screenshotDir = path.join(app.getPath("userData"), "screenshots");
    fs.mkdirSync(this.screenshotDir, { recursive: true });
  }

  private newPath(): string {
    return path.join(this.screenshotDir, `${randomUUID()}.png`);
  }

  private save(png: Buffer): ScreenshotResult {
    const filePath = this.newPath();
    fs.writeFileSync(filePath, png);
    return {
      path: filePath,
      preview: `data:image/png;base64,${png.toString("base64")}`,
    };
  }

  /** Captures the display the overlay is on. */
  async takeScreenshot(): Promise<ScreenshotResult> {
    const display = windowHelper.getOverlayDisplay();
    const sources = await windowHelper.withoutNyx(() =>
      desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 1920, height: 1080 },
      }),
    );
    const source =
      sources.find((s) => s.display_id === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) {
      throw new Error("Could not capture the screen");
    }
    return this.save(source.thumbnail.toPNG());
  }

  async takeSelectiveScreenshot(): Promise<ScreenshotResult> {
    if (process.platform === "win32") {
      return this.save(await windowHelper.withoutNyx(() => this.snipOnWindows()));
    }
    const filePath = this.newPath();
    await windowHelper
      .withoutNyx(() =>
        execAsync(
          process.platform === "darwin"
            ? `screencapture -i -x "${filePath}"`
            : `gnome-screenshot -a -f "${filePath}"`,
        ),
      )
      .catch(() => {});
    if (!fs.existsSync(filePath)) throw new Error("Screenshot cancelled");
    const preview = `data:image/png;base64,${fs.readFileSync(filePath, "base64")}`;
    return { path: filePath, preview };
  }

  /** Opens the Windows snipping bar and waits for its image to reach the clipboard. */
  private async snipOnWindows(): Promise<Buffer> {
    const before = clipboard.readImage().toDataURL();
    await shell.openExternal("ms-screenclip:");
    const deadline = Date.now() + SNIP_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 300));
      const image = clipboard.readImage();
      if (!image.isEmpty() && image.toDataURL() !== before) return image.toPNG();
    }
    throw new Error("Screenshot cancelled");
  }

  saveBase64Image(base64Data: string): ScreenshotResult {
    return this.save(
      Buffer.from(base64Data.replace(/^data:image\/[\w+.-]+;base64,/, ""), "base64"),
    );
  }

  private isOurs(filePath: string): boolean {
    return path.dirname(path.resolve(filePath)) === path.resolve(this.screenshotDir);
  }

  read(filePath: string): { mimeType: string; base64: string } {
    if (!this.isOurs(filePath)) throw new Error("Unknown screenshot");
    const buffer = fs.readFileSync(filePath);
    // Pasted images keep their own format inside the .png name.
    const mimeType =
      buffer[0] === 0xff
        ? "image/jpeg"
        : buffer.subarray(8, 12).toString() === "WEBP"
          ? "image/webp"
          : "image/png";
    return { mimeType, base64: buffer.toString("base64") };
  }

  deleteScreenshot(filePath: string): void {
    if (this.isOurs(filePath)) fs.rmSync(filePath, { force: true });
  }
}

export const screenshotHelper = new ScreenshotHelper();
