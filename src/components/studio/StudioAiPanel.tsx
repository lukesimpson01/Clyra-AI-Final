import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp, Check, LoaderCircle, ShieldCheck, Sparkles, X } from "lucide-react";
import { streamStudioAi } from "../../lib/studio/client";
import type { StudioAiMessage, StudioReviewIssue } from "../../lib/studio/types";

interface StudioAiPanelProps {
  projectId: string;
  initialPrompt: string | null;
  healthReady: boolean;
  onClose: () => void;
  onToast: (message: string) => void;
}

const SUGGESTIONS = [
  "Make the typography more premium",
  "Make this more visually balanced",
  "Create three variations",
  "Make the background white",
  "Replace the accent colour with a calm blue",
];

const COMPACT_LIMIT = 96;

function compactStatus(input: string): string {
  return input
    .replace(/[•`*_#<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, COMPACT_LIMIT);
}

export function StudioAiPanel({ projectId, initialPrompt, healthReady, onClose, onToast }: StudioAiPanelProps) {
  const reduceMotion = useReducedMotion();
  const [messages, setMessages] = useState<StudioAiMessage[]>([]);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [issues, setIssues] = useState<StudioReviewIssue[] | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const sentInitialRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const pushMessage = useCallback((role: "user" | "assistant", content: string, status?: StudioAiMessage["status"]) => {
    setMessages((current) => [...current, { id: nextId.current++, role, content, status }]);
  }, []);

  const updateLast = useCallback((patch: (message: StudioAiMessage) => StudioAiMessage) => {
    setMessages((current) => {
      if (current.length === 0) return current;
      const next = [...current];
      next[next.length - 1] = patch(next[next.length - 1]);
      return next;
    });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  const runTurn = useCallback(
    async (kind: "generate" | "edit", prompt: string) => {
      if (!prompt.trim() || running) return;
      if (!healthReady) {
        onToast("The design canvas is not ready yet.");
        return;
      }
      setRunning(true);
      setStatus(null);
      setIssues(null);
      setReviewOpen(false);
      pushMessage("user", prompt);
      pushMessage("assistant", "", "running");
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const url =
          kind === "generate"
            ? "/api/studio/ai/generate"
            : `/api/studio/projects/${encodeURIComponent(projectId)}/ai/edit`;
        await streamStudioAi(url, { prompt, history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })) }, {
          signal: controller.signal,
          onEvent: (event) => {
            const thinking = typeof event.thinking === "string" ? event.thinking : typeof event.delta === "string" ? event.delta : "";
            if (thinking) setStatus(compactStatus(thinking));
            if (event.done) {
              setStatus(null);
              updateLast((message) => ({
                ...message,
                content: message.content || "Applied the change to the canvas.",
                status: "done",
              }));
            }
          },
        });
        updateLast((message) => ({
          ...message,
          content: message.content || "Applied the change to the canvas.",
          status: "done",
        }));
        setStatus(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "That could not be applied.";
        updateLast((last) => ({ ...last, content: message, status: "error" }));
      } finally {
        setRunning(false);
        setStatus(null);
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [healthReady, messages, onToast, projectId, pushMessage, running, updateLast],
  );

  // The AI prompt from the home screen runs once, when the canvas is ready.
  useEffect(() => {
    if (!initialPrompt || sentInitialRef.current === initialPrompt || !healthReady) return;
    sentInitialRef.current = initialPrompt;
    void runTurn("generate", initialPrompt);
  }, [healthReady, initialPrompt, runTurn]);

  const submit = () => {
    const prompt = input.trim();
    if (!prompt) return;
    setInput("");
    void runTurn("edit", prompt);
  };

  const runVariations = async (count: number) => {
    if (running || !healthReady) return;
    setRunning(true);
    setStatus("Preparing variation pages");
    pushMessage("user", `Create ${count} variations of this design, each on its own page.`);
    pushMessage("assistant", "", "running");
    const mcp = async (tool: string, args: Record<string, unknown> = {}) => {
      const response = await fetch(`/api/studio/projects/${encodeURIComponent(projectId)}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool, arguments: args }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error ?? `${tool} failed`);
    };
    try {
      // Duplicate the current page so each variation gets its own canvas.
      const pagesResponse = await fetch(`/api/studio/projects/${encodeURIComponent(projectId)}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool: "list_pages", arguments: {} }),
      });
      const pagesData = (await pagesResponse.json()) as { result?: unknown };
      const pagesText =
        pagesData?.result && typeof pagesData.result === "object" && "content" in (pagesData.result as object)
          ? (pagesData.result as { content: Array<{ text?: string }> }).content.map((item) => item.text ?? "").join("")
          : "";
      let startCount = 1;
      try {
        const parsed = JSON.parse(pagesText) as { pageCount?: number };
        if (typeof parsed.pageCount === "number") startCount = Math.max(1, parsed.pageCount);
      } catch {
        // Fall back to assuming one page.
      }
      for (let index = 0; index < count; index += 1) {
        await mcp("duplicate_page");
      }
      for (let index = 0; index < count; index += 1) {
        const pageIndex = startCount + index;
        await mcp("set_active_page", { index: String(pageIndex) });
        setStatus(`Designing variation ${index + 1} of ${count}`);
        const editResponse = await fetch(
          `/api/studio/projects/${encodeURIComponent(projectId)}/ai/edit`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: `Create a new, genuinely different visual direction for this design — variation ${index + 1} of ${count}. Change the composition, emphasis and colour relationships meaningfully, not just the accent colour. Keep the message, content and premium minimal quality.`,
            }),
          },
        );
        if (!editResponse.ok || !editResponse.body) throw new Error(`Variation ${index + 1} failed (${editResponse.status})`);
        const reader = editResponse.body.getReader();
        const decoder = new TextDecoder();
        let buffered = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffered += decoder.decode(value, { stream: true });
          const lines = buffered.split("\n");
          buffered = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            try {
              const event = JSON.parse(line.slice(5).trim()) as Record<string, unknown>;
              if (event.error) throw new Error(String(event.error));
              if (typeof event.thinking === "string") setStatus(compactStatus(event.thinking));
            } catch (error) {
              if (error instanceof SyntaxError) continue;
              throw error;
            }
          }
        }
      }
      updateLast((message) => ({ ...message, content: `Created ${count} variations, each on its own page.`, status: "done" }));
      onToast(`${count} variations added as pages.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Variations could not be created.";
      updateLast((last) => ({ ...last, content: message, status: "error" }));
    } finally {
      setRunning(false);
      setStatus(null);
    }
  };

  const runReview = async () => {
    if (reviewing || running) return;
    setReviewing(true);
    setReviewOpen(true);
    setIssues(null);
    try {
      const response = await fetch(`/api/studio/projects/${encodeURIComponent(projectId)}/ai/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await response.json()) as { issues?: StudioReviewIssue[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? "The review could not run.");
      setIssues(data.issues ?? []);
      if (!(data.issues ?? []).length) onToast("The design looks clean — no issues found.");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "The review could not run.");
    } finally {
      setReviewing(false);
    }
  };

  const askToFix = () => {
    if (!issues || issues.length === 0) return;
    const list = issues.map((issue) => `- ${issue.message}`).join("\n");
    void runTurn("edit", `Please fix the following design review findings while keeping the overall design intact:\n${list}`);
  };

  const statusText = useMemo(() => {
    if (!running) return null;
    return status ?? "Working on the canvas…";
  }, [running, status]);

  return (
    <div className="studio-ai">
      <div className="studio-ai__head">
        <h2>
          <Sparkles className="h-3.5 w-3.5 text-[var(--clyra-accent,#0052fb)]" strokeWidth={2} />
          AI Assistant
        </h2>
        <button type="button" className="studio-icon-btn" onClick={onClose} aria-label="Close AI assistant">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="studio-ai__tools">
        <button type="button" className="studio-btn" onClick={() => void runVariations(3)} disabled={running || !healthReady}>
          <Sparkles className="h-3 w-3" />
          Variations
        </button>
        <button
          type="button"
          className={`studio-btn ${reviewOpen ? "is-active" : ""}`}
          onClick={() => {
            if (reviewOpen) {
              setReviewOpen(false);
            } else {
              void runReview();
            }
          }}
          disabled={running || !healthReady}
        >
          <ShieldCheck className="h-3 w-3" />
          Design review
        </button>
      </div>

      <div className="studio-ai__messages" aria-live="polite">
        {messages.length === 0 ? (
          <p className="text-[12px] leading-relaxed text-[var(--clyra-text-tertiary,#929292)]">
            Describe a change and it is applied to the live canvas — real elements you can still edit by hand.
          </p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className={`studio-ai__msg studio-ai__msg--${message.role}${message.status === "error" ? " studio-ai__msg--error" : ""}`}>
              {message.content || (message.status === "running" ? "Working…" : "")}
            </div>
          ))
        )}
        {statusText ? (
          <div className="studio-ai__status">
            <span className="dot" />
            {statusText}
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      <AnimatePresence>
        {reviewOpen ? (
          <motion.div
            className="border-t border-[var(--clyra-border,rgba(0,0,0,0.07))] px-3.5 py-3"
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            style={{ maxHeight: 300, overflowY: "auto", flexShrink: 0 }}
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="studio-section-label">Design review</span>
              {reviewing ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--clyra-text-tertiary,#929292)]" /> : null}
            </div>
            {issues === null ? (
              <p className="text-[11.5px] text-[var(--clyra-text-tertiary,#929292)]">Analysing the document…</p>
            ) : issues.length === 0 ? (
              <p className="text-[11.5px] text-[var(--clyra-text-secondary,#666)]">Nothing actionable found.</p>
            ) : (
              <>
                {issues.map((issue, index) => (
                  <div key={index} className="studio-ai__review-issue">
                    <span className={`severity severity--${issue.severity}`} aria-hidden="true" />
                    <span>
                      <b>{issue.area}:</b> {issue.message}
                    </span>
                  </div>
                ))}
                <button type="button" className="studio-btn" style={{ marginTop: 8 }} onClick={askToFix} disabled={running}>
                  <Check className="h-3 w-3" />
                  Ask Clyra to fix these
                </button>
              </>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="studio-ai__suggestions">
        {SUGGESTIONS.slice(0, 3).map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            disabled={running || !healthReady}
            onClick={() => {
              setInput(suggestion);
              textareaRef.current?.focus();
            }}
          >
            {suggestion}
          </button>
        ))}
      </div>

      <div className="studio-ai__compose">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={healthReady ? "Describe a change to the design…" : "Waiting for the canvas…"}
          rows={1}
          disabled={running || !healthReady}
          aria-label="Describe a change to the design"
        />
        <button type="button" onClick={submit} disabled={!input.trim() || running || !healthReady} aria-label="Apply change">
          <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}
