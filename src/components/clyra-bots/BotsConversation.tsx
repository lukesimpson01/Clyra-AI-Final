import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Check, ShieldAlert, Square, X } from "lucide-react";
import {
  ActivityDisclosure,
  ActivitySteps,
  AssistantResponse,
  StatusLine,
  type ActivityStep,
  type StatusKind,
} from "../chat/assistant";
import { AI_DURATION, AI_EASE } from "../chat/assistant/motion";
import { MarkdownMessageContent } from "../MarkdownMessageContent";
import { assistantBubbleInnerStyle, chatBubbleStyle, userBubbleInnerStyle } from "../chat/ClyraComposerShell";
import type {
  ClientApproval,
  ClientAssignment,
  ClientBot,
  ClientMessage,
  ClientThread,
  ClientToolCall,
} from "./types";

const STATUS_TEXT: Record<string, string> = {
  available: "Available",
  working: "Working",
  waiting: "Waiting",
  needs_approval: "Needs approval",
  failed: "Failed",
};

function Monogram({ name, tint }: { name: string; tint: ClientBot["tint"] }) {
  const letter = (name || "?").trim().charAt(0).toUpperCase() || "?";
  return <span className={`clyra-bots-mono clyra-bots-mono--${tint}`} aria-hidden>{letter}</span>;
}

function toolKind(tool: string): StatusKind {
  if (tool.startsWith("bots_browser")) return "web";
  if (tool === "browser.search") return "search";
  if (tool.startsWith("browser.")) return "web";
  if (tool.startsWith("files.") || tool.startsWith("notes.")) return "file";
  if (tool.startsWith("terminal") || tool.startsWith("git.")) return "coding";
  return "work";
}

function toolStep(call: ClientToolCall): ActivityStep {
  return {
    id: call.id,
    label: call.label || call.name,
    detail: call.error ? undefined : undefined,
    state: call.status === "running" ? "running" : call.status === "failed" ? "failed" : "done",
    kind: toolKind(call.name),
  };
}

function ApprovalCard({ approval, onResolve }: {
  approval: ClientApproval;
  onResolve: (requestId: string, accepted: boolean) => void;
}) {
  return (
    <motion.div
      className="clyra-bots-approval"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: AI_DURATION.block, ease: AI_EASE }}
      role="group"
      aria-label="Approval required"
    >
      <span className="clyra-bots-approval__icon" aria-hidden><ShieldAlert /></span>
      <div className="clyra-bots-approval__body">
        <strong>Approval required</strong>
        <p>{approval.description}</p>
        <small>Auto-declines after 30 minutes if left unanswered.</small>
      </div>
      <div className="clyra-bots-approval__actions">
        <button type="button" className="clyra-chat-button clyra-chat-button--primary" onClick={() => onResolve(approval.id, true)}><Check aria-hidden />Allow</button>
        <button type="button" className="clyra-chat-button" onClick={() => onResolve(approval.id, false)}><X aria-hidden />Decline</button>
      </div>
    </motion.div>
  );
}

function DelegationCard({ assignment, bots }: { assignment: ClientAssignment; bots: ClientBot[] }) {
  const [open, setOpen] = useState(assignment.status !== "completed" && assignment.status !== "failed");
  const assignee = bots.find((bot) => bot.id === assignment.assigneeBotId);
  return (
    <ActivityDisclosure
      className="clyra-bots-delegation"
      icon={<span className="clyra-bots-delegation__dot" aria-hidden />}
      label={
        <span className="clyra-bots-delegation__label">
          Assigned to <strong>{assignee?.name ?? assignment.assigneeBotId}</strong>
        </span>
      }
      meta={<span className={`clyra-bots-delegation__badge is-${assignment.status}`}>{assignment.status}{assignment.attempt > 1 ? ` · round ${assignment.attempt}` : ""}</span>}
      defaultOpen={open}
    >
      <p className="clyra-bots-delegation__objective">{assignment.objective.split("\n")[0]}</p>
      {assignment.status === "completed" && assignment.result ? (
        <div className="clyra-bots-delegation__result">
          <strong>Result</strong>
          <MarkdownMessageContent content={assignment.result.slice(0, 1400)} suppressCodeBlocks />
          {assignment.evidence?.length ? (
            <ul className="clyra-bots-delegation__evidence">
              {assignment.evidence.slice(0, 6).map((item, index) => <li key={index}>{item.slice(0, 180)}</li>)}
            </ul>
          ) : null}
        </div>
      ) : assignment.error ? (
        <div className="clyra-bots-delegation__result"><strong>Error</strong><p>{assignment.error}</p></div>
      ) : null}
    </ActivityDisclosure>
  );
}

