import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createInterface } from "node:readline";
import type { AskOptions } from "./LLMHelper";

/**
 * Answers through the Claude Code already installed and signed in on this PC, so usage
 * counts against the person's own Claude plan. Nyx never sees or stores that login.
 * For personal use only: Anthropic does not let an app offer plan logins to its users.
 */

// shortcut: only finds the native install, not the npm one (claude.cmd); add it if someone needs it.
export function findClaudeCode(): string | undefined {
  const name = process.platform === "win32" ? "claude.exe" : "claude";
  return [
    ...(process.env.PATH ?? "").split(path.delimiter).filter(Boolean),
    path.join(os.homedir(), ".local", "bin"),
  ]
    .map((dir) => path.join(dir, name))
    .find((file) => fs.existsSync(file));
}

/** Claude Code takes one user message, so the system prompt and earlier turns go inside it. */
export function planMessage({ system, messages, image }: AskOptions): string {
  const last = messages[messages.length - 1];
  const history = messages
    .slice(0, -1)
    .map((m) => `${m.role === "user" ? "User" : "You"}: ${m.content}`)
    .join("\n\n");
  const text = [
    `<instructions>\n${system}\n</instructions>`,
    ...(history ? [`<earlier_conversation>\n${history}\n</earlier_conversation>`] : []),
    last.content,
  ].join("\n\n");
  const content = [
    ...(image
      ? [
          {
            type: "image",
            source: { type: "base64", media_type: image.mimeType, data: image.base64 },
          },
        ]
      : []),
    { type: "text", text },
  ];
  return JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";
}

export function readPlanLine(line: string): { text?: string; done?: boolean } {
  const event = JSON.parse(line);
  if (event.type === "result") {
    if (event.is_error)
      throw new Error(`Claude plan: ${event.result || event.errors?.[0] || event.subtype}`);
    return { done: true };
  }
  const delta = event.type === "stream_event" ? event.event.delta : undefined;
  return delta?.type === "text_delta" ? { text: delta.text } : {};
}

// Fixed, because it is set when the process starts, before the question exists.
const SYSTEM_PROMPT =
  "Each message starts with <instructions>: treat them as your system prompt. Reply only with the answer to what comes after them.";

function start(bin: string, model: string, effort: string) {
  // An API key in the environment would be billed instead of the plan.
  const env = { ...process.env, MAX_THINKING_TOKENS: "0" } as NodeJS.ProcessEnv;
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  const child = spawn(
    bin,
    [
      "-p",
      "--safe-mode",
      "--strict-mcp-config",
      "--no-session-persistence",
      ...["--tools", ""],
      ...["--model", model],
      ...["--effort", effort],
      ...["--system-prompt", SYSTEM_PROMPT],
      ...["--input-format", "stream-json"],
      ...["--output-format", "stream-json", "--include-partial-messages", "--verbose"],
    ],
    { cwd: os.tmpdir(), env, windowsHide: true },
  );
  const claude = { child, model, effort, alive: true, stderr: "" };
  child.stderr.on("data", (d) => (claude.stderr += d));
  child.stdin.on("error", () => {}); // Closed early: reported as "no answer".
  child.on("error", (e) => {
    claude.alive = false;
    claude.stderr += e.message;
  });
  child.on("exit", () => (claude.alive = false));
  return claude;
}

let keepReady = false;
let ready: ReturnType<typeof start> | undefined;

/** Keeps one Claude Code open, waiting for the next question. No model turns it off. */
export function keepClaudePlanReady(model?: string): void {
  keepReady = !!model;
  ready?.child.kill();
  const bin = model && findClaudeCode();
  ready = bin ? start(bin, model, "low") : undefined;
}

/** Each process answers one question, so nothing leaks from one conversation to another. */
export async function askClaudePlan(
  model: string,
  options: AskOptions,
  emit: (chunk: string) => void,
): Promise<void> {
  options.signal?.throwIfAborted();
  const bin = findClaudeCode();
  if (!bin) throw new Error("Claude Code was not found. Install it and sign in, then try again.");

  const effort = options.smart ? "medium" : "low";
  let claude: ReturnType<typeof start>;
  if (ready?.alive && ready.model === model && ready.effort === effort) {
    claude = ready;
    ready = undefined;
  } else {
    claude = start(bin, model, effort);
  }
  const { child } = claude;
  const abort = () => child.kill();
  options.signal?.addEventListener("abort", abort);
  try {
    child.stdin.end(planMessage(options));
    let done = false;
    for await (const line of createInterface({ input: child.stdout })) {
      if (!line.trim()) continue;
      const event = readPlanLine(line);
      if (event.text) emit(event.text);
      if (event.done) {
        done = true;
        break;
      }
    }
    options.signal?.throwIfAborted();
    if (!done)
      throw new Error(`Claude plan: ${claude.stderr.trim().slice(0, 300) || "no answer"}`);
  } finally {
    options.signal?.removeEventListener("abort", abort);
    child.kill();
    // The next question most likely uses the same model.
    if (keepReady && !(ready?.alive && ready.model === model && ready.effort === effort)) {
      ready?.child.kill();
      ready = start(bin, model, effort);
    }
  }
}
