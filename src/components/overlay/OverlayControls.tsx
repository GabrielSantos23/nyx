import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Captions,
  ChevronDown,
  Ear,
  HelpCircle,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Square,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import type { AskAction } from "../../../electron/prompts";
import { keyLabels } from "@/lib/keys";

export const QUICK_ACTIONS: Array<{
  action: AskAction;
  label: string;
  icon: React.ElementType;
}> = [
  { action: "say", label: "What should I say?", icon: Pencil },
  { action: "followups", label: "Follow-up questions", icon: HelpCircle },
  { action: "factcheck", label: "Fact check", icon: BadgeCheck },
  { action: "who", label: "Who am I talking to?", icon: UserRound },
  { action: "recap", label: "Recap", icon: RefreshCw },
];

const chip =
  "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-medium text-slate-300 bg-white/5 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400";

const iconButton =
  "w-7 h-7 flex items-center justify-center rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400";

export const QuickActions: React.FC<{
  onAction: (action: AskAction, label: string) => void;
}> = ({ onAction }) => (
  <div className="flex flex-wrap gap-2 px-4 pt-3">
    {QUICK_ACTIONS.map(({ action, label, icon: Icon }) => (
      <button key={action} onClick={() => onAction(action, label)} className={chip}>
        <Icon className="w-3 h-3 opacity-70" /> {label}
      </button>
    ))}
  </div>
);

export const Insights: React.FC<{
  questions: string[];
  onPick: (question: string) => void;
}> = ({ questions, onPick }) => {
  if (questions.length === 0) return null;
  return (
    <div className="px-4 pt-3">
      <p className="text-[12px] font-medium text-slate-400 mb-1">
        Questions they asked
      </p>
      {questions.map((question) => (
        <button
          key={question}
          onClick={() => onPick(question)}
          title={question}
          className="w-full flex items-center gap-2 px-2 py-1.5 -mx-2 rounded-lg text-left text-[13px] text-blue-200 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
        >
          <ArrowRight className="w-3 h-3 shrink-0" />
          <span className="truncate">{question}</span>
        </button>
      ))}
    </div>
  );
};

const ModePicker: React.FC = () => {
  const [{ modes, activeId }, setModes] = useState<{
    modes: NyxMode[];
    activeId: string;
  }>({ modes: [], activeId: "" });

  useEffect(() => {
    window.electronAPI.getModes().then(setModes);
    return window.electronAPI.onModesChanged(setModes);
  }, []);

  return (
    <label className="relative flex items-center h-7 rounded-lg text-slate-300 hover:bg-white/5 focus-within:outline focus-within:outline-2 focus-within:outline-blue-400">
      <span className="sr-only">Mode</span>
      <select
        value={activeId}
        onChange={(e) => window.electronAPI.setActiveMode(e.target.value)}
        className="appearance-none bg-transparent pl-2 pr-6 text-[12px] max-w-[150px] truncate outline-none"
      >
        {modes.map((mode) => (
          <option key={mode.id} value={mode.id} className="bg-[#1E1E1E]">
            {mode.name}
          </option>
        ))}
      </select>
      <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none" />
    </label>
  );
};

interface OverlayControlsProps {
  inputValue: string;
  setInputValue: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isProcessing: boolean;
  textInputRef: React.RefObject<HTMLInputElement>;
  settingsButtonRef: React.RefObject<HTMLButtonElement>;
  isSettingsOpen: boolean;
  setIsSettingsOpen: (isOpen: boolean) => void;
  screenshot: NyxScreenshot | null;
  onScreenshot: (screenshot: NyxScreenshot | null) => void;
  onNewChat: () => void;
  isTranscriptOpen: boolean;
  setIsTranscriptOpen: (isOpen: boolean) => void;
  isSmart: boolean;
  setIsSmart: (isSmart: boolean) => void;
  isAutoAnswer: boolean;
  setIsAutoAnswer: (isAutoAnswer: boolean) => void;
  keybinds: Record<string, string>;
}

