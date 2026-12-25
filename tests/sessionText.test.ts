import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addLine,
  buildHistoryContext,
  chatToText,
  extractQuestions,
  formatTranscript,
  parseJsonObject,
  pendingSpeech,
  type TranscriptLine,
} from "../electron/sessionText.ts";
import { toAccelerator } from "../src/lib/keys.ts";

const line = (speaker: "me" | "them", text: string, timestamp = 0): TranscriptLine => ({
  speaker,
  text,
  timestamp,
});

test("speaker echo keeps the system audio copy, in either order", () => {
  const them = line("them", "Can you send the proposal today?", 1000);
  const echo = line("me", "can you send the proposal today", 1500);
  assert.deepEqual(addLine([them], echo), [them]);
  assert.deepEqual(addLine([echo], { ...them, timestamp: 2000 }), [
    { ...them, timestamp: 1500 },
  ]);
});

test("short replies and later repeats are not echo", () => {
  assert.equal(addLine([line("them", "Yes.")], line("me", "Yes.", 100)).length, 2);
  assert.equal(
    addLine(
      [line("them", "We ship on Friday then")],
      line("me", "We ship on Friday then", 60_000),
    ).length,
    2,
  );
});

test("transcript keeps the newest lines that fit", () => {
  const lines = [line("me", "old old old"), line("them", "new")];
  assert.equal(formatTranscript(lines, 12), "Them: new");
  assert.equal(formatTranscript(lines), "Me: old old old\nThem: new");
});

test("questions come from the other side, newest first", () => {
  const lines = [
    line("them", "Hi. What does it cost per seat? And how long is setup?"),
    line("me", "Do you have a budget in mind?"),
    line("them", "Really? Quando vocês podem começar?"),
  ];
  assert.deepEqual(extractQuestions(lines), [
    "Quando vocês podem começar?",
    "And how long is setup?",
    "What does it cost per seat?",
  ]);
  assert.deepEqual(extractQuestions([line("me", "Where did we stop yesterday?")]), [
    "Where did we stop yesterday?",
  ]);
});

test("auto answer takes only new speech from the other side", () => {
  const lines = [
    line("them", "Welcome."),
    line("me", "Thanks."),
    line("them", "Tell me about yourself."),
    line("me", "echo of the next line"),
  ];
  assert.deepEqual(pendingSpeech(lines, 1, "them"), { text: "Tell me about yourself.", next: 3 });
  assert.deepEqual(pendingSpeech(lines, 3, "them"), { text: "", next: 3 });
  lines[3] = line("them", "Why this company?");
  assert.equal(pendingSpeech(lines, 3, "them").text, "Why this company?");
});

test("history context opens the matching session and respects the limit", () => {
  const chats = Array.from({ length: 60 }, (_, i) => ({
    id: String(i),
    title: `Session ${i}`,
    createdAt: i * 86_400_000,
    messages: [],
    transcript: [line("them", i === 3 ? "The Acme contract is 40 seats" : "filler ".repeat(500))],
  }));
  const context = buildHistoryContext(chats, "How many seats in the Acme contract?", 8000);
  assert.match(context, /The Acme contract is 40 seats/);
  assert.ok(context.length < 8200, String(context.length));
  assert.equal(buildHistoryContext([], "anything").startsWith("RECENT"), true);
});

test("export keeps the whole session", () => {
  const text = chatToText(
    { id: "1", title: "T", createdAt: 0, messages: [{ role: "user", content: "Recap" }], transcript: [line("me", "hello")] },
    Infinity,
  );
  assert.match(text, /Me: hello[\s\S]*\[User\]: Recap/);
});

test("JSON is found inside fences and prose", () => {
  assert.deepEqual(parseJsonObject('Sure!\n```json\n{"a":[1]}\n```'), { a: [1] });
  assert.equal(parseJsonObject("no json"), null);
  assert.equal(parseJsonObject("{broken}"), null);
});

test("shortcuts need a modifier", () => {
  const press = (code: string, mods = {}) =>
    toAccelerator({ code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
  assert.equal(press("KeyK", { ctrlKey: true, shiftKey: true }), "CommandOrControl+Shift+K");
  assert.equal(press("KeyK", { shiftKey: true }), null);
  assert.equal(press("ControlLeft", { ctrlKey: true }), null);
  assert.equal(press("F9"), "F9");
});
