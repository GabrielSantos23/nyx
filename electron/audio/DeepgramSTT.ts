import WebSocket from "ws";
import { getSecret } from "../store";
import { SocketSTT } from "./SocketSTT";
import { DeepgramTranscript, deepgramLanguage, SpeechSegmenter } from "./speech";

const API = "api.deepgram.com/v1";
const KEEP_ALIVE_MS = 4000;

/** Rejects only a key that Deepgram refuses: being offline must not block saving it. */
export async function checkDeepgramKey(key: string): Promise<void> {
  const response = await fetch(`https://${API}/projects`, {
    headers: { Authorization: `Token ${key}` },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (response?.status === 401) {
    throw new Error("Deepgram did not accept this key. Copy it again from the Deepgram console.");
  }
}

export class DeepgramSTT extends SocketSTT {
  private transcript = new DeepgramTranscript();
  private segmenter = new SpeechSegmenter();
  private timers: Array<ReturnType<typeof setInterval>> = [];

  start(language: string): void {
    super.start(language);
    this.timers = [
      // The system audio skips silence, so Deepgram cannot time the pauses by itself.
      setInterval(() => {
        if (this.segmenter.poll(Date.now())) this.send({ type: "Finalize" });
      }, 100),
      setInterval(() => this.send({ type: "KeepAlive" }), KEEP_ALIVE_MS),
    ];
  }

  write(audio: Buffer): void {
    this.segmenter.push(audio, Date.now());
    super.write(audio);
  }

  stop(): void {
    this.timers.forEach(clearInterval);
    super.stop();
  }

  protected async connect(): Promise<WebSocket> {
    const query = new URLSearchParams({
      model: "nova-3",
      language: deepgramLanguage(this.language),
      encoding: "linear16",
      sample_rate: "16000",
      interim_results: "true",
      smart_format: "true",
      endpointing: "500",
      utterance_end_ms: "1000",
      // These are private conversations: keep them out of Deepgram's model training.
      mip_opt_out: "true",
    });
    const ws = new WebSocket(`wss://${API}/listen?${query}`, {
      headers: { Authorization: `Token ${getSecret("deepgramApiKey")}` },
    });
    ws.on("unexpected-response", (_request, response) => {
      const status = response.statusCode ?? 0;
      const detail = response.headers["dg-error"] ?? `error ${status}`;
      response.resume();
      if (status === 401) {
        this.fail("Deepgram did not accept the API key. Check it in Settings > Audio.");
      } else if (status >= 400 && status < 500 && status !== 429) {
        this.fail(`Deepgram: ${detail}`);
      } else {
        ws.terminate();
      }
    });
    return ws;
  }

  protected onMessage(message: any): void {
    this.report(this.transcript.handle(message));
  }

  protected onClose(): void {
    this.report(this.transcript.flush());
  }

  private report(result: { text: string; isFinal: boolean } | null): void {
    if (result) this.emitTranscript(result.text, result.isFinal);
  }

  private send(message: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }
}
