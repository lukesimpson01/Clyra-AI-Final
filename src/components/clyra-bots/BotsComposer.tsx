import { useEffect, useRef, useState } from "react";
import { AtSign, Paperclip, X } from "lucide-react";
import { ClyraChatComposerBar } from "../chat/ClyraComposerShell";
import { BotBloub } from "./BotBloub";
import type { ClientBot } from "./types";

interface Attachment {
  id: string;
  name: string;
  text: string | null;
}

/** The Bots composer: the real chat input plus a "To:" target field where you
 *  @-mention one or more bots (chips you can remove), and text-file attach. */
export function BotsComposer({ bots, targets, onTargetsChange, disabled, onSend }: {
  bots: ClientBot[];
  targets: string[];
  onTargetsChange: (ids: string[]) => void;
  disabled: boolean;
  onSend: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const canSend = !disabled && !sending && (text.trim().length > 0 || attachments.length > 0);

  const targetBots = bots.filter((bot) => targets.includes(bot.id));

  const mentionMatches = (query: string) =>
    bots.filter((candidate) =>
      candidate.name.toLowerCase().includes(query.toLowerCase()) && !targets.includes(candidate.id),
    ).map((candidate) => candidate.id).slice(0, 6);

  const addTarget = (botId: string) => {
    if (!targets.includes(botId)) onTargetsChange([...targets, botId]);
    setMentionOpen(false);
    setMentionQuery("");
  };

  const removeTarget = (botId: string) => {
    onTargetsChange(targets.filter((id) => id !== botId));
  };

  const handleTargetInput = (value: string) => {
    const match = value.match(/@?([a-zA-Z0-9 -]*)$/);
    const q = match ? match[1].trim() : "";
    if (value.endsWith("@") || (match && match[0].length > 0)) {
      setMentionOpen(true);
      setMentionQuery(q);
    } else {
      setMentionOpen(false);
    }
  };

  const send = async () => {
    if (!canSend) return;
    let payload = text.trim();
    for (const attachment of attachments) {
      payload += attachment.text != null
        ? `\n\n[Attached file: ${attachment.name}]\n${attachment.text.slice(0, 12_000)}`
        : `\n\n[Attached file: ${attachment.name} — binary files cannot be read inline]`;
    }
    setSending(true);
    setText("");
    setAttachments([]);
    try {
      await onSend(payload);
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  const attachFiles = (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files).slice(0, 3)) {
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setAttachments((current) => [...current, { id, name: file.name, text: null }]);
      if (file.size <= 40_000 && file.type.startsWith("text/")) {
        void file.text().then((content) => {
          setAttachments((current) => current.map((attachment) =>
            attachment.id === id ? { ...attachment, text: content } : attachment,
          ));
        }).catch(() => undefined);
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  useEffect(() => () => undefined, []);

  return (
    <div className="clyra-bots-composer">
      {attachments.length ? (
        <div className="clyra-bots-composer__attachments" aria-label="Attachments">
          {attachments.map((attachment) => (
            <span key={attachment.id} className="clyra-bots-attachment">
              <Paperclip aria-hidden />
              {attachment.name}
              <button type="button" aria-label={`Remove ${attachment.name}`} onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))}>
                <X />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="clyra-bots-composer__targets">
        <span className="clyra-bots-composer__targets-label">To:</span>
        {targetBots.map((bot) => (
          <span key={bot.id} className="clyra-bots-target">
            <BotBloub color={bot.color} size={16} />
            {bot.name}
            <button type="button" aria-label={`Remove ${bot.name}`} onClick={() => removeTarget(bot.id)}><X /></button>
          </span>
        ))}
        <input
          className="clyra-bots-composer__target-input"
          value={mentionQuery}
          onChange={(event) => handleTargetInput(event.target.value)}
          onFocus={() => setMentionOpen(true)}
          placeholder={targets.length ? "Add…" : "Mention a bot…"}
          aria-label="Who to talk to"
        />
        {mentionOpen ? (
          <div className="clyra-bots-mentions" role="listbox" aria-label="Mention a bot">
            {mentionMatches(mentionQuery).length ? mentionMatches(mentionQuery).map((id) => {
              const bot = bots.find((candidate) => candidate.id === id)!;
              return (
                <button key={id} type="button" role="option" onMouseDown={(event) => { event.preventDefault(); addTarget(id); }}>
                  <BotBloub color={bot.color} size={16} /> {bot.name}
                </button>
              );
            }) : (
              <span className="clyra-bots-mentions__empty">No other bots match</span>
            )}
          </div>
        ) : null}
      </div>

      <div className="clyra-bots-composer__bar">
        <ClyraChatComposerBar
          text={text}
          onTextChange={setText}
          onSubmit={() => void send()}
          onKeyDown={onKeyDown}
          placeholder={targets.length ? `Message ${targetBots.map((bot) => bot.name).join(", ")}…` : "Message the team…"}
          disabled={disabled && !sending}
          textareaRef={textareaRef}
        />
        <input ref={fileRef} type="file" accept="text/*" multiple className="clyra-bots-composer__file" onChange={(event) => attachFiles(event.target.files)} />
      </div>
      <div className="clyra-bots-composer__meta">
        <button type="button" className="clyra-bots-composer__attach" aria-label="Attach a text file" title="Attach a text file" onClick={() => fileRef.current?.click()} disabled={sending}>
          <Paperclip /><span>Attach</span>
        </button>
        <span className="clyra-bots-composer__hint">Enter to send · Shift+Enter for a new line</span>
      </div>
    </div>
  );
}
