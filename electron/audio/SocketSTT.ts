import { EventEmitter } from "events";
import WebSocket from "ws";

const RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_ATTEMPTS = 5;
// About 5 s of audio, so words said while connecting are not lost.
const MAX_WAITING_BYTES = 160_000;

/**
 * Speech recognition over a WebSocket, fed with 16 kHz mono PCM.
 * Events: "transcript" ({ text, isFinal }), "error" (Error), "stopped" (gave up).
 */
export abstract class SocketSTT extends EventEmitter {
  protected ws: WebSocket | null = null;
  protected language = "en-US";
  private isRunning = false;
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private waiting: Buffer[] = [];
  private waitingBytes = 0;

  protected abstract connect(): Promise<WebSocket>;
  protected abstract onMessage(message: any): void;
  protected onOpen(_ws: WebSocket): void {}
  protected onClose(): void {}

  start(language: string): void {
    this.language = language;
    this.isRunning = true;
    this.attempts = 0;
    void this.open();
  }

  write(audio: Buffer): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(audio);
      return;
    }
    this.waiting.push(audio);
    this.waitingBytes += audio.length;
    while (this.waitingBytes > MAX_WAITING_BYTES) {
      this.waitingBytes -= this.waiting.shift()!.length;
    }
  }

  stop(): void {
    this.isRunning = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }

  protected emitTranscript(text: string, isFinal: boolean): void {
    this.attempts = 0;
    this.emit("transcript", { text, isFinal });
  }

  protected fail(message: string): void {
    if (!this.isRunning) return;
    this.emit("error", new Error(message));
    this.stop();
    this.emit("stopped");
  }

  private async open(): Promise<void> {
    let ws: WebSocket;
    try {
      ws = await this.connect();
    } catch (e: any) {
      console.error("[STT] Could not connect:", e.message);
      this.scheduleReconnect();
      return;
    }
    if (!this.isRunning) {
      ws.on("error", () => {});
      ws.close();
      return;
    }
    this.ws = ws;
    ws.on("open", () => {
      this.onOpen(ws);
      for (const audio of this.waiting) ws.send(audio);
      this.waiting = [];
      this.waitingBytes = 0;
    });
    ws.on("message", (raw) => {
      if (this.ws === ws) this.onMessage(JSON.parse(raw.toString()));
    });
    ws.on("close", () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.onClose();
      this.scheduleReconnect();
    });
    ws.on("error", (e) => console.error("[STT] WebSocket error:", e.message));
  }

  private scheduleReconnect(): void {
    if (!this.isRunning) return;
    if (++this.attempts > MAX_RECONNECT_ATTEMPTS) {
      this.fail("Lost the connection to the speech service");
      return;
    }
    this.reconnectTimer = setTimeout(
      () => void this.open(),
      RECONNECT_DELAY_MS * this.attempts,
    );
  }
}
