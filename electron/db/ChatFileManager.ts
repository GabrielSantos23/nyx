import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { screenshotHelper } from "../ScreenshotHelper";
import { writeJsonFile } from "../store";
import type { TranscriptLine } from "../sessionText";

export interface ChatSummary {
  overview: string;
  followUpEmail?: string;
  actionItems: string[];
  keyPoints: string[];
  generatedAt: number;
}

export interface ChatFile {
  id: string;
  title: string;
  createdAt: number;
  messages: ChatMessage[];
  transcript?: TranscriptLine[];
  /** Time spent listening, in ms. */
  duration?: number;
  summary?: ChatSummary;
  titleGenerated?: boolean;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  modelUsed?: string;
  images?: string[];
  thinking?: string;
}

export class ChatFileManager {
  private chatsDir: string;

  constructor() {
    this.chatsDir = path.join(app.getPath("userData"), "chats");
    this.ensureDir();
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.chatsDir)) {
      fs.mkdirSync(this.chatsDir, { recursive: true });
    }
  }

  public appendMessage(chatId: string, message: ChatMessage): boolean {
    const chat = this.getChatById(chatId);
    if (!chat) return false;

    chat.messages.push(message);
    delete chat.summary;
    this.write(chat);
    return true;
  }

  public createChat(firstMessage: ChatMessage): string | null {
    if (!firstMessage.content.trim()) return null;

    const id = this.newId();
    const title = this.generateTitle([firstMessage]);

    const chat: ChatFile = {
      id,
      title,
      createdAt: Date.now(),
      messages: [firstMessage],
    };

    this.write(chat);
    return id;
  }

  public getAllChats(): ChatFile[] {
    this.ensureDir();
    const files = fs.readdirSync(this.chatsDir);
    const chats: ChatFile[] = [];

    for (const file of files) {
      if (file.endsWith(".json")) {
        try {
          const content = fs.readFileSync(
            path.join(this.chatsDir, file),
            "utf-8",
          );
          const chat = JSON.parse(content) as ChatFile;
          chats.push(chat);
        } catch (e) {
          console.error(`Failed to read chat file ${file}`, e);
        }
      }
    }

    return chats.sort((a, b) => b.createdAt - a.createdAt);
  }

  public getChatById(id: string): ChatFile | null {
    const filePath = this.getChatPath(id);
    if (!fs.existsSync(filePath)) return null;

    try {
      const content = fs.readFileSync(filePath, "utf-8");
      return JSON.parse(content) as ChatFile;
    } catch (e) {
      console.error(`Failed to read chat ${id}`, e);
      return null;
    }
  }

  public deleteChat(id: string): boolean {
    const filePath = this.getChatPath(id);
    if (!fs.existsSync(filePath)) return false;

    try {
      const images = this.getChatById(id)?.messages.flatMap((m) => m.images ?? []);
      for (const image of images ?? []) screenshotHelper.deleteScreenshot(image);
      fs.unlinkSync(filePath);
      return true;
    } catch (e) {
      console.error(`Failed to delete chat ${id}`, e);
      return false;
    }
  }

  public createSession(line: TranscriptLine): string {
    const id = this.newId();
    this.write({
      id,
      title: `Session ${new Date().toLocaleString([], { dateStyle: "short", timeStyle: "short" })}`,
      createdAt: Date.now(),
      messages: [],
      transcript: [line],
    });
    return id;
  }

  public saveTranscript(id: string, transcript: TranscriptLine[]): boolean {
    const chat = this.getChatById(id);
    if (!chat) return false;
    chat.transcript = transcript;
    // Notes written before this line are out of date.
    delete chat.summary;
    this.write(chat);
    return true;
  }

  public addDuration(id: string, ms: number): void {
    const chat = this.getChatById(id);
    if (!chat) return;
    chat.duration = (chat.duration ?? 0) + ms;
    this.write(chat);
  }

  public updateSummary(id: string, summary: ChatSummary): boolean {
    const chat = this.getChatById(id);
    if (!chat) return false;

    chat.summary = summary;

    this.write(chat);
    return true;
  }

  public updateTitle(id: string, title: string): boolean {
    const chat = this.getChatById(id);
    if (!chat) return false;

    chat.title = title;
    chat.titleGenerated = true;

    this.write(chat);
    return true;
  }

  private newId(): string {
    let id = Date.now();
    while (fs.existsSync(path.join(this.chatsDir, `${id}.json`))) id++;
    return id.toString();
  }

  private write(chat: ChatFile): void {
    writeJsonFile(this.getChatPath(chat.id), chat);
  }

  private getChatPath(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new Error(`Invalid chat id: ${id}`);
    return path.join(this.chatsDir, `${id}.json`);
  }

  private generateTitle(messages: ChatMessage[]): string {
    const firstUserMessage = messages.find((m) => m.role === "user");
    if (firstUserMessage) {
      const content = firstUserMessage.content;
      return content.length > 50 ? content.substring(0, 50) + "..." : content;
    }
    return "New Chat";
  }
}

export const chatFileManager = new ChatFileManager();