const OverlayControls: React.FC<OverlayControlsProps> = (props) => {
  const canSubmit = !!props.inputValue.trim() || !!props.screenshot;

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const file = e.clipboardData.files?.[0];
    if (!file?.type.startsWith("image/")) return;
    e.preventDefault();
    const reader = new FileReader();
    reader.onload = async () => {
      const saved = await window.electronAPI.saveImageToDisk(String(reader.result));
      if (saved.path && saved.preview) {
        props.onScreenshot({ path: saved.path, preview: saved.preview });
      }
    };
    reader.readAsDataURL(file);
  };

  const assistKeys = keyLabels(props.keybinds.assist ?? "").join(" + ");

  return (
    <div className="p-3">
      <input
        ref={props.textInputRef}
        type="text"
        aria-label="Ask Nyx"
        value={props.inputValue}
        onChange={(e) => props.setInputValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && props.onSubmit()}
        onPaste={handlePaste}
        placeholder={
          assistKeys
            ? `Ask anything, or ${assistKeys} to get help with your screen`
            : "Ask about your screen or conversation"
        }
        className="w-full bg-black/20 hover:bg-white/5 border border-white/10 focus:border-blue-400/60 rounded-xl px-3 py-2.5 text-slate-200 focus:outline-none transition-colors text-[13px] placeholder:text-slate-400"
      />

      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-1">
          <button
            ref={props.settingsButtonRef}
            onClick={() => props.setIsSettingsOpen(!props.isSettingsOpen)}
            aria-label="Settings"
            aria-expanded={props.isSettingsOpen}
            title="Settings"
            className={`${iconButton} ${props.isSettingsOpen ? "text-white bg-white/10" : "text-slate-400 hover:text-slate-200 hover:bg-white/5"}`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={props.onNewChat}
            aria-label="New chat"
            title="New chat"
            className={`${iconButton} text-slate-400 hover:text-slate-200 hover:bg-white/5`}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => props.setIsTranscriptOpen(!props.isTranscriptOpen)}
            aria-label="Show transcript"
            aria-pressed={props.isTranscriptOpen}
            title={props.isTranscriptOpen ? "Hide transcript" : "Show transcript"}
            className={`${iconButton} ${props.isTranscriptOpen ? "text-white bg-white/10" : "text-slate-400 hover:text-slate-200 hover:bg-white/5"}`}
          >
            <Captions className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => props.setIsSmart(!props.isSmart)}
            aria-label="Smart mode"
            aria-pressed={props.isSmart}
            title="Smart mode: slower, better for code and hard questions"
            className={`${iconButton} ${props.isSmart ? "text-amber-300 bg-amber-400/15" : "text-slate-400 hover:text-slate-200 hover:bg-white/5"}`}
          >
            <Zap className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => props.setIsAutoAnswer(!props.isAutoAnswer)}
            aria-label="Auto answer"
            aria-pressed={props.isAutoAnswer}
            title="Auto answer: replies to everything the other side says, hands-free"
            className={`${iconButton} ${props.isAutoAnswer ? "text-emerald-300 bg-emerald-400/15" : "text-slate-400 hover:text-slate-200 hover:bg-white/5"}`}
          >
            <Ear className="w-3.5 h-3.5" />
          </button>
          <ModePicker />

          {props.screenshot && (
            <div className="relative ml-1">
              <img
                src={props.screenshot.preview}
                alt="Attached screenshot"
                className="w-12 h-7 object-cover rounded-md border border-white/20"
              />
              <button
                onClick={() => {
                  window.electronAPI.deleteScreenshot(props.screenshot!.path);
                  props.onScreenshot(null);
                }}
                aria-label="Remove screenshot"
                className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-slate-700 hover:bg-red-500 rounded-full flex items-center justify-center"
              >
                <X className="w-2.5 h-2.5 text-white" />
              </button>
            </div>
          )}
        </div>

        {props.isProcessing ? (
          <button
            onClick={props.onStop}
            aria-label="Stop the answer"
            title="Stop"
            className={`${iconButton} rounded-full bg-white/10 text-white hover:bg-white/20`}
          >
            <Square className="w-2.5 h-2.5 fill-current" />
          </button>
        ) : (
          <button
            onClick={props.onSubmit}
            disabled={!canSubmit}
            aria-label="Send"
            className={`${iconButton} rounded-full ${
              canSubmit
                ? "bg-blue-600 text-white hover:bg-blue-500"
                : "bg-white/5 text-slate-500 cursor-not-allowed"
            }`}
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

export default OverlayControls;
