// Pure helpers over 16 kHz mono 16-bit PCM and transcription results. No imports, so the tests can load it.

const BYTES_PER_MS = 32;
const END_PAUSE_MS = 700;
const PRE_ROLL_BYTES = 300 * BYTES_PER_MS;
const MIN_VOICE_MS = 200;
const MAX_SEGMENT_BYTES = 25_000 * BYTES_PER_MS;

function loudness(pcm: Buffer): number {
  const samples = pcm.length >> 1;
  let sum = 0;
  for (let i = 0; i < samples; i++) sum += pcm.readInt16LE(i * 2) ** 2;
  return samples ? Math.sqrt(sum / samples) : 0;
}

/** Cuts audio into utterances. Uses the clock because silent system audio arrives with gaps. */
export class SpeechSegmenter {
  speaking = false;
  private chunks: Buffer[] = [];
  private bytes = 0;
  private lastVoiceAt = 0;
  private voiceMs = 0;
  private noise = 0;

  push(pcm: Buffer, now: number): void {
    const level = loudness(pcm);
    const ms = pcm.length / BYTES_PER_MS;
    // Follows dips at once and rises slowly, so constant noise stops counting as speech.
    this.noise = Math.min(level, this.noise + (level - this.noise) * (ms / 60_000));
    if (level > Math.max(200, this.noise * 3)) {
      if (!this.speaking) this.voiceMs = 0;
      this.speaking = true;
      this.lastVoiceAt = now;
      this.voiceMs += ms;
    }
    this.chunks.push(pcm);
    this.bytes += pcm.length;
    while (!this.speaking && this.bytes - this.chunks[0].length >= PRE_ROLL_BYTES) {
      this.bytes -= this.chunks.shift()!.length;
    }
  }

  /** The utterance that just ended, empty when it was only a click. Null while there is none. */
  poll(now: number): Buffer | null {
    if (!this.speaking) return null;
    const ended = now - this.lastVoiceAt > END_PAUSE_MS;
    if (!ended && this.bytes < MAX_SEGMENT_BYTES) return null;
    const audio = this.voiceMs >= MIN_VOICE_MS ? this.current() : Buffer.alloc(0);
    this.speaking = !ended;
    this.chunks = [];
    this.bytes = 0;
    return audio;
  }

  current(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

export function toWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16_000, 24);
  header.writeUInt32LE(32_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Whisper always reads 30 s (1500 steps). Reading only what was said is several times faster. */
export function whisperAudioContext(pcmBytes: number): number {
  return Math.min(1500, Math.ceil(pcmBytes / BYTES_PER_MS / 20) + 128);
}

/** Drops sound tags like [Music] and the subtitle credits Whisper makes up on noise. */
export function cleanWhisperText(text: string): string {
  const clean = text
    .replace(/\[[^\]]*\]|\([^)]*\)|♪/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return !hasWords(clean) || /amara\.org/i.test(clean) ? "" : clean;
}

export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

const DEEPGRAM_REGIONAL = ["en-US", "en-GB", "pt-BR", "de-DE", "ko-KR", "multi"];

export function deepgramLanguage(language: string): string {
  if (DEEPGRAM_REGIONAL.includes(language)) return language;
  return language === "es-US" ? "es-419" : language.split("-")[0];
}

/** Joins Deepgram's partial results into utterances. */
export class DeepgramTranscript {
  private done: string[] = [];

  handle(message: any): { text: string; isFinal: boolean } | null {
    if (message.type === "UtteranceEnd") return this.flush();
    if (message.type !== "Results") return null;
    const text: string = message.channel?.alternatives?.[0]?.transcript ?? "";
    if (!message.is_final) {
      return text ? { text: [...this.done, text].join(" "), isFinal: false } : null;
    }
    if (text) this.done.push(text);
    const joined = this.done.join(" ");
    // Someone who never pauses still gets a line now and then.
    if (message.speech_final || message.from_finalize || joined.length > 400) {
      return this.flush();
    }
    return text ? { text: joined, isFinal: false } : null;
  }

  flush(): { text: string; isFinal: boolean } | null {
    const text = this.done.join(" ");
    this.done = [];
    return text ? { text, isFinal: true } : null;
  }
}
