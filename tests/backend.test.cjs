const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const WebSocket = require("ws");

// Replaces the Google client: ends the stream on every "x", answers any other audio.
const STUB = `
const Module = require("module");
const { Writable } = require("stream");
const load = Module._load;
Module._load = function (id, ...rest) {
  if (id !== "@google-cloud/speech") return load.call(this, id, ...rest);
  return { SpeechClient: class {
    async close() {}
    streamingRecognize() {
      const s = new Writable({ write(chunk, _e, cb) {
        if (String(chunk) === "x") s.emit("error", new Error("Exceeded maximum duration"));
        else s.emit("data", { results: [{ isFinal: true, alternatives: [{ transcript: String(chunk) }] }] });
        cb();
      }});
      return s;
    }
  }};
};
const now = Date.now; let skew = 0;
Date.now = () => now() + skew;
process.on("message", (ms) => (skew += ms));
`;

function startBackend(t, credentials = "{}") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-"));
  fs.writeFileSync(path.join(dir, "stub.cjs"), STUB);
  if (credentials) fs.writeFileSync(path.join(dir, "key.json"), credentials);
  const child = fork(path.join(__dirname, "../backend/server.js"), {
    silent: true,
    execArgv: ["--require", path.join(dir, "stub.cjs")],
    env: { ...process.env, NYX_GOOGLE_CREDENTIALS: path.join(dir, "key.json") },
  });
  t.after(() => {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return new Promise((resolve) =>
    child.once("message", ({ port }) => resolve({ child, port })),
  );
}

function connect(port, options) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, options);
  const seen = [];
  const waiting = [];
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw);
    seen.push(msg);
    waiting.splice(0).forEach((check) => check());
  });
  ws.until = (match) =>
    new Promise((resolve) => {
      const check = () => {
        const found = seen.find(match);
        if (found) resolve(found);
        else waiting.push(check);
      };
      check();
    });
  ws.seen = seen;
  return ws;
}

test("transcription outlives many 5-minute Google streams", async (t) => {
  const { child, port } = await startBackend(t);
  const ws = connect(port);
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "start", language: "en-US" }));
  await ws.until((m) => m.type === "started");
  for (let i = 1; i <= 8; i++) {
    child.send(300_000);
    await new Promise((r) => setTimeout(r, 30));
    ws.send(Buffer.from("x"));
    const started = () => ws.seen.filter((m) => m.type === "started").length;
    await ws.until(() => started() === i + 1);
  }
  ws.send(Buffer.from("still here"));
  await ws.until((m) => m.text === "still here");
  assert.equal(ws.seen.filter((m) => m.type === "error").length, 0);
  ws.close();
});

test("missing credentials are reported as fatal", async (t) => {
  const { port } = await startBackend(t, null);
  const ws = connect(port);
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "start" }));
  assert.equal((await ws.until((m) => m.type === "error")).fatal, true);
  ws.close();
});

test("web pages cannot connect", async (t) => {
  const { port } = await startBackend(t);
  const ws = connect(port, { origin: "https://evil.example" });
  const error = await new Promise((r) => ws.on("error", r));
  assert.match(error.message, /401/);
});
