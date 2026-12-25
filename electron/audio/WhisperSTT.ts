import { EventEmitter } from "events";
import { transcribe } from "../whisper";
import { cleanWhisperText, SpeechSegmenter } from "./speech";

const PARTIAL_EVERY_BYTES = 2500 * 32;
const MAX_FAILURES = 3;

/** Whisper on this computer. Same events as SocketSTT. */
export class WhisperSTT extends EventEmitter {
  private segmenter = new SpeechSegmenter();
  private language = "en-US";
  private timer: ReturnType<typeof setInterval> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;
  private partialBytes = 0;
  private failures = 0;

  start(language: string): void {
    this.language = language;
    this.timer = setInterval(() => this.check(), 100);
  }

  write(audio: Buffer): void {
    const wasSpeaking = this.segmenter.speaking;
    this.segmenter.push(audio, Date.now());
    if (!wasSpeaking && this.segmenter.speaking) this.emitText("…", false);
  }

  /** shortcut: drops the words since the last partial result (up to 2.5 s), wait for them if that matters. */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private emitText(text: string, isFinal: boolean): void {
    if (this.timer) this.emit("transcript", { text, isFinal });
  }

  private check(): void {
    const ended = this.segmenter.poll(Date.now());
    if (ended) {
      this.partialBytes = 0;
      if (ended.length) this.run(ended, true);
      else this.emitText("", false);
      return;
    }
    if (!this.segmenter.speaking || this.waiting) return;
    const audio = this.segmenter.current();
    if (audio.length - this.partialBytes < PARTIAL_EVERY_BYTES) return;
    this.partialBytes = audio.length;
    this.run(audio, false);
  }

  private run(audio: Buffer, isFinal: boolean): void {
    this.waiting++;
    this.queue = this.queue.then(async () => {
      try {
        if (!this.timer) return;
        const text = cleanWhisperText(await transcribe(audio, this.language));
        this.failures = 0;
        if (text) this.emitText(text, isFinal);
        else if (isFinal) this.emitText("", false);
      } catch (e: any) {
        if (!this.timer) return;
        this.emit("error", e);
        if (++this.failures < MAX_FAILURES && !e.fatal) return;
        this.stop();
        this.emit("stopped");
      } finally {
        this.waiting--;
      }
    });
  }
}
