const http = require("http");
const path = require("path");
const fs = require("fs");
const { createRequire } = require("module");

const require2 = createRequire(path.join(__dirname, "package.json"));
const { WebSocketServer } = require2("ws");

const WS_OPEN = 1;

function findCredentials() {
  // 1. User-provided credentials (from Settings UI); the app passes the path
  const saved = process.env.NYX_GOOGLE_CREDENTIALS;
  if (saved && fs.existsSync(saved)) return saved;

  // 2. Dev credentials (gen-lang-client-*.json in the backend folder)
  const dev = fs
    .readdirSync(__dirname)
    .find((name) => /^gen-lang-client-.*\.json$/.test(name));
  return dev ? path.join(__dirname, dev) : null;
}

const CREDENTIALS_PATH = findCredentials();

if (!CREDENTIALS_PATH) {
  console.warn(
    "[Backend] ⚠ No Google Cloud credentials found.\n" +
      "  Speech-to-text will not work until credentials are provided.\n" +
      "  Users can add credentials via Settings > Audio > Speech Provider.",
  );
} else {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = CREDENTIALS_PATH;
  console.log(
    "[Backend] GOOGLE_APPLICATION_CREDENTIALS set to:",
    CREDENTIALS_PATH,
  );
}

let speech;
try {
  speech = require2("@google-cloud/speech");
  console.log("[Backend] @google-cloud/speech loaded OK");
} catch (err) {
  console.warn("[Backend] ⚠ @google-cloud/speech not available:", err.message);
  speech = null;
}

// 0 = any free port. A fixed one clashes with other dev servers.
const PORT = process.env.BACKEND_PORT || 0;

const httpServer = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", service: "nyx-backend" }));
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

const wss = new WebSocketServer({
  server: httpServer,
  // Browsers always send Origin: this keeps web pages from using the user's Google account.
  verifyClient: ({ req }) => !req.headers.origin,
});

