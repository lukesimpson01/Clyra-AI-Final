import { Bloub } from "../bloub/Bloub";

/** A bot's Bloub mascot: the same living face the chat welcome shows, tinted
 *  to the bot's colour. In the header it thinks while the agent works; in the
 *  roster and chats it rests. */
export function BotBloub({ color, size = 30, thinking = false, background = "transparent" }: {
  color: string;
  size?: number;
  thinking?: boolean;
  background?: string;
}) {
  return (
    <span className="clyra-bots-bloub" style={{ width: size, height: size }} aria-hidden>
      <Bloub
        state={thinking ? "thinking" : "idle"}
        color={color}
        size={size}
        background={background}
        eyesVisible
        respectReducedMotion
      />
    </span>
  );
}
