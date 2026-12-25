import assert from "node:assert/strict";
import { test } from "node:test";
import { planMessage, readPlanLine } from "../electron/claudePlan.ts";
import { LLMHelper } from "../electron/LLMHelper.ts";

test("history and screenshot fit in one plan message", () => {
  const { message } = JSON.parse(
    planMessage({
      system: "s",
      messages: [
        { role: "user", content: "a" },
        { role: "assistant", content: "b" },
        { role: "user", content: "c" },
      ],
      image: { mimeType: "image/png", base64: "AAAA" },
    }),
  );
  assert.equal(message.content[0].source.data, "AAAA");
  assert.match(message.content[1].text, /^<instructions>\ns\n[\s\S]*User: a\n\nYou: b[\s\S]*c$/);
});

test("plan output gives text, and errors such as a missing login", () => {
  const delta = { type: "text_delta", text: "Olá" };
  assert.equal(readPlanLine(JSON.stringify({ type: "stream_event", event: { delta } })).text, "Olá");
  assert.deepEqual(readPlanLine('{"type":"system"}'), {});
  assert.ok(readPlanLine('{"type":"result","is_error":false}').done);
  assert.throws(
    () => readPlanLine('{"type":"result","is_error":true,"result":"Not logged in"}'),
    /Not logged in/,
  );
});

test("the plan never falls back to a paid key", async () => {
  const config = { selectedModel: "claude-plan", groqKey: "g", geminiKey: "g", claudeKey: "c" };
  const helper = new LLMHelper(() => config, async () => {
    throw new Error("Not logged in");
  });
  await assert.rejects(
    helper.ask({ system: "s", messages: [{ role: "user", content: "hi" }] }),
    /Not logged in/,
  );
});