wss.on("connection", (ws) => {
  console.log("[Backend] New Electron client connected");

  let sttClient = null;
  let recognizeStream = null;
  let language = "en-US";
  let isActive = true;
  let restartCount = 0;
  let restartTimer = null;
  let streamStartedAt = 0;
  const MAX_RESTARTS = 5;
  // Google closes every stream after 5 minutes. That is normal, only quick failures count.
  const HEALTHY_STREAM_MS = 10000;

  function scheduleRestart() {
    recognizeStream = null;
    if (sttClient) {
      sttClient.close().catch(() => {});
      sttClient = null;
    }
    if (!isActive || restartTimer) return false;
    const healthy = Date.now() - streamStartedAt > HEALTHY_STREAM_MS;
    restartCount = healthy ? 0 : restartCount + 1;
    restartTimer = setTimeout(
      () => {
        restartTimer = null;
        createStream();
      },
      healthy ? 50 : 1500,
    );
    return healthy;
  }

  function startSTTStream(lang) {
    if (!isActive) return;

    if (!speech || !CREDENTIALS_PATH) {
      console.error(
        "[Backend] Cannot start STT: missing speech module or credentials",
      );
      if (ws.readyState === WS_OPEN) {
        ws.send(
          JSON.stringify({
            type: "error",
            fatal: true,
            message:
              "Google Cloud credentials not configured. Please add credentials in Settings > Audio.",
          }),
        );
      }
      return;
    }

    language = lang || "en-US";
    restartCount = 0;
    console.log(`[Backend] Starting Google STT stream (language: ${language})`);
    createStream();
  }

  function createStream() {
    if (!isActive) return;
    if (restartCount >= MAX_RESTARTS) {
      console.error("[Backend] Max STT restarts reached, giving up");
      if (ws.readyState === WS_OPEN) {
        ws.send(
          JSON.stringify({
            type: "error",
            fatal: true,
            message: "Speech recognition keeps failing. Check your Google Cloud credentials.",
          }),
        );
      }
      return;
    }

    try {
      streamStartedAt = Date.now();
      sttClient = new speech.SpeechClient();
      console.log("[Backend] SpeechClient created OK");

      const stream = sttClient
        .streamingRecognize({
          config: {
            encoding: "LINEAR16",
            sampleRateHertz: 16000,
            languageCode: language,
            enableAutomaticPunctuation: true,
            model: "latest_long",
          },
          interimResults: true,
        })
        .on("error", (err) => {
          console.error(
            "[Backend] STT stream error:",
            err.message,
            err.code || "",
          );
          if (!isActive || recognizeStream !== stream) return;
          const healthy = scheduleRestart();
          if (!healthy && ws.readyState === WS_OPEN) {
            ws.send(JSON.stringify({ type: "error", message: err.message }));
          }
        })
        .on("data", (data) => {
          if (data.results[0]?.alternatives[0]) {
            const transcript = {
              type: "transcript",
              text: data.results[0].alternatives[0].transcript,
              isFinal: data.results[0].isFinal,
            };
            if (ws.readyState === WS_OPEN) {
              ws.send(JSON.stringify(transcript));
            }
          }
        })
        .on("end", () => {
          console.log("[Backend] STT stream ended naturally");
          if (isActive && recognizeStream === stream) scheduleRestart();
        });
      recognizeStream = stream;

      if (ws.readyState === WS_OPEN) {
        ws.send(JSON.stringify({ type: "started", language }));
      }
      console.log("[Backend] STT stream created, waiting for audio...");
    } catch (err) {
      console.error("[Backend] Failed to create STT stream:", err.stack || err);
      if (ws.readyState === WS_OPEN) {
        ws.send(JSON.stringify({ type: "error", message: err.message }));
      }
    }
  }

  function stopSTTStream() {
    isActive = false;
    clearTimeout(restartTimer);
    restartTimer = null;
    if (recognizeStream) {
      try {
        recognizeStream.end();
      } catch (e) {
        console.error("[Backend] Error ending stream:", e);
      }
      recognizeStream = null;
    }
    if (sttClient) {
      try {
        sttClient.close().catch(() => {});
      } catch (e) {}
      sttClient = null;
    }
    console.log("[Backend] STT stream stopped");
    if (ws.readyState === WS_OPEN) {
      ws.send(JSON.stringify({ type: "stopped" }));
    }
  }

  ws.on("message", (data, isBinary) => {
    if (isBinary) {
      if (
        recognizeStream &&
        !recognizeStream.destroyed &&
        recognizeStream.writable
      ) {
        try {
          recognizeStream.write(data);
        } catch (e) {
          console.error("[Backend] Error writing audio to STT:", e);
        }
      }
      return;
    }

    try {
      const msg = JSON.parse(data.toString());
      console.log("[Backend] Received control message:", msg.type);
      switch (msg.type) {
        case "start":
          isActive = true;
          startSTTStream(msg.language || "en-US");
          break;
        case "stop":
          stopSTTStream();
          break;
        default:
          console.warn("[Backend] Unknown message type:", msg.type);
      }
    } catch (e) {
      console.error("[Backend] Failed to parse message:", e);
    }
  });

  ws.on("close", () => {
    console.log("[Backend] Electron client disconnected");
    stopSTTStream();
    sttClient = null;
  });

  ws.on("error", (err) => {
    console.error("[Backend] WebSocket error:", err);
  });
});

httpServer.listen(PORT, "127.0.0.1", () => {
  const { port } = httpServer.address();
  console.log(`[Backend] ✅ Nyx backend running on ws://127.0.0.1:${port}`);
  process.send?.({ port });
  if (CREDENTIALS_PATH) {
    console.log(
      `[Backend] 🔐 Using credentials: ${path.basename(CREDENTIALS_PATH)}`,
    );
  } else {
    console.log(
      `[Backend] ⚠ No credentials loaded — STT will not work until configured.`,
    );
  }
});

process.on("SIGTERM", () => {
  console.log("[Backend] Shutting down...");
  wss.close();
  httpServer.close();
  process.exit(0);
});

process.on("SIGINT", () => {
  console.log("[Backend] Shutting down...");
  wss.close();
  httpServer.close();
  process.exit(0);
});

// Do not outlive the app if it crashes.
process.on("disconnect", () => process.exit(0));
