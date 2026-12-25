import { useEffect, useState } from "react";
import { ChevronUp, ChevronDown, Mic, Square, X } from "lucide-react";
import icon from "../icon.png";
import { formatDuration } from "../ChatDetails/utils";

interface TopPillProps {
  expanded: boolean;
  onToggle: () => void;
  isListening: boolean;
  startedAt: number;
  onToggleListening: () => void;
}

const Timer = ({ startedAt }: { startedAt: number }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="tabular-nums">
      {formatDuration(Math.max(0, now - startedAt))}
    </span>
  );
};

const pillButton =
  "h-8 rounded-full flex items-center justify-center interaction-base interaction-press focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400";

export default function TopPill({
  expanded,
  onToggle,
  isListening,
  startedAt,
  onToggleListening,
}: TopPillProps) {
  return (
    <div className="flex justify-center mt-2 select-none z-50">
      <div
        className="
          draggable-area
          flex items-center gap-2
          rounded-full
          bg-[#1E1E1E]/90
          backdrop-blur-md
          border border-white/10
          shadow-lg shadow-black/20
          p-1.5
        "
      >
        <button
          onClick={() => window.electronAPI.showLauncher()}
          aria-label="Open the Nyx dashboard"
          title="Dashboard"
          className={`${pillButton} w-8 bg-white/5 hover:bg-white/10 overflow-hidden`}
        >
          <img
            src={icon}
            alt=""
            className="w-7 h-7 object-contain opacity-90"
            draggable="false"
          />
        </button>

        <button
          onClick={onToggle}
          aria-expanded={expanded}
          className={`${pillButton} gap-2 px-4 bg-white/5 hover:bg-white/10 text-[12px] font-medium text-slate-200`}
        >
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
          {expanded ? "Hide" : "Show"}
        </button>

        <button
          onClick={onToggleListening}
          className={`${pillButton} gap-2 px-4 text-[12px] font-medium ${
            isListening
              ? "bg-blue-600 text-white hover:bg-blue-500"
              : "bg-white/5 text-slate-200 hover:bg-white/10"
          }`}
        >
          {isListening ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              End session
              <Timer startedAt={startedAt} />
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" />
              Start session
            </>
          )}
        </button>

        <button
          onClick={() => window.electronAPI.hideOverlay()}
          aria-label="Close the overlay"
          title={isListening ? "Close (the session keeps running)" : "Close"}
          className={`${pillButton} w-8 text-slate-400 hover:text-white hover:bg-white/10`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
