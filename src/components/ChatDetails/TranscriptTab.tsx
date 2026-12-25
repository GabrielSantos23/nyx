import React from "react";
import { TranscriptLine } from "../../../electron/sessionText";
import { formatTime } from "./utils";

const TranscriptTab: React.FC<{ lines: TranscriptLine[] }> = ({ lines }) =>
  lines.length === 0 ? (
    <p className="text-text-tertiary">
      This chat has no transcript. Sessions recorded with Start Nyx do.
    </p>
  ) : (
    <div className="space-y-4">
      {lines.map((line, i) => (
        <div key={i}>
          <div className="flex items-center gap-2 mb-1">
            <span
              className={`text-xs font-semibold ${line.speaker === "me" ? "text-accent-primary" : "text-text-primary"}`}
            >
              {line.speaker === "me" ? "Me" : "Them"}
            </span>
            <span className="text-xs text-text-tertiary">
              {formatTime(line.timestamp)}
            </span>
          </div>
          <p className="text-text-secondary text-[15px] leading-relaxed selectable cursor-text">
            {line.text}
          </p>
        </div>
      ))}
    </div>
  );

export default TranscriptTab;
