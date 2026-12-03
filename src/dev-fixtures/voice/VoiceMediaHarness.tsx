import { useEffect, useRef, useState } from "react";
import { VoiceMediaSurface, type VoiceMediaCapture, type VoiceMediaSnapshot } from "../../components/voice/VoiceMediaSurface";

/**
 * Dev-only: runs the real capture code (single frame, and the burst contact sheet) against an animated canvas standing in
 * for a shared screen, so frame size, byte size and layout can be measured without a camera or a screen picker.
 */
export default function VoiceMediaHarness() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureRef = useRef<VoiceMediaCapture | null>(null);
  const [stream, setStream] = useState<Promise<MediaStream> | null>(null);
  const [out, setOut] = useState<{ label: string; snap: VoiceMediaSnapshot; ms: number } | null>(null);

  useEffect(() => {
    document.getElementById("clyra-preboot-surface")?.remove();
    const canvas = canvasRef.current!;
    canvas.width = 1920; canvas.height = 1080;
    const ctx = canvas.getContext("2d")!;
    let frame = 0;
    let raf = 0;
    const draw = () => {
      frame += 1;
      ctx.fillStyle = "#f6f7f9"; ctx.fillRect(0, 0, 1920, 1080);
      ctx.fillStyle = "#15171c"; ctx.font = "56px system-ui"; ctx.fillText("Terminal — build failed", 80, 120);
      ctx.font = "30px ui-monospace"; ctx.fillStyle = "#b3382f"; ctx.fillText("TypeError: Cannot read properties of undefined (reading 'map')", 80, 200);
      ctx.fillStyle = "#1e6fff"; ctx.beginPath(); ctx.arc(200 + (frame * 6) % 1500, 640, 70, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#15171c"; ctx.font = "40px system-ui"; ctx.fillText("frame " + frame, 80, 1000);
      raf = requestAnimationFrame(draw);
    };
    draw();
    setStream(Promise.resolve(canvas.captureStream(15)));
    return () => cancelAnimationFrame(raf);
  }, []);

  const run = async (label: string, burst: boolean) => {
    const cap = captureRef.current;
    if (!cap) { setOut(null); return; }
    const t0 = performance.now();
    const snap = burst ? await cap.burst?.(4, 1500) : cap();
    if (snap) setOut({ label, snap, ms: Math.round(performance.now() - t0) });
  };

  return (
    <div style={{ padding: 16, font: "13px system-ui", display: "grid", gap: 10 }}>
      <canvas ref={canvasRef} style={{ display: "none" }} />
      <div style={{ display: "flex", gap: 8 }}>
        <button id="single" onClick={() => void run("single", false)}>single frame</button>
        <button id="burst" onClick={() => void run("burst", true)}>burst (4 frames / 1.5s)</button>
      </div>
      <div style={{ width: 480, height: 270, position: "relative" }}>
        <VoiceMediaSurface mode="screen" lowPower={false} onStop={() => undefined} screenRequest={stream} onCaptureChange={(c) => { captureRef.current = c; }} />
      </div>
      {out ? (
        <div id="result" data-label={out.label} data-frames={out.snap.frames} data-w={out.snap.width} data-h={out.snap.height} data-kb={Math.round(out.snap.image.length * 0.75 / 1024)} data-ms={out.ms}>
          <p>{out.label}: {out.snap.width}×{out.snap.height}, {out.snap.frames} frame(s), ≈{Math.round(out.snap.image.length * 0.75 / 1024)} KB, {out.ms} ms</p>
          <img src={out.snap.image} alt="captured" style={{ maxWidth: 640, border: "1px solid #ddd" }} />
        </div>
      ) : null}
    </div>
  );
}
