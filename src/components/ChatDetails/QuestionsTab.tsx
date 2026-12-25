import React, { useState } from "react";
import { Brain, ChevronDown, ChevronRight } from "lucide-react";
import MessageRenderer from "./MessageRenderer";
import { ChatMessage } from "../types";
import { formatTime } from "./utils";

const Thinking: React.FC<{ text: string }> = ({ text }) => {
  const [isOpen, setIsOpen] = useState(false);
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <div className="mb-3">
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="flex items-center gap-1.5 text-xs text-text-tertiary hover:text-text-secondary transition-colors"
      >
        <Brain className="w-3 h-3" />
        Thinking
        <Chevron className="w-3 h-3" />
      </button>
      {isOpen && (
        <div className="mt-2 p-3 bg-bg-input rounded-lg text-xs text-text-tertiary italic whitespace-pre-wrap">
          {text}
        </div>
      )}
    </div>
  );
};

const QuestionsTab: React.FC<{ messages: ChatMessage[] }> = ({ messages }) =>
  messages.length === 0 ? (
    <p className="text-text-tertiary">You did not ask Nyx anything here.</p>
  ) : (
    <div className="space-y-6">
      {messages.map((msg, i) =>
        msg.role === "user" ? (
          <div key={i} className="flex flex-col items-end gap-2">
            {msg.images?.map((image) => (
              <img
                key={image}
                src={`file://${image}`}
                alt="Attached screenshot"
                className="max-w-[200px] max-h-[150px] rounded-lg object-cover border border-border-subtle"
              />
            ))}
            <div className="bg-accent-primary text-white px-5 py-2.5 rounded-2xl rounded-tr-sm max-w-[80%] text-[15px] leading-relaxed selectable">
              {msg.content}
            </div>
          </div>
        ) : (
          <div key={i} className="selectable">
            <div className="text-xs text-text-tertiary mb-1.5">
              Nyx, {formatTime(msg.timestamp)}
            </div>
            {msg.thinking && <Thinking text={msg.thinking} />}
            <MessageRenderer msg={msg} />
          </div>
        ),
      )}
    </div>
  );

export default QuestionsTab;