export function BotsConversation({ bot, bots, thread, liveRun, assignments, approvals, taskLabel, onResolveApproval, onStop }: {
  bot: ClientBot;
  bots: ClientBot[];
  thread: ClientThread | null;
  liveRun: { text: string; tools: ClientToolCall[] } | null;
  assignments: ClientAssignment[];
  approvals: ClientApproval[];
  taskLabel?: string;
  onResolveApproval: (requestId: string, accepted: boolean) => void;
  onStop: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const working = bot.status === "working" || bot.status === "waiting" || bot.status === "needs_approval";
  const waiting = bot.status === "waiting";
  const isChief = bot.chiefOfStaff;

  const ownAssignments = useMemo(() =>
    isChief
      ? assignments.filter((assignment) => assignment.requesterBotId === bot.id).sort((a, b) => a.createdAt - b.createdAt)
      : assignments.filter((assignment) => assignment.assigneeBotId === bot.id).sort((a, b) => a.createdAt - b.createdAt),
  [assignments, bot.id, isChief]);

  const messages = thread?.messages ?? [];

  /** Place each delegation right before the first message created after it. */
  const assignmentsBeforeMessage = useMemo(() => {
    const map = new Map<string, ClientAssignment[]>();
    for (const assignment of ownAssignments) {
      const after = messages.find((message) => message.role === "assistant" && message.createdAt >= assignment.createdAt);
      if (!after) continue;
      const list = map.get(after.id) ?? [];
      list.push(assignment);
      map.set(after.id, list);
    }
    return map;
  }, [ownAssignments, messages]);

  const trailingAssignments = useMemo(() => {
    const lastCreatedAt = messages.length ? messages[messages.length - 1].createdAt : 0;
    return ownAssignments.filter((assignment) => assignment.createdAt > lastCreatedAt);
  }, [ownAssignments, messages]);

  const firstUserMessageId = messages.find((message) => message.role === "user")?.id;
  const growthSignal = (thread?.messages.length ?? 0) + (liveRun?.tools.length ?? 0) + (liveRun?.text.length ?? 0);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    if (distance < 320 || working) element.scrollTo({ top: element.scrollHeight });
  }, [growthSignal, bot.id, working]);

  const liveSteps = liveRun?.tools.map(toolStep) ?? [];
  const liveLabel = waiting ? "Waiting for the team" : working ? (taskLabel?.slice(0, 80) || "Working on it") : "";

  return (
    <section className="clyra-bots-conversation" aria-label={`Conversation with ${bot.name}`}>
      <header className="clyra-bots-conversation__head">
        <Monogram name={bot.name} tint={bot.tint} />
        <div className="clyra-bots-conversation__identity">
          <span className="clyra-bots-conversation__name">{bot.name}</span>
          <span className="clyra-bots-conversation__state">
            <span className={`clyra-bots-status clyra-bots-status--${bot.status ?? "available"}`} />
            {working ? liveLabel : STATUS_TEXT[bot.status ?? "available"]}
          </span>
        </div>
        {working ? (
          <button type="button" className="clyra-bots-stop" onClick={onStop}>
            <Square aria-hidden /> Stop
          </button>
        ) : null}
      </header>

      <div className="clyra-bots-conversation__scroll" ref={scrollRef}>
        <div className="clyra-bots-thread">
          {messages.length === 0 && !liveRun ? (
            <div className="clyra-bots-welcome">
              <Monogram name={bot.name} tint={bot.tint} />
              <h2>{bot.name}</h2>
              <p>
                {isChief
                  ? "Ask Chief to coordinate the team — research, design, build or verify anything. Chief plans, delegates to the right specialists and returns one consolidated result."
                  : bot.description || bot.role}
              </p>
              {isChief ? (
                <ul className="clyra-bots-welcome__hints">
                  <li>“Research how we could improve Clyra's marketing and build a new landing page.”</li>
                  <li>“Find the source of this bug and fix it.”</li>
                  <li>“Have QA verify the latest changes.”</li>
                </ul>
              ) : null}
            </div>
          ) : null}

          {messages.map((message, index) => {
            const isLast = index === messages.length - 1;
            const steps = (message.toolCalls ?? []).map(toolStep);
            const isLiveMessage = isLast && working && Boolean(liveRun) && message.role === "assistant";
            return (
              <Fragment key={message.id}>
                {(assignmentsBeforeMessage.get(message.id) ?? []).map((assignment) => (
                  <DelegationCard key={assignment.id} assignment={assignment} bots={bots} />
                ))}
                {message.role === "user" ? (
                  <div style={chatBubbleStyle("user")}>
                    <div className="clyra-user-turn">
                      <div className="clyra-user-message-group flex items-center">
                        <div
                          data-invert-ignore="true"
                          className={
                            "clyra-chat-user-bubble whitespace-pre-wrap"
                            + (message.id === firstUserMessageId ? " clyra-chat-user-bubble--first" : "")
                          }
                          style={userBubbleInnerStyle}
                        >
                          <div className="clyra-chat-user-text">{message.content}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={chatBubbleStyle("assistant")}>
                    <div className="clyra-assistant-column" data-latest={isLast ? "true" : undefined}>
                      {isLiveMessage && liveLabel ? <StatusLine label={liveLabel} /> : null}
                      {isLiveMessage && liveSteps.length ? <ActivitySteps steps={liveSteps} /> : null}
                      {!isLiveMessage && steps.length ? (
                        <ActivityDisclosure
                          icon={<span className="clyra-ai-row__dot" />}
                          label={
                            steps.filter((step) => step.state === "failed").length
                              ? `${steps.length} tool${steps.length === 1 ? "" : "s"} used · ${steps.filter((step) => step.state === "failed").length} failed`
                              : `${steps.length} tool${steps.length === 1 ? "" : "s"} used`
                          }
                        >
                          <ActivitySteps steps={steps} />
                        </ActivityDisclosure>
                      ) : null}
                      {(message.content || isLiveMessage) ? (
                        <AssistantResponse enter={!isLast || !working} streaming={isLiveMessage}>
                          <div style={assistantBubbleInnerStyle}>
                            <MarkdownMessageContent content={isLiveMessage ? (liveRun?.text || message.content) : message.content} />
                          </div>
                        </AssistantResponse>
                      ) : null}
                    </div>
                  </div>
                )}
              </Fragment>
            );
          })}

          {trailingAssignments.map((assignment) => (
            <DelegationCard key={assignment.id} assignment={assignment} bots={bots} />
          ))}

          {working && liveRun && (!messages.length || messages[messages.length - 1].role === "user") ? (
            <div style={chatBubbleStyle("assistant")}>
              <div className="clyra-assistant-column" data-latest="true">
                {liveLabel ? <StatusLine label={liveLabel} /> : null}
                {liveSteps.length ? <ActivitySteps steps={liveSteps} /> : null}
                {liveRun.text ? (
                  <AssistantResponse enter streaming>
                    <div style={assistantBubbleInnerStyle}>
                      <MarkdownMessageContent content={liveRun.text} />
                    </div>
                  </AssistantResponse>
                ) : null}
              </div>
            </div>
          ) : null}

          {approvals
            .filter((approval) => messages.length === 0 || approval.createdAt > (messages[messages.length - 1]?.createdAt ?? 0))
            .map((approval) => (
              <ApprovalCard key={approval.id} approval={approval} onResolve={onResolveApproval} />
            ))}
        </div>
      </div>
    </section>
  );
}
