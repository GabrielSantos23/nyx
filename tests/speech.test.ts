import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanWhisperText,
  DeepgramTranscript,
  deepgramLanguage,
  SpeechSegmenter,
  toWav,
  whisperAudioContext,
} from "../electron/audio/speech.ts";

/** 100 ms of a square wave at the given level. */
function pcm(level: number) {
  const b = Buffer.alloc(3200);
  for (let i = 0; i < 1600; i++) b.writeInt16LE(i % 2 ? level : -level, i * 2);
  return b;
}

/** Feeds 100 ms chunks and returns the lengths, in ms, of the utterances found. */
function segments(levels: number[]) {
  const s = new SpeechSegmenter();
  const found: number[] = [];
  levels.forEach((level, i) => {
    const now = i * 100;
    s.push(pcm(level), now);
    const audio = s.poll(now);
    if (audio) found.push(audio.length / 32);
  });
  return found;
}
const times = (n: number, level: number) => Array<number>(n).fill(level);

test("speech is cut at the pause, keeping a little audio before it", () => {
  const found = segments([...times(10, 0), ...times(20, 3000), ...times(5, 0), ...times(10, 3000), ...times(10, 0)]);
  assert.equal(found.length, 1, "a short breath does not cut");
  assert.ok(found[0] >= 3800 && found[0] <= 4700, String(found[0]));
});

test("clicks come out empty and steady noise stops counting", () => {
  assert.deepEqual(segments([...times(5, 0), 3000, ...times(10, 0)]), [0]);
  const s = new SpeechSegmenter();
  let now = 0;
  for (; now < 60_000; now += 100) {
    s.push(pcm(400), now);
    s.poll(now);
  }
  assert.equal(s.speaking, false);
});

test("long speech is cut without losing the rest", () => {
  const found = segments([...times(300, 3000).map((v, i) => (i % 40 ? v : 100)), ...times(10, 0)]);
  assert.equal(found.length, 2);
  assert.ok(found[0] >= 25_000 && found[0] < 25_200);
});

test("the end of speech is seen when silent audio stops arriving", () => {
  const s = new SpeechSegmenter();
  for (let t = 0; t < 1000; t += 100) s.push(pcm(3000), t);
  assert.equal(s.poll(1200), null);
  assert.equal(s.poll(1700)!.length, 32_000);
});

test("Whisper input and output", () => {
  const wav = toWav(pcm(1));
  assert.equal(wav.length, 3244);
  assert.equal(wav.readUInt32LE(40), 3200);
  assert.equal(whisperAudioContext(32_000 * 5), 378);
  assert.equal(whisperAudioContext(32_000 * 60), 1500);
  assert.equal(cleanWhisperText(" [Música] Olá,\n tudo bem? (risos)"), "Olá, tudo bem?");
  assert.equal(cleanWhisperText("♪ ... ♪"), "");
  assert.equal(cleanWhisperText("Legendas pela comunidade Amara.org"), "");
});

test("Deepgram pieces are joined into one line", () => {
  const t = new DeepgramTranscript();
  const result = (transcript: string, flags = {}) => ({
    type: "Results",
    channel: { alternatives: [{ transcript }] },
    ...flags,
  });
  assert.deepEqual(t.handle(result("me fale")), { text: "me fale", isFinal: false });
  t.handle(result("Me fale sobre você", { is_final: true }));
  assert.deepEqual(t.handle(result("e a")), { text: "Me fale sobre você e a", isFinal: false });
  assert.deepEqual(t.handle(result("e a vaga.", { is_final: true, speech_final: true })), {
    text: "Me fale sobre você e a vaga.",
    isFinal: true,
  });
  assert.equal(t.handle({ type: "UtteranceEnd" }), null);
  t.handle(result("Certo.", { is_final: true }));
  assert.deepEqual(t.handle(result("", { is_final: true, from_finalize: true })), {
    text: "Certo.",
    isFinal: true,
  });
  assert.equal(t.handle({ type: "Metadata" }), null);
});

test("Deepgram language codes", () => {
  assert.deepEqual(
    ["pt-BR", "es-ES", "es-US", "fr-FR", "ja-JP", "multi"].map(deepgramLanguage),
    ["pt-BR", "es", "es-419", "fr", "ja", "multi"],
  );
});
