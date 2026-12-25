import { app } from "electron";
import { ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as path from "node:path";

export const googleCredentialsPath = path.join(
  app.getPath("userData"),
  "google-cloud-credentials.json",
);

let backend: ChildProcess | null = null;
let port: Promise<number> | null = null;

/** Starts the speech backend if needed and resolves to its address. */
export async function getBackendUrl(): Promise<string> {
  port ??= startBackend();
  return `ws://127.0.0.1:${await port}`;
}

function startBackend(): Promise<number> {
  const script = [
    path.join(__dirname, "..", "backend", "server.js"),
    path.join(process.resourcesPath || "", "backend", "server.js"),
  ].find((p) => existsSync(p));
  if (!script) {
    port = null;
    return Promise.reject(new Error("Speech backend not found"));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      env: {
        ...process.env,
        NODE_PATH: path.join(path.dirname(script), "node_modules"),
        ELECTRON_RUN_AS_NODE: "1",
        NYX_GOOGLE_CREDENTIALS: googleCredentialsPath,
      },
    });
    backend = child;
    child.stdout?.on("data", (d: Buffer) => process.stdout.write(`[Backend] ${d}`));
    child.stderr?.on("data", (d: Buffer) => process.stderr.write(`[Backend ERR] ${d}`));
    child.on("message", (msg: any) => {
      if (msg?.port) resolve(msg.port);
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      console.log(`[Main] Backend exited (code=${code})`);
      reject(new Error("Speech backend stopped"));
      if (backend === child) {
        // The next connection attempt starts a new one.
        backend = null;
        port = null;
      }
    });
  });
}

/** Also how new Google credentials take effect: the next connection reads them again. */
export function stopBackend(): void {
  const child = backend;
  backend = null;
  port = null;
  child?.kill();
}
