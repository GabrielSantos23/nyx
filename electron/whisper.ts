import { app } from "electron";
import { ChildProcess, execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { toWav, whisperAudioContext } from "./audio/speech";

const folder = path.join(app.getPath("userData"), "whisper");
const serverPath = path.join(folder, "bin", "Release", "whisper-server.exe");
const modelPath = path.join(folder, "ggml-small-q5_1.bin");

// Fixed versions, checked against the SHA-256 published with each file.
const ENGINE = {
  url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
  sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
  size: 9_168_428,
};
const MODEL = {
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin",
  sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
  size: 190_085_487,
};
const MISSING_DLL = 0xc0000135;

export const isWhisperSupported = process.platform === "win32" && process.arch === "x64";
export const isWhisperInstalled = () =>
  fs.existsSync(serverPath) && fs.existsSync(modelPath);

async function download(
  file: typeof ENGINE,
  target: string,
  onBytes: (bytes: number) => void,
): Promise<void> {
  const response = await fetch(file.url);
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${response.status}). Try again.`);
  }
  const part = `${target}.part`;
  const hash = createHash("sha256");
  const out = await fs.promises.open(part, "w");
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk);
      await out.write(chunk);
      onBytes(chunk.length);
    }
  } finally {
    await out.close();
  }
  if (hash.digest("hex") !== file.sha256) {
    fs.rmSync(part, { force: true });
    throw new Error("The download is corrupted. Try again.");
  }
  fs.renameSync(part, target);
}

let installing: Promise<void> | null = null;
let progress = 0;

/** 0 to 100 while downloading, otherwise null. */
export const whisperProgress = () => (installing ? progress : null);

export function installWhisper(onProgress: () => void): Promise<void> {
  installing ??= (async () => {
    let bytes = 0;
    const onBytes = (count: number) => {
      bytes += count;
      const next = Math.floor((bytes / (ENGINE.size + MODEL.size)) * 100);
      if (next === progress) return;
      progress = next;
      onProgress();
    };
    fs.mkdirSync(path.join(folder, "bin"), { recursive: true });
    const zip = path.join(folder, "engine.zip");
    await Promise.all([download(ENGINE, zip, onBytes), download(MODEL, modelPath, onBytes)]);
    // Windows ships a tar that opens zip files.
    const tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    await promisify(execFile)(tar, ["-xf", zip, "-C", path.join(folder, "bin")], {
      windowsHide: true,
    });
    fs.rmSync(zip, { force: true });
  })().finally(() => {
    installing = null;
    progress = 0;
  });
  return installing;
}

export async function removeWhisper(): Promise<void> {
  stopWhisper();
  // Windows keeps the files locked for a moment after the process ends.
  await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

let server: ChildProcess | null = null;
let url: Promise<string> | null = null;

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = net.createServer().on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });

async function startServer(): Promise<string> {
  const port = await freePort();
  // A secret path, so web pages cannot use the local server.
  const base = `/${randomUUID()}`;
  const threads = Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)));
  const child = spawn(
    serverPath,
    ["-m", modelPath, "--host", "127.0.0.1", "--port", String(port), "--request-path", base,
      "-t", String(threads), "-nf", "-sns"],
    { cwd: path.dirname(serverPath), stdio: "ignore", windowsHide: true },
  );
  server = child;
  let failure: Error | null = null;
  const closed = (error: Error) => {
    failure ??= error;
    if (server === child) {
      // The next transcription starts a new one.
      server = null;
      url = null;
    }
  };
  child.on("error", closed);
  child.on("exit", (code) =>
    closed(
      code === MISSING_DLL
        ? Object.assign(
            new Error(
              "Local Whisper needs the Microsoft Visual C++ Redistributable (x64). Install it from microsoft.com and try again.",
            ),
            { fatal: true },
          )
        : new Error("Local Whisper stopped"),
    ),
  );
  if (child.pid) {
    // The call itself must stay smooth.
    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // It still works at normal priority.
    }
  }
  const address = `http://127.0.0.1:${port}${base}`;
  for (let i = 0; i < 300; i++) {
    if (failure) throw failure;
    const ready = await fetch(`${address}/health`).then((r) => r.ok, () => false);
    if (ready) return address;
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error("Local Whisper took too long to start");
}

function getServer(): Promise<string> {
  url ??= startServer().catch((e) => {
    url = null;
    throw e;
  });
  return url;
}

/** Loads the model ahead of the first words. Errors show up with the first transcription. */
export function warmUpWhisper(): void {
  getServer().catch(() => {});
}

export async function transcribe(pcm: Buffer, language: string): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(toWav(pcm))]), "audio.wav");
  form.append("response_format", "json");
  form.append("temperature", "0");
  form.append("language", language === "multi" ? "auto" : language.split("-")[0]);
  form.append("audio_ctx", String(whisperAudioContext(pcm.length)));
  const response = await fetch(`${await getServer()}/inference`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Local Whisper failed (${response.status})`);
  return (await response.json()).text ?? "";
}

export function stopWhisper(): void {
  const child = server;
  server = null;
  url = null;
  child?.kill();
}
