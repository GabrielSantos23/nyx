import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { X } from "lucide-react";
import { ChatFile, ChatMessage } from "@/components/types";
import type { AskAction } from "../../../electron/prompts";
import { parseThinking } from "../../../electron/parseThinking";
import {
  extractQuestions,
  pendingSpeech,
  Speaker,
  TranscriptLine,
} from "../../../electron/sessionText";
import TopPill from "./TopPill";
import ChatHistory from "./ChatHistory";
import TranscriptPanel from "./TranscriptPanel";
import OverlayControls, { Insights, QuickActions } from "./OverlayControls";
import SettingsMenu from "./SettingsMenu";

interface Question {
  content: string;
  action?: AskAction;
  imagePath?: string;
  imageOptional?: boolean;
}

interface Notice {
  text: string;
  isError?: boolean;
  chatId?: string;
}

const electron = window.electronAPI;

// Speech arrives in pieces: a pause this long means the other person finished.
const AUTO_ANSWER_PAUSE_MS = 1500;
// Longer while a sentence is still open, in case its end never arrives.
const OPEN_SENTENCE_MS = 5000;

export default function Overlay() {
  const contentRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const settingsDropdownRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);

  const [isExpanded, setIsExpanded] = useState(true);
  const [isDetectable, setIsDetectable] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isTranscriptOpen, setIsTranscriptOpen] = useState(false);
  const [isSmart, setIsSmart] = useState(
    () => localStorage.getItem("nyx_smart_mode") === "true",
  );
  const [isAutoAnswer, setIsAutoAnswer] = useState(
    () => localStorage.getItem("nyx_auto_answer") === "true",
  );
  // With the microphone alone, everyone in the room is on the same track.
  const [otherSide, setOtherSide] = useState<Speaker>("them");
  // The first line that auto answer has not replied to.
  const answeredRef = useRef(0);
  const [keybinds, setKeybinds] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Notice | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [interim, setInterim] = useState<Partial<Record<Speaker, string>>>({});
  const [dismissed, setDismissed] = useState<string[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [expandedThinking, setExpandedThinking] = useState<
    Record<number, boolean>
  >({});
  const [inputValue, setInputValue] = useState("");
  const [screenshot, setScreenshot] = useState<NyxScreenshot | null>(null);

  const [queue, setQueue] = useState<Question[]>([]);
  const [requestId, setRequestId] = useState<string | null>(null);
  const requestIdRef = useRef<string | null>(null);
  // True once the current chat's session has ended: the next start opens a new one.
  const sessionEndedRef = useRef(false);
  // The first line that is still sent as context after "New chat".
  const [contextStart, setContextStart] = useState(0);

  const isProcessing = requestId !== null;

  // ─── Questions ─────────────────────────────────────────────────────────────

  const enqueue = useCallback((question: Question) => {
    setNotice(null);
    setIsExpanded(true);
    setQueue((prev) => [...prev, question]);
  }, []);

  const ask = useCallback(
    async (question: Question) => {
      const id = crypto.randomUUID();
      requestIdRef.current = id;
      setRequestId(id);
      const history = messagesRef.current
        .filter((m) => m.content && !m.isError)
        .map((m) => ({ role: m.role, content: m.content }));
      const timestamp = Date.now();
      setMessages((prev) => [
        ...prev,
        {
          role: "user",
          content: question.content,
          timestamp,
          images: question.imagePath ? [question.imagePath] : undefined,
        },
        { role: "assistant", content: "", timestamp, isStreaming: true },
      ]);

      const result = await electron.ask({
        id,
        ...question,
        smart: isSmart,
        history,
      });
      // A reset or another chat took over while this one was running.
      if (requestIdRef.current !== id) return;
      requestIdRef.current = null;
      setRequestId(null);
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        const done = { ...last, isStreaming: false, modelUsed: result.modelUsed };
        if (!result.success) {
          done.isError = true;
          done.content = [last.content, `Error: ${result.error}`]
            .filter(Boolean)
            .join("\n\n");
        }
        // Stopped before the first word.
        return done.content
          ? [...prev.slice(0, -1), done]
          : prev.slice(0, -1);
      });
    },
    [isSmart],
  );

  useEffect(() => {
    if (requestId || queue.length === 0) return;
    setQueue((prev) => prev.slice(1));
    void ask(queue[0]);
  }, [requestId, queue, ask]);

  useEffect(
    () =>
      electron.onStreamToken(({ id, chunk }) => {
        if (id !== requestIdRef.current) return;
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (!last?.isStreaming) return prev;
          const rawContent = (last.rawContent ?? "") + chunk;
          return [
            ...prev.slice(0, -1),
            { ...last, rawContent, ...parseThinking(rawContent) },
          ];
        });
      }),
    [],
  );

  const resetChat = useCallback((next: ChatMessage[] = []) => {
    void electron.abortAI();
    requestIdRef.current = null;
    setRequestId(null);
    setQueue([]);
    setMessages(next);
    setExpandedThinking({});
    setInputValue("");
    setScreenshot(null);
    setNotice(null);
  }, []);

  const handleNewChat = useCallback(() => {
    resetChat();
    void electron.clearContext();
    if (isListening) {
      setContextStart(transcript.length);
    } else {
      setTranscript([]);
      setContextStart(0);
      sessionEndedRef.current = false;
    }
  }, [isListening, transcript.length, resetChat]);

  const handleSubmit = useCallback(() => {
    const content = inputValue.trim();
    if (!content && !screenshot) return;
    enqueue({
      content: content || "What is on my screen?",
      imagePath: screenshot?.path,
    });
    setInputValue("");
    setScreenshot(null);
  }, [inputValue, screenshot, enqueue]);

  /** Ctrl+Enter: send what is typed, or read the screen and the conversation. */
  const handleAssist = useCallback(async () => {
    if (inputValue.trim() || screenshot) return handleSubmit();
    if (requestIdRef.current) return;
    const shot = await electron.takeScreenshot();
    const hasContext = transcript.length > contextStart;
    if (!shot.path && !hasContext) {
      setNotice({ text: shot.error ?? "Could not read the screen", isError: true });
      return;
    }
    enqueue({
      content: "Help me with this",
      action: "assist",
      imagePath: shot.path,
      imageOptional: hasContext,
    });
  }, [inputValue, screenshot, handleSubmit, enqueue, transcript.length, contextStart]);

  const handleQuickAction = (action: AskAction, label: string) => {
    if (transcript.length <= contextStart && messages.length === 0 && !screenshot) {
      setNotice({
        text: isListening
          ? "Nothing was said yet. Try again in a moment."
          : "Start a session first, so Nyx has a conversation to work with.",
      });
      return;
    }
    enqueue({ content: label, action, imagePath: screenshot?.path });
    setScreenshot(null);
  };

  const questions = useMemo(
    () =>
      isListening && !isAutoAnswer
        ? extractQuestions(transcript.slice(contextStart), 5)
            .filter((q) => !dismissed.includes(q))
            .slice(0, 3)
        : [],
    [isListening, isAutoAnswer, transcript, contextStart, dismissed],
  );

  // While an answer is being written, new speech waits and is answered together.
  useEffect(() => {
    if (!isAutoAnswer || !isListening || isProcessing || queue.length) return;
    const timer = setTimeout(() => {
      const { text, next } = pendingSpeech(transcript, answeredRef.current, otherSide);
      if (!text) return;
      answeredRef.current = next;
      enqueue({ content: text, action: "reply" });
    }, interim[otherSide] ? OPEN_SENTENCE_MS : AUTO_ANSWER_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [
    isAutoAnswer,
    isListening,
    isProcessing,
    queue.length,
    transcript,
    interim[otherSide],
    otherSide,
    enqueue,
  ]);

  useEffect(() => {
    if (!isListening) return;
    electron.getSTTProvider().then((p) => setOtherSide(p === "web" ? "me" : "them"));
  }, [isListening]);

  // ─── Session ───────────────────────────────────────────────────────────────

  const toggleListening = async () => {
    if (isListening) {
      await electron.stopMeeting();
      return;
    }
    const result = await electron.startMeeting(!sessionEndedRef.current);
    if (!result.success) setNotice({ text: result.error!, isError: true });
  };

  useEffect(
    () =>
      electron.onAssistUpdate((data) => {
        switch (data.type) {
          case "transcription":
            setTranscript(data.transcript);
            setInterim((prev) => ({ ...prev, [data.speaker]: "" }));
            break;
          case "interim":
            setInterim((prev) => ({ ...prev, [data.speaker]: data.text }));
            break;
          case "meeting_started":
            // A new session, not one being resumed.
            if (!data.chatId) resetChat();
            sessionEndedRef.current = false;
            setIsListening(true);
            setIsExpanded(true);
            setStartedAt(data.startedAt);
            setTranscript(data.transcript);
            answeredRef.current = data.transcript.length;
            setContextStart(0);
            setDismissed([]);
            setNotice(null);
            break;
          case "meeting_stopped":
            setIsListening(false);
            setInterim({});
            sessionEndedRef.current = true;
            setNotice((prev) =>
              data.chatId
                ? { text: "Session saved. Nyx is writing the notes.", chatId: data.chatId }
                : prev?.isError
                  ? prev
                  : { text: "Session ended. Nothing was said, so nothing was saved." },
            );
            break;
          case "chat_updated":
            setNotice((prev) =>
              prev?.chatId === data.chatId
                ? { text: "Session saved.", chatId: data.chatId }
                : prev,
            );
            break;
          case "error":
            setIsExpanded(true);
            setNotice({ text: data.message, isError: true });
            break;
          case "load_chat": {
            const chat: ChatFile = data.chat;
            resetChat(chat.messages);
            setTranscript(chat.transcript ?? []);
            setContextStart(0);
            setIsExpanded(true);
            sessionEndedRef.current = false;
            break;
          }
          case "chat_deleted":
            electron.getSessionState().then((state) => {
              if (!state.chatId) {
                resetChat();
                setTranscript([]);
                setContextStart(0);
              }
            });
            break;
        }
      }),
    [resetChat],
  );

  useEffect(() => {
    electron.getUndetectable().then((state) => setIsDetectable(!state));
    electron.getSessionState().then((state) => {
      setIsListening(state.isListening);
      setStartedAt(state.startedAt);
      setTranscript(state.transcript);
      void electron.overlayReady();
    });
    return electron.onUndetectableChanged((state) => setIsDetectable(!state));
  }, []);

  useEffect(() => {
    const load = () => void electron.getKeybinds().then(setKeybinds);
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);

  useEffect(
    () =>
      electron.onKeybindAction(({ action }) => {
        if (action === "reset") handleNewChat();
        else if (action === "assist") void handleAssist();
      }),
    [handleNewChat, handleAssist],
  );

  useEffect(
    () =>
      electron.onScreenshotCaptured((data) => {
        setScreenshot(data);
        setIsExpanded(true);
        textInputRef.current?.focus();
      }),
    [],
  );

  // ─── Window ────────────────────────────────────────────────────────────────

  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { width, height } = element.getBoundingClientRect();
        void electron.updateContentDimensions({
          width: Math.ceil(width),
          height: Math.ceil(height),
        });
      });
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const close = () => setIsSettingsOpen(false);
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !settingsDropdownRef.current?.contains(target) &&
        !settingsButtonRef.current?.contains(target)
      ) {
        close();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("blur", close);
    };
  }, [isSettingsOpen]);

  return (
    <div ref={contentRef} className="relative w-[600px] flex flex-col gap-2 pb-2">
      <TopPill
        expanded={isExpanded}
        onToggle={() => setIsExpanded(!isExpanded)}
        isListening={isListening}
        startedAt={startedAt}
        onToggleListening={toggleListening}
      />

      {isExpanded && (
        <div className="rounded-[24px] overflow-hidden bg-[#1E1E1E]/95 backdrop-blur-2xl border border-white/10">
          {isTranscriptOpen && (
            <TranscriptPanel
              lines={transcript}
              interim={interim}
              isListening={isListening}
            />
          )}

          <ChatHistory
            messages={messages}
            isProcessing={isProcessing}
            expandedThinking={expandedThinking}
            setExpandedThinking={setExpandedThinking}
            onCopy={(text) => navigator.clipboard.writeText(text)}
            messagesEndRef={messagesEndRef}
          />

          {notice && (
            <div
              role={notice.isError ? "alert" : "status"}
              className={`mx-3 mt-3 pl-3 pr-1 py-1 rounded-lg flex items-center gap-2 text-[12px] ${
                notice.isError
                  ? "bg-red-500/10 text-red-200"
                  : "bg-white/5 text-slate-200"
              }`}
            >
              <span className="flex-1">{notice.text}</span>
              {notice.chatId && (
                <button
                  onClick={() => electron.openInLauncher({ chatId: notice.chatId })}
                  className="px-2 py-1 font-medium text-blue-300 hover:text-blue-200"
                >
                  Open notes
                </button>
              )}
              <button
                onClick={() => setNotice(null)}
                aria-label="Dismiss"
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <Insights
            questions={questions}
            onPick={(question) => {
              setDismissed((prev) => [...prev, question]);
              enqueue({ content: question, action: "answer" });
            }}
          />
          <QuickActions onAction={handleQuickAction} />

          <OverlayControls
            inputValue={inputValue}
            setInputValue={setInputValue}
            onSubmit={handleSubmit}
            onStop={() => electron.abortAI()}
            isProcessing={isProcessing}
            textInputRef={textInputRef}
            settingsButtonRef={settingsButtonRef}
            isSettingsOpen={isSettingsOpen}
            setIsSettingsOpen={setIsSettingsOpen}
            screenshot={screenshot}
            onScreenshot={setScreenshot}
            onNewChat={handleNewChat}
            isTranscriptOpen={isTranscriptOpen}
            setIsTranscriptOpen={setIsTranscriptOpen}
            isSmart={isSmart}
            setIsSmart={(value) => {
              setIsSmart(value);
              localStorage.setItem("nyx_smart_mode", String(value));
            }}
            isAutoAnswer={isAutoAnswer}
            setIsAutoAnswer={(value) => {
              answeredRef.current = transcript.length;
              setIsAutoAnswer(value);
              localStorage.setItem("nyx_auto_answer", String(value));
            }}
            keybinds={keybinds}
          />
        </div>
      )}

      <SettingsMenu
        isSettingsOpen={isSettingsOpen}
        settingsDropdownRef={settingsDropdownRef}
        isDetectable={isDetectable}
        toggleDetectable={() => electron.setUndetectable(isDetectable)}
        setIsSettingsOpen={setIsSettingsOpen}
        keybinds={keybinds}
        openUp={messages.length > 0}
      />

      <style>{`
        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .animate-fade-in { animation: fade-in 0.15s ease-out; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-thumb { background: #334155; border-radius: 2px; }
        .select-none { user-select: none; }
      `}</style>
    </div>
  );
}
