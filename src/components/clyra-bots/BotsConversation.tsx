import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Check, ShieldAlert, Square, X } from "lucide-react";
import { AI_DURATION, AI_EASE } from "../chat/assistant/motion";
import { ActivityDisclosure } from "../chat/assistant";
import type {
  ClientApproval,
  ClientAssignment,
  ClientBot,
  ClientMessage,
  ClientThread,
  ClientToolCall,
} from "./types";

function Monogram({ name, tint }: { name: string; tint: ClientBot["tint"] }) {
  const letter = (name || "?").trim().charAt(0).toUpperCase() || "?";
  return <span className={`clyra-bots-mono clyra-bots-mono--${tint}`} aria-hidden>{letter}</span>;
}

const STATUS_TEXT: Record<string, string> = {
  available: "Available",
  working: "Working",
  waiting: "Waiting",
  needs_approval: "Needs approval",
  failed: "Failed",
};

function ToolRow({ call }: { call: ClientToolCall }) {
  const running = call.status === "running";
  const failed = call.status === "failed";
  return (
    <li className={`clyra-ai-row${running ? " clyra-ai-row--running" : failed ? " clyra-ai-row--failed" : " clyra-ai-row--done"}`}>
      <span className="clyra-ai-row__icon" aria-hidden>
        <span className="clyra-ai-row__dot" />
      </span>
      <span className="clyra-ai-row__label">
        {running ? (
          <span className="clyra-bots-shimmer">{call.label || call.name}</span>
        ) : (
          call.label || call.name
        )}
        {call.error && !running ? <span className="clyra-agent-meta" title={call.error}>{call.error}</span> : null}
      </span>
    </li>
  );
}

function StreamingToolList({ tools }: { tools: ClientToolCall[] }) {
  const visible = tools.slice(-10);
  return visible.length ? (
    <ul className="clyra-ai-activity" aria-label="Tool activity">
      {visible.map((call) => <ToolRow key={call.id} call={call} />)}
    </ul>
  ) : null;
}

function MessageToolList({ calls }: { calls: ClientToolCall[] }) {
  if (!calls.length) return null;
  const failedCount = calls.filter((call) => call.status === "failed").length;
  const completeCount = calls.filter((call) => call.status === "completed").length;
  return (
    <ActivityDisclosure
      icon={<span className="clyra-ai-row__dot" />}
      label={`${completeCount + failedCount} tool${completeCount + failedCount === 1 ? "" : "s"} used${failedCount ? ` · ${failedCount} failed` : ""}`}
    >
      <ul className="clyra-ai-activity" aria-label="Tool activity">
        {calls.map((call) => <ToolRow key={call.id} call={call} />)}
      </ul>
    </ActivityDisclosure>
  );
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
      </div>
      <div className="clyra-bots-approval__actions">
        <button type="button" onClick={() => onResolve(approval.id, true)}><Check aria-hidden />Allow</button>
        <button type="button" onClick={() => onResolve(approval.id, false)}><X aria-hidden />Decline</button>
      </div>
    </motion.div>
  );
}

function DelegationCard({ assignment, bots }: { assignment: ClientAssignment; bots: ClientBot[] }) {
  const [open, setOpen] = useState(assignment.status !== "completed" && assignment.status !== "failed");
  const assignee = bots.find((bot) => bot.id === assignment.assigneeBotId);
  return (
    <div className="clyra-bots-delegation">
      <button type="button" className="clyra-bots-delegation__head" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span className="clyra-bots-delegation__title">Assigned work</span>
        <span className="clyra-bots-delegation__meta">
          {assignee?.name ?? assignment.assigneeBotId}
          {assignment.attempt > 1 ? ` · round ${assignment.attempt}` : ""}
        </span>
        <span className={`clyra-bots-delegation__badge is-${assignment.status}`}>{assignment.status}</span>
      </button>
      {open ? (
        <div className="clyra-bots-delegation__body">
          <p className="clyra-bots-delegation__objective">{assignment.objective.split("\n")[0]}</p>
          {assignment.status === "completed" && assignment.result ? (
            <div className="clyra-bots-delegation__result">
              <strong>Result</strong>
              <p>{assignment.result.slice(0, 1400)}</p>
              {assignment.evidence?.length ? (
                <ul className="clyra-bots-delegation__evidence">
                  {assignment.evidence.slice(0, 6).map((item, index) => <li key={index}>{item.slice(0, 180)}</li>)}
                </ul>
              ) : null}
            </div>
          ) : assignment.error ? (
            <div className="clyra-bots-delegation__result"><strong>Error</strong><p>{assignment.error}</p></div>
          ) : null}
        </div>
      ) : null}
    </div>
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

  const growthSignal = (thread?.messages.length ?? 0) + (liveRun?.tools.length ?? 0) + (liveRun?.text.length ?? 0);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    if (distance < 320 || working) element.scrollTo({ top: element.scrollHeight });
  }, [growthSignal, bot.id, working]);

  return (
    <section className="clyra-bots-conversation" aria-label={`Conversation with ${bot.name}`}>
      <header className="clyra-bots-conversation__head">
        <Monogram name={bot.name} tint={bot.tint} />
        <div className="clyra-bots-conversation__identity">
          <span className="clyra-bots-conversation__name">{bot.name}</span>
          <span className="clyra-bots-conversation__state">
            <span className={`clyra-bots-status clyra-bots-status--${bot.status ?? "available"}`} />
            {taskLabel && working ? taskLabel.slice(0, 90) : STATUS_TEXT[bot.status ?? "available"]}
          </span>
        </div>
        {working ? (
          <button type="button" className="clyra-bots-stop" onClick={onStop}>
            <Square aria-hidden /> Stop
          </button>
        ) : null}
      </header>

      <div className="clyra-bots-conversation__scroll" ref={scrollRef}>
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

        {messages.map((message) => (
          <Fragment key={message.id}>
            {(assignmentsBeforeMessage.get(message.id) ?? []).map((assignment) => (
              <DelegationCard key={assignment.id} assignment={assignment} bots={bots} />
            ))}
            <div className={`clyra-bots-message clyra-bots-message--${message.role}`}>
              {message.role === "assistant" ? <Monogram name={bot.name} tint={bot.tint} /> : null}
              <div className="clyra-bots-message__body">
                {message.content ? <div className="clyra-bots-message__text">{message.content}</div> : null}
                {message.toolCalls?.length ? <MessageToolList calls={message.toolCalls} /> : null}
              </div>
            </div>
          </Fragment>
        ))}

        {trailingAssignments.map((assignment) => (
          <DelegationCard key={assignment.id} assignment={assignment} bots={bots} />
        ))}

        {approvals
          .filter((approval) => messages.length === 0 || approval.createdAt > (messages[messages.length - 1]?.createdAt ?? 0))
          .map((approval) => (
            <ApprovalCard key={approval.id} approval={approval} onResolve={onResolveApproval} />
          ))}

        {liveRun && (liveRun.text || liveRun.tools.length) ? (
          <div className="clyra-bots-message clyra-bots-message--assistant clyra-bots-message--live">
            <Monogram name={bot.name} tint={bot.tint} />
            <div className="clyra-bots-message__body">
              {liveRun.text ? (
                <div className="clyra-bots-message__text">
                  {liveRun.text}
                  <span className="clyra-bots-caret" aria-hidden />
                </div>
              ) : null}
              <StreamingToolList tools={liveRun.tools} />
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
