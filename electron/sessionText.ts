// Pure helpers over transcripts and saved chats. No imports, so the renderer and the tests can load it too.

export type Speaker = "me" | "them";

export interface TranscriptLine {
  speaker: Speaker;
  text: string;
  timestamp: number;
}

interface ChatLike {
  id: string;
  title: string;
  createdAt: number;
  messages: Array<{ role: string; content: string }>;
  transcript?: TranscriptLine[];
  summary?: { overview: string; keyPoints: string[]; actionItems: string[] };
}

const ECHO_WINDOW_MS = 12_000;

const words = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function isSameSpeech(a: string, b: string): boolean {
  const wa = words(a);
  const wb = new Set(words(b));
  if (wa.length < 3 || wb.size < 3) return false;
  const shared = wa.filter((w) => wb.has(w)).length;
  return shared / Math.max(wa.length, wb.size) >= 0.75;
}

/**
 * Adds a line. Without headphones the mic also hears the speakers, so the same
 * sentence arrives twice: the copy from the system audio ("them") wins.
 */
export function addLine(
  lines: TranscriptLine[],
  line: TranscriptLine,
): TranscriptLine[] {
  let echo = lines.length - 1;
  while (
    echo >= 0 &&
    !(
      lines[echo].speaker !== line.speaker &&
      line.timestamp - lines[echo].timestamp < ECHO_WINDOW_MS &&
      isSameSpeech(lines[echo].text, line.text)
    )
  ) {
    echo--;
  }
  if (echo === -1) return [...lines, line];
  if (line.speaker === "me") return lines;
  return lines.map((l, i) => (i === echo ? { ...line, timestamp: l.timestamp } : l));
}

/** Newest lines that fit in maxChars, oldest first. */
export function formatTranscript(
  lines: TranscriptLine[],
  maxChars = Infinity,
): string {
  const out: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const text = `${lines[i].speaker === "me" ? "Me" : "Them"}: ${lines[i].text}`;
    size += text.length + 1;
    if (size > maxChars && out.length > 0) break;
    out.unshift(text);
  }
  return out.join("\n");
}

/**
 * Last few questions heard, newest first. Questions from the other side when there are any.
 * shortcut: needs the "?" from automatic punctuation, use the model if a language lacks it.
 */
export function extractQuestions(lines: TranscriptLine[], max = 3): string[] {
  const recent = lines.slice(-15);
  const them = recent.filter((l) => l.speaker === "them");
  const found: string[] = [];
  for (const line of (them.length ? them : recent).reverse()) {
    const questions = line.text.match(/[^.!?]+\?/g) ?? [];
    for (const raw of questions.reverse()) {
      const question = raw.trim();
      if (words(question).length >= 3 && !found.includes(question)) {
        found.push(question);
      }
    }
  }
  return found.slice(0, max);
}

/** What `speaker` said since line `from`, and the line to continue from after answering it. */
export function pendingSpeech(
  lines: TranscriptLine[],
  from: number,
  speaker: Speaker,
): { text: string; next: number } {
  let next = from;
  const said: string[] = [];
  lines.forEach((line, i) => {
    if (i < from || line.speaker !== speaker) return;
    said.push(line.text);
    // Stops at the last line used: a mic echo after it may still turn into a "them" line.
    next = i + 1;
  });
  return { text: said.join(" "), next };
}

export function chatToText(chat: ChatLike, maxChars: number): string {
  const head = [
    `SESSION: ${chat.title}`,
    `DATE: ${new Date(chat.createdAt).toLocaleString()}`,
  ];
  if (chat.summary?.overview) {
    head.push(
      `NOTES: ${chat.summary.overview}`,
      ...chat.summary.keyPoints.map((p) => `- ${p}`),
      ...chat.summary.actionItems.map((a) => `- [next step] ${a}`),
    );
  }
  const header = head.join("\n");
  const room = Math.max(0, maxChars - header.length);
  const transcript = chat.transcript?.length
    ? `\nTRANSCRIPT:\n${formatTranscript(chat.transcript, room * 0.7)}`
    : "";
  const messages = chat.messages
    .map((m) => `[${m.role === "user" ? "User" : "AI"}]: ${m.content}`)
    .join("\n");
  const qa = messages
    ? `\nQUESTIONS ASKED TO THE AI:\n${messages.slice(-Math.max(0, room - transcript.length))}`
    : "";
  return (header + transcript + qa).slice(0, maxChars);
}

/** Context for a question over every saved session: the best matches in depth, the rest as a list. */
export function buildHistoryContext(
  chats: ChatLike[],
  question: string,
  maxChars = 24_000,
): string {
  const terms = [...new Set(words(question).filter((w) => w.length > 3))];
  const scored = chats
    .map((chat) => {
      const text = words(chatToText(chat, 200_000));
      const title = words(chat.title);
      const score = terms.reduce(
        (sum, t) =>
          sum + (text.includes(t) ? 1 : 0) + (title.includes(t) ? 2 : 0),
        0,
      );
      return { chat, score };
    })
    .sort((a, b) => b.score - a.score || b.chat.createdAt - a.chat.createdAt);

  const top = scored.slice(0, 4).map((s) => s.chat);
  const list = [...chats]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 40)
    .map((c) => `- ${new Date(c.createdAt).toLocaleDateString()}: ${c.title}`)
    .join("\n");
  const room = maxChars - list.length;
  return [
    `RECENT SESSIONS:\n${list}`,
    ...top.map((c) => chatToText(c, Math.floor(room / top.length))),
  ].join("\n\n");
}

/** Model replies wrap JSON in fences or prose; returns null when there is no object. */
export function parseJsonObject(raw: string): Record<string, any> | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}
