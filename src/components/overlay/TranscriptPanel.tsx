import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import {
  formatTranscript,
  Speaker,
  TranscriptLine,
} from "../../../electron/sessionText";

interface TranscriptPanelProps {
  lines: TranscriptLine[];
  interim: Partial<Record<Speaker, string>>;
  isListening: boolean;
}

const LABEL: Record<Speaker, string> = { me: "Me", them: "Them" };

export default function TranscriptPanel({
  lines,
  interim,
  isListening,
}: TranscriptPanelProps) {
  const endRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [lines, interim]);

  const copy = async () => {
    await navigator.clipboard.writeText(formatTranscript(lines));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const pending = (["them", "me"] as const).filter((s) => interim[s]);

  return (
    <div className="border-b border-white/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[12px] font-medium text-slate-400">Transcript</span>
        {lines.length > 0 && (
          <button
            onClick={copy}
            className="flex items-center gap-1 text-[12px] text-slate-400 hover:text-slate-200"
          >
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copied ? "Copied" : "Copy transcript"}
          </button>
        )}
      </div>
      <div className="max-h-40 overflow-y-auto space-y-2 selectable">
        {lines.length === 0 && pending.length === 0 && (
          <p className="text-[13px] text-slate-400">
            {isListening
              ? "Listening. Words appear here as people speak."
              : "Start a session to see the transcript."}
          </p>
        )}
        {/* shortcut: shows the last 200 lines, virtualize if people scroll further back here. */}
        {lines.slice(-200).map((line) => (
          <p
            key={`${line.timestamp}-${line.speaker}`}
            className="text-[13px] leading-relaxed text-slate-200"
          >
            <span
              className={`mr-2 font-medium ${line.speaker === "me" ? "text-blue-300" : "text-emerald-300"}`}
            >
              {LABEL[line.speaker]}
            </span>
            {line.text}
          </p>
        ))}
        {pending.map((speaker) => (
          <p
            key={speaker}
            className="text-[13px] leading-relaxed text-slate-400 italic"
          >
            <span className="mr-2 font-medium not-italic">{LABEL[speaker]}</span>
            {interim[speaker]}
          </p>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
