/**
 * Screen Companion: ask about the screen, point to where to click, or take control. Clyra's own light design language,
 * wired to the Electron overlay, guide pointer and control.
 */
import { useCallback, useState } from "react";
import { MonitorSmartphone, MessageCircle, Camera, Mic, Crosshair, MousePointerClick } from "lucide-react";
import { cn } from "../lib/utils";
import { getElectronDesktop } from "../lib/electron-runtime";
import { VoiceWaveform } from "./voice/VoiceWaveform";

type Message = { id: string; role: "user" | "assistant" | "system"; text: string; vision?: string };

function speakReply(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text.replace(/[`*_#]/g, " ").slice(0, 600));
  utter.rate = 1.02;
  utter.pitch = 1;
  utter.volume = 0.96;
  window.speechSynthesis.speak(utter);
}

export default function ScreenCompanionWorkspace() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "system",
      text: "Guide points without clicking; Control moves your cursor.",
    },
    {
      id: "hello",
      role: "assistant",
      text: "Ask what you’re looking at, or say “show me where to click” and I’ll point with a visible cursor.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"talk" | "message">("talk");
  const [demoMode, setDemoMode] = useState<"off" | "guide" | "ai" | "user">("off");
  const [pointer, setPointer] = useState<{ x: number; y: number; label: string } | null>(null);
  const [listeningDemo, setListeningDemo] = useState(false);
  const desktop = getElectronDesktop();

  const ask = useCallback(async () => {
    const question = input.trim();
    if (!question || busy) return;
    setInput("");
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: question }]);
    setBusy(true);
    try {
      const screenCtx =
        typeof window !== "undefined" && (window as Window & { __companionScreenContext?: { visionSummary?: string; ocrText?: string } }).__companionScreenContext;
      const response = await fetch("/api/companion/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          // Only send a visionSummary when one is genuinely available. The
          // server's offline fallback treats any summary over 40 chars as
          // real screen content and echoes it back verbatim — a placeholder
          // sentence here previously satisfied that check and got returned
          // as the "answer" to unrelated questions instead of the real one.
          visionSummary: screenCtx?.visionSummary || "",
          ocrText: screenCtx?.ocrText || "",
        }),
      });
      const payload = await response.json();
      const text = String(
        payload.text || payload?.choices?.[0]?.message?.content || payload.error || "No reply",
      );
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: "assistant", text }]);
      if (/\b(where|point|show me|click|press|tap|guide)\b/i.test(question)) {
        setDemoMode("guide");
        setPointer({ x: 58, y: 42, label: "Look here" });
      }
      if (mode === "talk") speakReply(text);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: error instanceof Error ? error.message : "Companion failed",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }, [busy, input, mode]);

  const quiet = "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-[#5C6069] transition-colors hover:bg-[#F1F2F4] hover:text-[#15171C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1E6FFF]/60";
  const on = "bg-[#EAF1FF] text-[#1E6FFF] hover:bg-[#EAF1FF] hover:text-[#1E6FFF]";
  const talking = messages.length <= 2;
  return (
    <div
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-white text-[#15171C]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif' }}
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[760px] flex-1 flex-col px-6 pb-6 pt-[88px]">
        <header className={cn("shrink-0 text-center transition-all duration-300", talking ? "pb-8" : "pb-4")}>
          <h1 className={cn("font-semibold tracking-[-0.026em] transition-all duration-300", talking ? "text-[28px]" : "text-[18px]")}>Screen Companion</h1>
          {talking ? (
            <p className="mx-auto mt-2 max-w-[460px] text-[14px] leading-[1.55] text-[#63676F]">
              Ask about what is on your screen. Clyra can point to where to click, or take the controls when you say so.
            </p>
          ) : null}
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-4" aria-live="polite">
          {messages.filter((message) => message.id !== "welcome").map((message) => (
            message.role === "user" ? (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[80%] rounded-[20px] bg-[#F1F2F4] px-4 py-2.5 text-[14.5px] leading-[1.5]">{message.text}</div>
              </div>
            ) : (
              <p key={message.id} className={cn("text-[15px] leading-[1.62]", message.role === "system" && "text-[13px] text-[#8A919E]")}>{message.text}</p>
            )
          ))}
          {busy ? (
            <div className="flex items-center gap-2 text-[13px] text-[#8A919E]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1E6FFF]" />
              Looking
            </div>
          ) : null}
        </div>

        <div className="shrink-0">
          {listeningDemo ? (
            <div className="mb-2 flex justify-center">
              <VoiceWaveform level={0.35} active compact />
            </div>
          ) : null}
          <div className="rounded-[28px] bg-white shadow-[0_1px_2px_rgba(16,18,24,.04),0_10px_28px_-14px_rgba(16,18,24,.14)] ring-1 ring-black/[0.06] transition-shadow focus-within:shadow-[0_14px_34px_-14px_rgba(16,18,24,.18)] focus-within:ring-[#1E6FFF]/45">
            <textarea
              value={input}
              rows={2}
              placeholder={mode === "message" ? "Message about your screen" : "Ask about your screen, or how to click something"}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void ask();
                }
              }}
              className="block min-h-[56px] w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15px] leading-[1.5] outline-none placeholder:text-[#9AA0AB]"
            />
            <div className="flex items-center gap-1 px-3 pb-3">
              <button
                type="button"
                className={cn(quiet, mode === "talk" && on)}
                onClick={() => { setMode("talk"); setListeningDemo(true); }}
              >
                <Mic className="h-3.5 w-3.5" /> Talk
              </button>
              <button
                type="button"
                className={cn(quiet, mode === "message" && on)}
                onClick={() => { setMode("message"); setListeningDemo(false); if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }}
              >
                <MessageCircle className="h-3.5 w-3.5" /> Message
              </button>
              <span className="mx-1 h-4 w-px bg-black/[0.08]" aria-hidden />
              <button
                type="button"
                className={quiet}
                onClick={() => setMessages((prev) => [...prev, { id: `s-${Date.now()}`, role: "system", text: "Looking at your screen needs the desktop app: open the overlay to let Clyra see it." }])}
              >
                <Camera className="h-3.5 w-3.5" /> See
              </button>
              <button
                type="button"
                className={cn(quiet, demoMode === "guide" && on)}
                onClick={() => {
                  setDemoMode("guide");
                  setPointer({ x: 62, y: 48, label: "Click here" });
                  setMessages((prev) => [...prev, { id: `g-${Date.now()}`, role: "assistant", text: "I'm pointing at where to click. This is only a visual guide — I haven't taken control." }]);
                }}
              >
                <Crosshair className="h-3.5 w-3.5" /> Guide
              </button>
              <button
                type="button"
                className={cn(quiet, (demoMode === "ai" || demoMode === "user") && on)}
                onClick={() => { setDemoMode("ai"); setPointer({ x: 40, y: 55, label: "Working" }); }}
              >
                <MousePointerClick className="h-3.5 w-3.5" /> Control
              </button>
              <span className="flex-1" />
              {desktop ? (
                <button type="button" className={quiet} onClick={() => void desktop?.companion?.toggle?.()} title="Open the overlay (⌘⇧J)">
                  <MonitorSmartphone className="h-3.5 w-3.5" /> Overlay
                </button>
              ) : null}
              <button
                type="button"
                disabled={!input.trim() || busy}
                onClick={() => void ask()}
                aria-label="Send"
                className="ml-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#1E6FFF] text-white transition-opacity disabled:opacity-35"
              >
                ↑
              </button>
            </div>
          </div>
          <p className="mt-3 text-center text-[12px] text-[#9AA0AB]">⌘⇧J opens the overlay · Guide only points · Control moves your cursor</p>
        </div>
      </div>

      {/* Guide / control cursor preview */}
      {pointer && demoMode !== "off" ? (
        <div
          className="companion-agent-cursor pointer-events-none absolute z-40"
          style={{ left: `${pointer.x}%`, top: `${pointer.y}%` }}
          data-testid="companion-guide-cursor"
        >
          <span className="companion-agent-cursor__halo" aria-hidden />
          <svg className="companion-agent-cursor__arrow" viewBox="0 0 28 32" aria-hidden>
            <path d="M4.62 2.72C3.09 1.91 1.57 3.43 2.39 4.96l8.36 16.3c.75 1.47 2.87 1.39 3.5-.13l2.69-6.51 6.51-2.69c1.52-.63 1.6-2.75.13-3.5L4.62 2.72Z" />
          </svg>
          {demoMode === "guide" ? <span className="companion-agent-cursor__click" aria-hidden /> : null}
          <div
            className={cn(
              "companion-agent-cursor__label inline-block max-w-[220px] truncate rounded-[7px] px-2.5 py-1 text-[11px] font-semibold text-white shadow-[0_6px_18px_rgba(0,0,0,.28)]",
              demoMode === "guide" ? "bg-[#1d4ed8]" : "bg-[#171817]",
            )}
          >
            {pointer.label}
          </div>
        </div>
      ) : null}

      {demoMode === "ai" || demoMode === "user" ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-40 flex justify-center">
          <div className="pointer-events-auto flex h-[30px] max-w-[min(420px,92%)] items-stretch overflow-hidden rounded-[8px] bg-[#171817] text-[11px] font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,.28)]">
            <div className="flex min-w-0 flex-1 items-center gap-2 px-3">
              <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-white/80" />
              <span className="min-w-0 truncate text-white/90">
                {demoMode === "user" ? "You have control" : "AI has control"}
              </span>
            </div>
            {demoMode === "user" ? (
              <button
                type="button"
                onClick={() => setDemoMode("ai")}
                className="shrink-0 border-l border-white/15 px-3 text-[10.5px] font-semibold text-white/90 hover:bg-white/10"
              >
                Resume AI
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDemoMode("user")}
                className="shrink-0 border-l border-white/15 px-3 text-[10.5px] font-semibold text-white/90 hover:bg-white/10"
              >
                Take control
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setDemoMode("off");
                setPointer(null);
              }}
              className="shrink-0 bg-[#dd5e58] px-3 text-[10.5px] font-semibold text-white hover:brightness-110"
            >
              Stop
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
