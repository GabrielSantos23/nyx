import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { LLMHelper, type LLMConfig } from "../electron/LLMHelper.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Answers with the body cut in 7-byte pieces, so lines and accents get split. */
function mockFetch(body: string, status = 200) {
  const calls: Array<{ url: string; body: any; headers: any }> = [];
  globalThis.fetch = (async (url: string, init: any) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    const bytes = new TextEncoder().encode(body);
    return new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
          c.close();
        },
      }),
      { status },
    );
  }) as typeof fetch;
  return calls;
}

const helper = (config: Partial<LLMConfig>) =>
  new LLMHelper(() => ({ selectedModel: "", groqKey: "", geminiKey: "", claudeKey: "", ...config }));
const ask = { system: "s", messages: [{ role: "user" as const, content: "hi" }] };

test("Groq stream survives split chunks", async () => {
  const calls = mockFetch(
    'data: {"choices":[{"delta":{"content":"Olá, "}}]}\n\ndata: {"choices":[{"delta":{"content":"você!"}}]}\n\ndata: [DONE]\n\n',
  );
  const chunks: string[] = [];
  const result = await helper({ groqKey: "k" }).ask({ ...ask, onChunk: (c) => chunks.push(c) });
  assert.equal(result.content, "Olá, você!");
  assert.deepEqual(chunks, ["Olá, ", "você!"]);
  assert.equal(calls[0].body.model, "openai/gpt-oss-120b");
});

test("Gemini hides thoughts and keeps the key out of the URL", async () => {
  const calls = mockFetch(
    'data: {"candidates":[{"content":{"parts":[{"text":"hmm","thought":true},{"text":"Yes"}]}}]}\r\n\r\n',
  );
  const result = await helper({ geminiKey: "secret", selectedModel: "gemini" }).ask(ask);
  assert.equal(result.content, "Yes");
  assert.ok(!calls[0].url.includes("secret"));
});

test("Ollama lines are rebuilt and thinking is tagged", async () => {
  mockFetch(
    '{"message":{"thinking":"let me "}}\n{"message":{"thinking":"see"}}\n{"message":{"content":"Four"}}\n{"done":true}',
  );
  const result = await helper({ selectedModel: "ollama-x" }).ask(ask);
  assert.equal(result.content, "<think>let me see</think>Four");
});

test("a local model never falls back to the cloud", async () => {
  const calls = mockFetch('{"error":"model not found"}', 404);
  await assert.rejects(
    helper({ selectedModel: "ollama-x", groqKey: "k", geminiKey: "g" }).ask({
      ...ask,
      image: { mimeType: "image/png", base64: "AAAA" },
    }),
    /Ollama \(404\): model not found/,
  );
  assert.ok(calls.every((c) => c.url.startsWith("http://127.0.0.1:11434")));
});

test("the selected provider also reads the screenshot", async () => {
  const calls = mockFetch('data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n');
  await helper({ selectedModel: "gemini", groqKey: "k", geminiKey: "g" }).ask({
    ...ask,
    image: { mimeType: "image/png", base64: "AAAA" },
  });
  assert.match(calls[0].url, /generativelanguage/);
  assert.equal(calls[0].body.contents[0].parts[1].inlineData.data, "AAAA");
});

test("errors reach the user", async () => {
  mockFetch('{"error":{"message":"Invalid API Key"}}', 401);
  await assert.rejects(helper({ groqKey: "k" }).ask(ask), /Groq \(401\): Invalid API Key/);
  mockFetch("data: [DONE]\n\n");
  await assert.rejects(helper({ groqKey: "k" }).ask(ask), /empty answer/);
  await assert.rejects(helper({}).ask(ask), /No AI model configured/);
});

test("Claude streams with thinking off and accepts a cut history", async () => {
  const calls = mockFetch(
    'event: message_start\ndata: {"type":"message_start","message":{}}\n\n' +
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Olá, "}}\n\n' +
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"você!"}}\n\n' +
      'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\ndata: {"type":"message_stop"}\n\n',
  );
  const claude = helper({ selectedModel: "claude", claudeKey: "k", groqKey: "g" });
  const result = await claude.ask({
    system: "s",
    messages: [
      { role: "assistant", content: "cut" },
      { role: "user", content: "q" },
      { role: "assistant", content: "" },
      { role: "user", content: "see" },
    ],
    image: { mimeType: "image/png", base64: "AAAA" },
  });
  assert.equal(result.content, "Olá, você!");
  assert.equal(result.modelUsed, "claude:claude-haiku-5-5");
  assert.equal(calls[0].headers["x-api-key"], "k");
  const { body } = calls[0];
  assert.deepEqual(body.thinking, { type: "disabled" });
  assert.equal(body.fallbacks, undefined);
  assert.deepEqual(body.messages[0], { role: "user", content: "q" });
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[1].content[0].source.data, "AAAA");

  // Opus rejects `thinking: disabled`.
  await claude.ask({ ...ask, smart: true });
  assert.equal(calls[1].body.model, "claude-opus-5-6");
  assert.equal(calls[1].body.thinking, undefined);
});

test("Claude refusals and stream errors reach the user", async () => {
  const claude = helper({ claudeKey: "k" });
  mockFetch('data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n\n');
  await assert.rejects(claude.ask(ask), /declined/);
  mockFetch('data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n');
  await assert.rejects(claude.ask(ask), /Claude: Overloaded/);
});
