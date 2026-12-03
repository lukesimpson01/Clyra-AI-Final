import { useEffect, useRef, useState } from "react";
import { AtSign, ArrowUp, Paperclip, X } from "lucide-react";
import type { ClientBot } from "./types";

interface Attachment {
  id: string;
  name: string;
  text: string | null;
}

export function BotsComposer({ bot, bots, disabled, onSend }: {
  bot: ClientBot | null;
  bots: ClientBot[];
  disabled: boolean;
  onSend: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [filtered, setFiltered] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [sending, setSending] = useState(false);
  const canSend = !disabled && !sending && (text.trim().length > 0 || attachments.length > 0);

  const grow = () => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(180, element.scrollHeight)}px`;
  };

  const handleChange = (value: string) => {
    setText(value);
    const match = value.match(/@([a-zA-Z0-9-]*)$/);
    if (match) {
      setMentionOpen(true);
      setMentionQuery(match[1].toLowerCase());
      setFiltered(bots.filter((candidate) =>
        candidate.name.toLowerCase().includes(match[1].toLowerCase()) && candidate.id !== bot?.id,
      ).map((candidate) => candidate.name).slice(0, 6));
    } else {
      setMentionOpen(false);
    }
  };

  const applyMention = (name: string) => {
    setText((current) => current.replace(/@[a-zA-Z0-9-]*$/, `@${name} `));
    setMentionOpen(false);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      grow();
    });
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
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    try {
      await onSend(payload);
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpen && (event.key === "Enter" || event.key === "Tab")) {
      if (filtered.length) {
        event.preventDefault();
        applyMention(filtered[0]);
      }
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  const attachFiles = (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files).slice(0, 3)) {
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (file.size > 40_000 || !file.type.startsWith("text/")) {
        setAttachments((current) => [...current, { id, name: file.name, text: null }]);
        continue;
      }
      void file.text().then((content) => {
        setAttachments((current) => current.map((attachment) =>
          attachment.id === id ? { ...attachment, text: content } : attachment,
        ));
      }).catch(() => {
        setAttachments((current) => current.map((attachment) =>
          attachment.id === id ? { ...attachment, text: null } : attachment,
        ));
      });
      setAttachments((current) => [...current, { id, name: file.name, text: null }]);
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  useEffect(() => { grow(); }, [text, attachments]);

  return (
    <div className="clyra-bots-composer">
      {attachments.length ? (
        <div className="clyra-bots-composer__attachments" aria-label="Attachments">
          {attachments.map((attachment) => (
            <span key={attachment.id} className="clyra-bots-attachment">
              <Paperclip aria-hidden />
              {attachment.name}
              <button
                type="button"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))}
              >
                <X />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="clyra-bots-composer__shell">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => { handleChange(event.target.value); grow(); }}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={bot ? `Ask ${bot.name}…` : "Ask the team…"}
          aria-label="Message"
          disabled={disabled && !sending}
        />
        {mentionOpen ? (
          <div className="clyra-bots-mentions" role="listbox" aria-label="Mention a bot">
            {filtered.length ? filtered.map((name) => (
              <button key={name} type="button" role="option" onMouseDown={(event) => { event.preventDefault(); applyMention(name); }}>
                <AtSign aria-hidden /> {name}
              </button>
            )) : (
              <span className="clyra-bots-mentions__empty">No other bots match</span>
            )}
          </div>
        ) : null}
        <div className="clyra-bots-composer__bar">
          <span className="clyra-bots-composer__target" aria-hidden>
            {bot?.chiefOfStaff ? "To: Chief — coordinates the team" : `To: ${bot?.name ?? ""}`}
          </span>
          <span className="clyra-bots-composer__spacer" />
          <button
            type="button"
            className="clyra-bots-composer__attach"
            aria-label="Attach a text file"
            title="Attach a text file (its content is included in the message)"
            onClick={() => fileRef.current?.click()}
            disabled={sending}
          >
            <Paperclip />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="text/*"
            multiple
            className="clyra-bots-composer__file"
            onChange={(event) => attachFiles(event.target.files)}
          />
          <button
            type="button"
            className="clyra-bots-composer__send"
            aria-label="Send"
            onClick={() => void send()}
            disabled={!canSend}
          >
            <ArrowUp />
          </button>
        </div>
      </div>
    </div>
  );
}
