import { shell, app, net } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { broadcast, windowHelper } from "./WindowHelper";

const GITHUB_OWNER = "GabrielSantos23";
const GITHUB_REPO = "nyx";
const RELEASES_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

export interface ReleaseInfo {
  tagName: string;
  version: string;
  htmlUrl: string;
  body: string;
  publishedAt: string;
  assets?: { name: string; browser_download_url: string; digest?: string }[];
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);

  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

/** Checks the installer against the SHA-256 that GitHub publishes for it. */
async function verifyDigest(filePath: string, digest?: string): Promise<void> {
  if (!digest?.startsWith("sha256:")) return;
  const hash = createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  if (`sha256:${hash.digest("hex")}` !== digest) {
    throw new Error("The downloaded update is corrupted. Try again.");
  }
}

class UpdateManager {
  private latestRelease: ReleaseInfo | null = null;
  private isDownloading = false;

  getAppVersion(): string {
    return app.getVersion();
  }

  async checkForUpdates(): Promise<void> {
    broadcast("update-checking");

    try {
      const release = await this.fetchLatestRelease();

      if (!release) {
        broadcast("update-not-available");
        return;
      }

      this.latestRelease = release;
      const currentVersion = this.getAppVersion();
      const remoteVersion = release.version;

      console.log(
        `[UpdateManager] Current: ${currentVersion} | Latest: ${remoteVersion}`,
      );

      if (compareSemver(remoteVersion, currentVersion) > 0) {
        broadcast("update-available", release);
      } else {
        broadcast("update-not-available");
      }
    } catch (error: any) {
      console.error("[UpdateManager] Check failed:", error);
      broadcast(
        "update-error",
        error.message || "Failed to check for updates",
      );
    }
  }

  downloadAndInstallUpdate(): void {
    if (!this.latestRelease || !this.latestRelease.assets) return;

    const exeAsset = this.latestRelease.assets.find((asset: any) =>
      asset.name.endsWith(".exe"),
    );

    if (!exeAsset) {
      shell.openExternal(this.latestRelease.htmlUrl || RELEASES_PAGE);
      return;
    }

    const win = windowHelper.launcherWindow;
    if (!win || this.isDownloading) return;
    this.isDownloading = true;

    // Never reuse a file from an earlier attempt: it may be incomplete.
    const tempPath = path.join(app.getPath("temp"), path.basename(exeAsset.name));
    fs.rmSync(tempPath, { force: true });

    win.webContents.session.once("will-download", (_event, item) => {
      item.setSavePath(tempPath);
      broadcast("update-download-progress", 0);

      item.on("updated", (_event, state) => {
        if (state === "progressing" && !item.isPaused() && item.getTotalBytes()) {
          broadcast(
            "update-download-progress",
            Math.floor((item.getReceivedBytes() / item.getTotalBytes()) * 100),
          );
        }
      });

      item.once("done", async (_event, state) => {
        this.isDownloading = false;
        try {
          if (state !== "completed") throw new Error(`Download failed: ${state}`);
          await verifyDigest(tempPath, exeAsset.digest);
          const error = await shell.openPath(tempPath);
          if (error) throw new Error(error);
          setTimeout(() => app.quit(), 1000);
        } catch (e: any) {
          fs.rmSync(tempPath, { force: true });
          broadcast("update-error", e.message);
        }
      });
    });
    win.webContents.downloadURL(exeAsset.browser_download_url);
  }

  /**
   * Fetch the latest release from the GitHub API using Electron's net module
   * (which respects proxy settings).
   */
  private fetchLatestRelease(): Promise<ReleaseInfo | null> {
    return new Promise((resolve, reject) => {
      const request = net.request({
        method: "GET",
        url: RELEASES_URL,
      });

      request.setHeader("User-Agent", `Nyx/${this.getAppVersion()}`);
      request.setHeader("Accept", "application/vnd.github.v3+json");

      let body = "";

      request.on("response", (response) => {
        // 404 means no releases exist yet
        if (response.statusCode === 404) {
          resolve(null);
          return;
        }

        if (response.statusCode !== 200) {
          reject(new Error(`GitHub API returned ${response.statusCode}`));
          return;
        }

        response.on("data", (chunk) => {
          body += chunk.toString();
        });

        response.on("end", () => {
          try {
            const data = JSON.parse(body);
            const tagName: string = data.tag_name || "";
            resolve({
              tagName,
              version: tagName.replace(/^v/, ""),
              htmlUrl: data.html_url || RELEASES_PAGE,
              body: data.body || "",
              publishedAt: data.published_at || "",
              assets: data.assets,
            });
          } catch (e: any) {
            reject(new Error("Failed to parse GitHub API response"));
          }
        });

        response.on("error", (error) => {
          reject(error);
        });
      });

      request.on("error", (error) => {
        reject(error);
      });

      request.end();
    });
  }
}

export const updateManager = new UpdateManager();
