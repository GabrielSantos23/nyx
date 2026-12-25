import React, { useState } from "react";
import { motion } from "framer-motion";
import { Check, Copy, Mail, RefreshCw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface SummaryTabProps {
  isSummaryLoading: boolean;
  summaryError: string | null;
  detailedSummary: any;
  loadSummary: (force?: boolean) => void;
  writeEmail: () => Promise<string | undefined>;
  isEmailLoading: boolean;
}

const SummaryTab: React.FC<SummaryTabProps> = ({
  isSummaryLoading,
  summaryError,
  detailedSummary,
  loadSummary,
  writeEmail,
  isEmailLoading,
}) => {
  const [emailError, setEmailError] = useState<string | undefined>();
  const [isEmailCopied, setIsEmailCopied] = useState(false);
  const email: string | undefined = detailedSummary?.followUpEmail;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {isSummaryLoading && (
        <div className="flex flex-col items-center justify-center py-16 gap-4">
          <RefreshCw size={24} className="animate-spin text-text-tertiary" />
          <p className="text-sm text-text-tertiary">Writing the notes…</p>
        </div>
      )}

      {summaryError && (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <p className="text-sm text-red-400">{summaryError}</p>
          <button
            onClick={() => loadSummary()}
            className="text-xs text-accent-primary hover:underline"
          >
            Try again
          </button>
        </div>
      )}

      {!isSummaryLoading && !summaryError && detailedSummary && (
        <>
          <div className="mb-6 pb-6 border-b border-border-subtle prose prose-sm dark:prose-invert max-w-none">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                h1: ({ children }) => (
                  <h1 className="text-xl font-bold text-text-primary mt-4 mb-2">
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 className="text-lg font-semibold text-text-primary mt-4 mb-2">
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 className="text-base font-semibold text-text-primary mt-3 mb-1">
                    {children}
                  </h3>
                ),
                p: ({ children }) => (
                  <p className="text-sm text-text-secondary leading-relaxed mb-2">
                    {children}
                  </p>
                ),
                ul: ({ children }) => (
                  <ul className="list-disc ml-4 mb-2 space-y-1">{children}</ul>
                ),
                ol: ({ children }) => (
                  <ol className="list-decimal ml-4 mb-2 space-y-1">
                    {children}
                  </ol>
                ),
                li: ({ children }) => (
                  <li className="text-sm text-text-secondary">{children}</li>
                ),
                strong: ({ children }) => (
                  <strong className="font-semibold text-text-primary">
                    {children}
                  </strong>
                ),
                a: ({ children, href }) => (
                  <a
                    className="text-accent-primary hover:underline"
                    href={href}
                  >
                    {children}
                  </a>
                ),
              }}
            >
              {detailedSummary.overview || ""}
            </ReactMarkdown>
          </div>

          {detailedSummary.actionItems?.length > 0 && (
            <section className="mb-8">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-text-primary">
                  {detailedSummary.actionItemsTitle || "Action Items"}
                </h2>
              </div>
              <ul className="space-y-3">
                {detailedSummary.actionItems.map((item: string, i: number) => (
                  <li key={i} className="flex items-start gap-3 group">
                    <div className="mt-2 w-1.5 h-1.5 rounded-full bg-text-secondary group-hover:bg-accent-primary transition-colors shrink-0" />
                    <div className="flex-1">
                      <p className="text-sm text-text-secondary leading-relaxed">
                        {item}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {detailedSummary.keyPoints?.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-text-primary">
                  {detailedSummary.keyPointsTitle || "Key Points"}
                </h2>
              </div>
              <ul className="space-y-3">
                {detailedSummary.keyPoints.map((item: string, i: number) => (
                  <li key={i} className="flex items-start gap-3 group">
                    <div className="mt-2 w-1.5 h-1.5 rounded-full bg-text-secondary group-hover:bg-purple-500 transition-colors shrink-0" />
                    <div className="flex-1">
                      <p className="text-sm text-text-secondary leading-relaxed">
                        {item}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-text-primary">
                Follow-up email
              </h2>
              {email && (
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(email);
                    setIsEmailCopied(true);
                    setTimeout(() => setIsEmailCopied(false), 2000);
                  }}
                  className="flex items-center gap-2 text-xs font-medium text-text-secondary hover:text-text-primary"
                >
                  {isEmailCopied ? <Check size={14} /> : <Copy size={14} />}
                  {isEmailCopied ? "Copied" : "Copy email"}
                </button>
              )}
            </div>
            {email && (
              <p className="mb-4 p-4 rounded-xl bg-bg-item-surface text-sm text-text-secondary leading-relaxed whitespace-pre-wrap selectable">
                {email}
              </p>
            )}
            {emailError && (
              <p role="alert" className="mb-4 text-sm text-red-400">
                {emailError}
              </p>
            )}
            <div className="flex items-center gap-3">
              <button
                onClick={async () => setEmailError(await writeEmail())}
                disabled={isEmailLoading}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-bg-component hover:bg-bg-item-active text-text-primary disabled:opacity-50"
              >
                <Mail size={14} />
                {isEmailLoading ? "Writing…" : email ? "Write again" : "Write email"}
              </button>
              <button
                onClick={() => loadSummary(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm text-text-secondary hover:text-text-primary"
              >
                <RefreshCw size={14} /> Redo notes
              </button>
            </div>
          </section>
        </>
      )}
    </motion.div>
  );
};

export default SummaryTab;
