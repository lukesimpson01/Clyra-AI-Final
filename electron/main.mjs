import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import { copyFileSync, existsSync, openSync, promises as fs, statSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import dotenv from "dotenv";
import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, screen, session, shell, systemPreferences, Tray, WebContentsView } from "electron";
import { MusicLevel } from "./music-level.mjs";
import { initAnywhereSettings, isAnywhereEnabled, isFlowBackgroundEnabled, setAnywhereEnabled, setFlowBackgroundEnabled } from "./anywhere-settings.mjs";

/** Stay alive in the tray (window closed / quit from the Dock) — Anywhere OR Flow background. */
const keepRunningInBackground = () => isAnywhereEnabled() || isFlowBackgroundEnabled();
import { ChromiumBrowserManager } from "./browser-manager.mjs";
import { ChromiumSurfaceManager } from "./surface-manager.mjs";
import { DictationManager } from "./dictation-manager.mjs";
import { HOTKEY_PRESETS } from "./dictation-hotkey.mjs";
import { FlowEngine } from "./flow-engine.mjs";
import { FlowNative } from "./flow-native.mjs";
import { SmartToolbarManager } from "./smart-toolbar-manager.mjs";
import { GoogleWorkspaceManager } from "./google-workspace-manager.mjs";
import { SpotifyManager } from "./spotify-manager.mjs";
import { SpotifyPlayerHost } from "./spotify-player.mjs";
import { DeepResearchManager } from "./deep-research-manager.mjs";
import { LocalMemoryManager } from "./local-memory-manager.mjs";
import { ScreenCaptureService } from "./screen-capture.mjs";
import { DesktopControlService } from "./desktop-control.mjs";
import { ComputerRun } from "./computer-run.mjs";
import { ScreenShareIndicator } from "./screenshare-indicator.mjs";
import { HotkeyManager } from "./hotkeys.mjs";
import { pickGuideTarget } from "./companion-guide.mjs";
import { ComputerOverlay } from "./computer-overlay.mjs";
import { CompanionManager } from "./companion-manager.mjs";
import { collectCareSnapshot } from "./care-manager.mjs";

const execFileAsync = promisify(execFile);

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..");
// OAuth credentials stay in the local ignored .env / .env.local files and are
// only read by this Electron main process. They are deliberately never sent
// over IPC. `.env.local` is loaded second (and overrides `.env`), matching
// the same convention Vite uses for the renderer's own env files.
dotenv.config({ path: path.join(projectRoot, ".env"), quiet: true });
dotenv.config({ path: path.join(projectRoot, ".env.local"), quiet: true, override: true });
const isDevelopment = process.env.CLYRA_ELECTRON_DEV === "1";
const appPort = Number(process.env.CLYRA_DESKTOP_PORT || 31_415);
const cdpPort = Number(process.env.CLYRA_CDP_PORT || 9_223);
let bridgePort = Number(process.env.CLYRA_BROWSER_BRIDGE_PORT || 9_224);

/** First free loopback port from `start`: a second Clyra instance (or a leftover one) must not crash the bridge. */
async function firstFreePort(start) {
  const { createServer } = await import("node:net");
  for (let port = start; port < start + 20; port += 1) {
    const free = await new Promise((resolve) => {
      const probe = createServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    if (free) return port;
  }
  return start;
}
const bridgeToken = crypto.randomBytes(24).toString("hex");
// Capability token for the local Express service (server.ts). Minted fresh
// per launch, passed to the sidecar via env, and cookied onto the UI origin
// before load — see lib/security/service-token.ts for the full boundary.
const serviceToken = crypto.randomBytes(32).toString("hex");

app.setName("Clyra");
// QA and support launches can use an isolated profile without touching a
// person's active Clyra session or its persistent browser profile.
if (process.env.CLYRA_USER_DATA_DIR) {
  app.setPath("userData", path.resolve(process.env.CLYRA_USER_DATA_DIR));
}
nativeTheme.themeSource = "light";

// Started through LaunchServices (npm run desktop:dev on macOS) the working directory is "/": use the project folder.
try { if (process.cwd() === "/") process.chdir(app.getAppPath()); } catch { /* keep the default */ }
app.commandLine.appendSwitch("remote-debugging-address", "127.0.0.1");
app.commandLine.appendSwitch("remote-debugging-port", String(cdpPort));
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");
app.commandLine.appendSwitch("ignore-gpu-blocklist");

let mainWindow = null;
let uiView = null;
let browserManager = null;

let locationRequest = null;
async function getPreciseLocation(timeoutSeconds) {
  if (process.platform !== "darwin") return { ok: false, error: "unsupported" };
  if (locationRequest) return locationRequest;
  locationRequest = (async () => {
    const helperRoot = path.join(projectRoot, "native", "location-helper");
    const appPath = path.join(helperRoot, "Clyra Location.app");
    if (!existsSync(path.join(appPath, "Contents", "MacOS", "clyra-location"))) {
      await new Promise((resolve) => execFile("/bin/sh", [path.join(helperRoot, "build.sh")], { timeout: 180_000 }, () => resolve(undefined)));
    }
    if (!existsSync(appPath)) return { ok: false, error: "unavailable" };
    const out = path.join(tmpdir(), `clyra-location-${process.pid}-${Date.now()}.json`);
    await new Promise((resolve) => execFile("/usr/bin/open", ["-W", "-n", "-g", "--stdout", out, appPath, "--args", String(timeoutSeconds)], { timeout: (timeoutSeconds + 8) * 1000 }, () => resolve(undefined)));
    try {
      const text = await fs.readFile(out, "utf8");
      await fs.unlink(out).catch(() => {});
      const parsed = JSON.parse(text.trim().split("\n").pop() || "{}");
      return parsed && typeof parsed === "object" ? parsed : { ok: false, error: "unavailable" };
    } catch {
      return { ok: false, error: "timeout" };
    }
  })().finally(() => { locationRequest = null; });
  return locationRequest;
}

let surfaceManager = null;
let dictationManager = null;
let hotkeyManager = null;
let notchPanelOpen = false;
let flowEngine = null;
let flowNative = null;
let forceQuit = false;
let fullBootPromise = null;
// Opened by the login item (or --background): bring up only Clyra Flow, no window, no service.
const backgroundLaunch = process.argv.includes("--background") || Boolean(app.getLoginItemSettings?.().wasOpenedAtLogin);
let smartToolbarManager = null;
let googleWorkspaceManager = null;
let spotifyManager = null;
let spotifyPlayerHost = null;
let deepResearchManager = null;
let localMemoryManager = null;
let companionManager = null;
let screenCaptureService = null;
let desktopControlService = null;
let computerRun = null;
let computerOverlay = null;
const COMPUTER_STOP_SHORTCUT = "Alt+Escape";

/** One typed, versioned event reaches Clyra chat, the control bar and the Notch. */
function publishComputerEvent(event) {
  try { if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.send("computer:event", event); } catch { /* window closing */ }
  const state = event.state || {};
  dictationManager?.notch?.send({
    t: "computer", event: event.type, status: state.status, goal: state.goal, message: state.message || "", app: state.app || "",
    summary: state.summary || "", error: state.error || "", plan: state.plan || [],
    steps: (state.steps || []).slice(-24).map((step) => ({ id: step.id, kind: step.kind, label: step.label, app: step.app || "", status: step.status, detail: step.detail || "" })),
  });
  if (event.type === "run.started") {
    try { if (!globalShortcut.register(COMPUTER_STOP_SHORTCUT, () => void computerRun?.stop())) console.warn("[computer] emergency stop shortcut unavailable"); } catch { /* unavailable */ }
  } else if (event.type === "run.ended") {
    try { globalShortcut.unregister(COMPUTER_STOP_SHORTCUT); } catch { /* ignore */ }
  }
}

async function handleComputerCommand(action, payload = {}) {
  if (!computerRun) return { ok: false, error: "Computer use is not ready." };
  switch (action) {
    case "start": return computerRun.start(payload.goal);
    case "pause": return computerRun.pause();
    case "resume": return computerRun.resume();
    case "human-done": return computerRun.resume({ fromHuman: true });
    case "stop": return computerRun.stop();
    case "message": return computerRun.sendMessage(payload.text);
    case "state": return { ok: true, state: computerRun.getState() };
    default: return { ok: false, error: "Unknown computer command." };
  }
}
let serviceProcess = null;
let notchLaunched = false;
let serviceLaunchError = null;
let serviceFallbackStarted = false;
let bridgeServer = null;
let quitting = false;
let createWindowPromise = null;
let anywhereTray = null;
let bootPromise = null;
let ipcRegistered = false;
let nativeManagersDestroyed = false;

/**
 * Clyra Anywhere's background lifecycle. Reused three times: once at boot (a
 * fresh launch with the setting already on), once whenever the setting is
 * toggled from a running app, and once from the close handler below (which
 * needs to know, at the moment the window closes, whether to survive).
 *
 * A tray icon exists only while the feature is on. It is the whole reason a
 * hidden background process is legible to the user at all — without it,
 * closing every window would leave a Clyra process running with no visible
 * way to reach it or quit it, which is not "runs in the background," it is
 * a leak.
 */
let rebuildTrayMenu = null;
function syncAnywhereTray() {
  const enabled = keepRunningInBackground();
  // Start hidden at login so the dictation hotkey is ready the moment you sit down.
  if (app.isPackaged) {
    try { app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true, args: enabled ? ["--background"] : [] }); } catch { /* unsupported platform */ }
  }
  if (!enabled) {
    anywhereTray?.destroy();
    anywhereTray = null;
    return;
  }
  if (anywhereTray) return;
  try {
    const iconPath = path.join(here, "..", "build", "icon.png");
    const icon = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
    anywhereTray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
    anywhereTray.setToolTip("Clyra — running in the background");
    const rebuildMenu = () => {
      anywhereTray?.setContextMenu(Menu.buildFromTemplate([
        { label: "Open Clyra", click: () => void showOrCreateWindow() },
        { label: `Dictation: ${dictationManager ? dictationManager.hotkeyInfo().hotkey : "starting…"}`, enabled: false },
        {
          label: "Dictation hotkey",
          submenu: HOTKEY_PRESETS.map((preset) => ({
            label: preset.label,
            type: "radio",
            checked: dictationManager?.hotkeyPreset?.id === preset.id,
            click: () => { dictationManager?.applyHotkey(preset.id); rebuildTrayMenu?.(); },
          })),
        },
        { label: "Reset dictation", click: () => dictationManager?.forceReset() },
        { type: "separator" },
        {
          label: "Keep dictation running in the background",
          type: "checkbox",
          checked: isFlowBackgroundEnabled(),
          click: (item) => {
            setFlowBackgroundEnabled(item.checked);
            syncAnywhereTray();
          },
        },
        {
          label: "Clyra Anywhere",
          type: "checkbox",
          checked: isAnywhereEnabled(),
          click: (item) => {
            setAnywhereEnabled(item.checked);
            syncAnywhereTray();
            if (uiView && !uiView.webContents.isDestroyed()) {
              uiView.webContents.send("anywhere:state", { enabled: item.checked });
            }
          },
        },
        { type: "separator" },
        { label: "Quit Clyra Completely", click: () => { forceQuit = true; app.quit(); } },
      ]));
    };
    rebuildTrayMenu = rebuildMenu;
    rebuildMenu();
    anywhereTray.on("click", () => void showOrCreateWindow());
  } catch (error) {
    console.warn("[anywhere] could not create tray icon:", error);
  }
}

async function showOrCreateWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  try {
    await ensureFullBoot();
    await createWindow();
  } catch (error) {
    console.error("[boot] could not open Clyra:", error);
    dialog.showErrorBox("Clyra could not open", error instanceof Error ? error.message : String(error));
    return;
  }
  app.dock?.show?.();
  mainWindow?.show();
  mainWindow?.focus();
}

/**
 * Send a Clyra-wide shortcut after restoring the desktop window. Electron's
 * global shortcuts also fire while another app owns the keyboard, so merely
 * sending an IPC event to a hidden renderer made Cmd/Ctrl+J and Cmd/Ctrl+K
 * feel broken outside Clyra.
 */
async function activateClyraShortcut(channel) {
  // Fast path: Clyra is already in front, so there is nothing to restore — send the chord straight to the page.
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused() && uiView && !uiView.webContents.isDestroyed()) {
    let onShellPage = true;
    try { const path_ = new URL(uiView.webContents.getURL()).pathname; onShellPage = !(path_ === "/notes" || path_.startsWith("/notes/")); } catch { /* fall through to the full path */ }
    if (onShellPage) { uiView.webContents.focus(); uiView.webContents.send(channel); return; }
  }
  await showOrCreateWindow();
  const contents = uiView?.webContents;
  if (!contents || contents.isDestroyed()) return;
  mainWindow?.show();
  mainWindow?.focus();
  // Notes is a dedicated document loaded in the same UI WebContents. It does
  // not mount the React IPC listeners, so route global app chords back to the
  // shell directly instead of sending an event that no page can receive.
  try {
    const current = new URL(contents.getURL());
    if (current.pathname === "/notes" || current.pathname.startsWith("/notes/")) {
      current.pathname = "/";
      current.search = channel === "taskview:toggle" || channel === "taskview:all" ? "?taskview=1" : "?launcher=1";
      current.hash = "";
      await contents.loadURL(current.toString());
      return;
    }
  } catch {
    // A malformed transient URL is not a reason to suppress a global chord.
  }
  contents.focus();
  contents.send(channel);
}

/** Restart Clyra. In development it is started through LaunchServices (see tools/electron-dev.mjs), so the new copy is too. */
/** A small chooser listing the screens and windows that can be shared, as Windows.Graphics.Capture's picker does. */
function chooseCaptureSource(sources) {
  return new Promise((resolve) => {
    const usable = sources.filter((item) => item.name && !/^clyra$/i.test(item.name));
    if (!usable.length) { resolve(null); return; }
    const win = new BrowserWindow({
      width: 720, height: 520, minWidth: 520, minHeight: 380, title: "Share your screen", show: false, parent: mainWindow || undefined, modal: Boolean(mainWindow),
      autoHideMenuBar: true, backgroundColor: "#ffffff", fullscreenable: false, minimizable: false,
      webPreferences: { preload: path.join(here, "capture-picker-preload.cjs"), sandbox: false, contextIsolation: true },
    });
    let settled = false;
    const finish = (id) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener("capture-picker:choose", onChoose);
      try { if (!win.isDestroyed()) win.close(); } catch { /* gone */ }
      resolve(id ? usable.find((item) => item.id === id) || null : null);
    };
    const onChoose = (event, id) => { if (event.sender === win.webContents) finish(id); };
    ipcMain.on("capture-picker:choose", onChoose);
    win.on("closed", () => finish(null));
    void win.loadFile(path.join(here, "capture-picker.html")).then(() => {
      const list = usable.map((item) => ({ id: item.id, name: item.name, kind: item.id.startsWith("screen") ? "screen" : "window", thumb: item.thumbnail.toDataURL() }));
      void win.webContents.executeJavaScript(`window.__sources(${JSON.stringify(list)})`).then(() => win.show());
    });
  });
}

function restartClyra() {
  if (app.isPackaged) { app.relaunch(); app.exit(0); return; }
  const bundle = process.execPath.split("/Contents/MacOS/")[0];
  const envArgs = Object.entries(process.env).filter(([key, value]) => value !== undefined && !/[\n\r]/.test(String(value)) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)).flatMap(([key, value]) => ["--env", `${key}=${value}`]);
  spawn("open", ["-n", ...envArgs, "-a", bundle, "--args", app.getAppPath()], { detached: true, stdio: "ignore" }).unref();
  setTimeout(() => app.exit(0), 400);
}

function destroyNativeManagers() {
  try { hotkeyManager?.destroy(); } catch { /* shutting down */ }
  if (nativeManagersDestroyed) return;
  nativeManagersDestroyed = true;
  try { browserManager?.destroy(); } catch (error) { console.warn("[browser] teardown failed:", error); }
  try { surfaceManager?.destroy(); } catch (error) { console.warn("[surface] teardown failed:", error); }
  try { dictationManager?.destroy(); flowNative?.destroy(); flowEngine?.stop(); } catch (error) { console.warn("[dictation] teardown failed:", error); }
  try { smartToolbarManager?.destroy(); } catch (error) { console.warn("[smart-toolbar] teardown failed:", error); }
  try { void computerRun?.stop(); computerOverlay?.destroy(); } catch (error) { console.warn("[computer] teardown failed:", error); }
  try { companionManager?.destroy(); } catch (error) { console.warn("[companion] teardown failed:", error); }
  dictationManager = null;
  smartToolbarManager = null;
  companionManager = null;
  googleWorkspaceManager?.finishAuth?.();
  googleWorkspaceManager = null;
  spotifyManager?.finishAuth?.();
  spotifyPlayerHost?.dispose();
  spotifyManager = null;
  deepResearchManager = null;
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(payload));
}

function reportDesktopLifecycle(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  void fs.appendFile(path.join(app.getPath("userData"), "desktop-runtime.log"), line, "utf8").catch(() => undefined);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error("Bridge request is too large.");
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

async function startBrowserBridge() {
  if (!process.env.CLYRA_BROWSER_BRIDGE_PORT) bridgePort = await firstFreePort(bridgePort);
  bridgeServer = http.createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${bridgeToken}`) {
      sendJson(response, 401, { ok: false, error: "Unauthorized" });
      return;
    }
    try {
      const url = new URL(request.url || "/", `http://127.0.0.1:${bridgePort}`);
      const body = request.method === "GET" ? {} : await readJson(request);
      if (request.method === "GET" && url.pathname === "/state") {
        sendJson(response, 200, { ok: true, state: browserManager?.getState() });
      } else if (request.method === "GET" && url.pathname === "/frame") {
        const frame = await browserManager.captureFrame();
        response.writeHead(200, {
          "content-type": "image/jpeg",
          "cache-control": "no-store, max-age=0",
        });
        response.end(frame);
      } else if (request.method === "POST" && url.pathname === "/tabs") {
        const tab = await browserManager.createTab(body.url, { activate: body.activate !== false });
        sendJson(response, 200, { ok: true, tabId: tab.id, state: browserManager.getState() });
      } else if (request.method === "POST" && url.pathname === "/tabs/activate") {
        sendJson(response, 200, { ok: true, state: browserManager.activateTab(body.id) });
      } else if (request.method === "POST" && url.pathname === "/tabs/close") {
        sendJson(response, 200, { ok: true, state: await browserManager.closeTab(body.id) });
      } else if (request.method === "POST" && url.pathname === "/tabs/duplicate") {
        await browserManager.duplicateTab(body.id);
        sendJson(response, 200, { ok: true, state: browserManager.getState() });
      } else if (request.method === "POST" && url.pathname === "/tabs/restore") {
        sendJson(response, 200, { ok: true, state: await browserManager.restoreClosedTab() });
      } else if (request.method === "POST" && url.pathname === "/agent") {
        sendJson(response, 200, { ok: true, agent: browserManager.setAgentState(body) });
      } else if (request.method === "GET" && url.pathname === "/diagnostics") {
        sendJson(response, 200, { ok: true, ...browserManager.diagnostics(url.searchParams.get("tabId") || undefined) });
      } else if (request.method === "GET" && url.pathname === "/observe") {
        sendJson(response, 200, { ok: true, observation: await browserManager.observe(url.searchParams.get("tabId") || undefined) });
      } else if (request.method === "POST" && url.pathname === "/action") {
        sendJson(response, 200, await browserManager.agentAction(body.action, body.observation, body.source || "agent", body.tabId));
      } else if (request.method === "POST" && url.pathname === "/cursor") {
        await browserManager.setCursor(body.cursor || null, body.tabId);
        sendJson(response, 200, { ok: true });
      } else if (request.method === "POST" && url.pathname === "/find") {
        sendJson(response, 200, { ok: true, ...(await browserManager.find(body.text)) });
      } else if (request.method === "POST" && url.pathname === "/zoom") {
        sendJson(response, 200, { ok: true, state: browserManager.zoom(body.delta) });
      } else if (request.method === "POST" && url.pathname === "/settings") {
        sendJson(response, 200, { ok: true, state: browserManager.updateSettings(body.patch || {}) });
      } else if (request.method === "POST" && url.pathname === "/bookmarks") {
        sendJson(response, 200, { ok: true, state: browserManager.addBookmark(body) });
      } else if (request.method === "POST" && url.pathname === "/bookmarks/remove") {
        sendJson(response, 200, { ok: true, state: browserManager.removeBookmark(body.id) });
      } else if (request.method === "POST" && url.pathname === "/history/clear") {
        sendJson(response, 200, { ok: true, state: browserManager.clearHistory(body.ids) });
      } else {
        sendJson(response, 404, { ok: false, error: "Unknown browser bridge route" });
      }
    } catch (error) {
      sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });
  // Electron's Finder launch can bind the HTTP socket before invoking the
  // Node listen callback. Waiting on that callback stalls the complete boot
  // sequence even though the bridge is available. Bind it independently and
  // let the local service start immediately; bridge errors are still recorded
  // and surfaced through the normal boot error path when they occur first.
  bridgeServer.once("error", (error) => {
    reportDesktopLifecycle(`browser bridge error: ${error.message}`);
    console.error("[browser bridge]", error);
  });
  bridgeServer.listen(bridgePort, "127.0.0.1");
  reportDesktopLifecycle(`browser bridge binding port=${bridgePort}`);
  return Promise.resolve();
}

function serviceEnvironment() {
  const resourceRoot = isDevelopment ? projectRoot : process.resourcesPath;
  return {
    ...process.env,
    NODE_ENV: isDevelopment ? "development" : "production",
    PORT: String(appPort),
    // The Vite dev middleware proxies /api by default (vite.config.ts). This
    // desktop service owns the real API routes itself, so tell Vite to bypass
    // the proxy and let /api fall through to Express — `desktop:dev` must
    // work without the separate web dev server on port 3000.
    CLYRA_API_SELF: process.env.CLYRA_API_ORIGIN ? "" : "1",
    CLYRA_RESOURCE_ROOT: resourceRoot,
    CLYRA_DATA_ROOT: app.getPath("userData"),
    CLYRA_ELECTRON_BROWSER_BRIDGE: `http://127.0.0.1:${bridgePort}`,
    CLYRA_ELECTRON_BROWSER_TOKEN: bridgeToken,
    CLYRA_BROWSER_CDP_URL: `http://127.0.0.1:${cdpPort}`,
    CLYRA_SERVICE_TOKEN: serviceToken,
    // The M1 launcher owns several helper processes. In a packaged Electron
    // child it can race macOS process cleanup during boot and terminate the
    // local service before the UI is reachable. Keep the service responsive
    // first; Vibe launches M1 on demand while its welcome page remains shown.
    CLYRA_M1_WARMUP: process.env.CLYRA_M1_WARMUP || (isDevelopment ? "1" : "0"),
    // A fixed Vite HMR port prevents a second desktop-development launch from
    // starting at all. Keep it tied to this isolated local service instead.
    HMR_PORT: process.env.HMR_PORT || String(appPort + 1),
  };
}

function configureUiSession() {
  // Voice is part of Clyra itself, not an untrusted webpage. Keep this narrow:
  // only our local service can request media, while all remote embedded pages
  // remain in the isolated persistent browser session and follow its policy.
  const isClyraOrigin = (requestingUrl = "") => {
    if (!requestingUrl) return false;
    try {
      const url = new URL(requestingUrl);
      const hostOk = url.hostname === "127.0.0.1" || url.hostname === "localhost";
      if (!hostOk) return false;
      const port = url.port ? Number(url.port) : (url.protocol === "https:" ? 443 : 80);
      return port === appPort;
    } catch {
      return false;
    }
  };
  const allowMediaFrom = (webContents, requestingOrigin, details = {}) => {
    const candidates = [
      requestingOrigin,
      details.securityOrigin,
      details.requestingUrl,
    ];
    try {
      candidates.push(webContents?.getURL?.() || "");
    } catch {
      // Contents may already be destroyed during shutdown.
    }
    return candidates.some((candidate) => isClyraOrigin(String(candidate || "")));
  };
  // The Maps workspace runs in Clyra's own top-level document and uses the
  // browser geolocation API directly. Only that known application origin may
  // use geolocation; a remote page never inherits the permission.
  const allowGeolocationFromClyra = (requestingOrigin, details = {}) => [
    requestingOrigin,
    details.securityOrigin,
    details.requestingUrl,
  ].some((candidate) => isClyraOrigin(String(candidate || "")));
  // Voice-call screen sharing, only for Clyra's own origin.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      if (!isClyraOrigin(request?.securityOrigin || request?.frame?.url || "")) { callback({}); return; }
      // Windows (and macOS before the system picker): the person chooses a screen or a window in Clyra's own picker.
      const sources = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 320, height: 200 }, fetchWindowIcons: false });
      const source = await chooseCaptureSource(sources);
      if (!source) { callback({}); return; }
      callback({ video: source });
    } catch {
      callback({});
    }
  // macOS: the system's own screen picker (ScreenCaptureKit). The person chooses the screen or window in macOS's picker, and
  // macOS grants exactly that, with no Screen Recording entry needed in Settings, which is what never listed Clyra.
  // Elsewhere (and macOS before the picker existed) the handler above shares the primary display.
  }, { useSystemPicker: process.platform === "darwin" });
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    if (permission === "geolocation") {
      return allowGeolocationFromClyra(requestingOrigin, details || {});
    }
    if (permission !== "media") return false;
    // Allow mic and camera for Clyra origins (voice call + camera vision).
    return allowMediaFrom(webContents, requestingOrigin, details || {});
  });
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (permission === "geolocation") {
      callback(allowGeolocationFromClyra(details?.securityOrigin || details?.requestingUrl, details || {}));
      return;
    }
    if (permission !== "media") {
      callback(false);
      return;
    }
    // Allow audio and/or video from Clyra windows (voice call camera uses video-only).
    callback(allowMediaFrom(webContents, details?.requestingUrl || details?.securityOrigin, details || {}));
  });
}

function isRunnableFile(candidate) {
  try {
    return existsSync(candidate) && statSync(candidate).isFile();
  } catch {
    return false;
  }
}

/** POST JSON to OpenCluely's local control API; try current + legacy ports. */
async function postOpenCluelyControl(pathname, body = {}, timeoutMs = 1_500) {
  const ports = [
    Number(process.env.CLYRA_CONTROL_PORT || 0),
    3848,
    3847,
  ].filter((port, index, all) => Number.isFinite(port) && port > 0 && all.indexOf(port) === index);

  const payload = JSON.stringify(body);
  for (const port of ports) {
    try {
      const result = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port,
            path: pathname,
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Content-Length": Buffer.byteLength(payload),
            },
            timeout: timeoutMs,
          },
          (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () => {
              resolve({
                ok: (res.statusCode || 500) < 400,
                status: res.statusCode || 0,
                port,
                body: Buffer.concat(chunks).toString("utf8"),
              });
            });
          },
        );
        req.on("timeout", () => {
          req.destroy(new Error("timeout"));
        });
        req.on("error", reject);
        req.write(payload);
        req.end();
      });
      if (result.ok) return result;
    } catch {
      // Try the next control port.
    }
  }
  return null;
}

async function toggleOpenCluelyOverlay() {
  let toggled = await postOpenCluelyControl("/toggle");
  if (toggled?.ok) return toggled;

  let health = await probeOpenCluelyHealth();
  if (!health.ok) {
    syncOpenCluelyBridgeFromRepo();
    const spawned = await spawnOpenCluelyApp();
    if (!spawned.ok) {
      console.warn("[opencluely] Cmd+/ — could not start OpenCluely:", spawned.error);
      return spawned;
    }
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      health = await probeOpenCluelyHealth();
      if (health.ok) break;
    }
    if (!health.ok) {
      console.warn("[opencluely] Cmd+/ — OpenCluely started but control API never became ready.");
      return { ok: false, error: "OpenCluely control API not ready." };
    }
  }

  toggled = await postOpenCluelyControl("/toggle", {}, 2_000);
  if (toggled?.ok) return toggled;
  const shown = await postOpenCluelyControl("/show", { windows: ["main"] }, 2_000);
  if (shown?.ok) return shown;
  console.warn("[opencluely] Cmd+/ — OpenCluely control API not reachable on 3848/3847");
  return null;
}

/** Open the companion from Clyra and immediately analyse the visible screen.
 * This is intentionally separate from the companion's own toggle shortcut:
 * Clyra's ⌘/ is an "open and help me" action, not an empty chat launcher.
 */
async function openOpenCluelyWithAutoAnswer() {
  const opened = await ensureOpenCluely({ expand: true });
  if (!opened?.ok) return opened;
  return { ...opened, action: "open" };
}

function syncOpenCluelyBridgeFromRepo() {
  const bridge = path.join(projectRoot, "scripts", "opencluely-bridge");
  const app = path.join(projectRoot, "apps", "opencluely");
  if (!existsSync(app) || !existsSync(bridge)) return false;
  const copies = [
    ["main.js", "main.js"],
    ["llm.service.js", "src/services/llm.service.js"],
    ["window.manager.js", "src/managers/window.manager.js"],
    ["config.js", "src/core/config.js"],
    ["capture.service.js", "src/services/capture.service.js"],
    ["capture.service.js", "capture.service.js"],
    ["desktop-control.service.js", "src/services/desktop-control.service.js"],
    ["desktop-control.service.js", "desktop-control.service.js"],
    ["control-safety.js", "src/services/control-safety.js"],
    ["macos-input.py", "src/services/macos-input.py"],
    ["macos-input.py", "macos-input.py"],
    ["macos-input.swift", "src/services/macos-input.swift"],
    ["computer-agent.service.js", "computer-agent.service.js"],
    ["computer-agent.service.js", "src/services/computer-agent.service.js"],
    ["os-ai-computer-use.service.js", "os-ai-computer-use.service.js"],
    ["os-ai-computer-use.service.js", "src/services/os-ai-computer-use.service.js"],
    ["computer-agent-bash.js", "computer-agent-bash.js"],
    ["computer-agent-api.mjs", "computer-agent-api.mjs"],
    ["preload.js", "preload.js"],
    ["ui/bar-chat.js", "src/ui/bar-chat.js"],
    ["ui/screen-ripple.js", "src/ui/screen-ripple.js"],
    ["html/index.html", "index.html"],
    ["html/ripple.html", "html/ripple.html"],
    ["html/region-select.html", "html/region-select.html"],
  ];
  for (const [srcName, destName] of copies) {
    const from = path.join(bridge, srcName);
    const to = path.join(app, destName);
    if (!existsSync(from)) continue;
    try {
      copyFileSync(from, to);
    } catch (error) {
      console.warn(`[opencluely] bridge sync skipped ${srcName}:`, error instanceof Error ? error.message : error);
    }
  }
  return true;
}

let openCluelyProcess = null;
let openCluelyLaunchPromise = null;

async function probeOpenCluelyHealth() {
  const ports = [
    Number(process.env.CLYRA_CONTROL_PORT || 0),
    3848,
    3847,
  ].filter((port, index, all) => Number.isFinite(port) && port > 0 && all.indexOf(port) === index);
  for (const port of ports) {
    try {
      const ok = await new Promise((resolve) => {
        const req = http.get(
          { host: "127.0.0.1", port, path: "/health", timeout: 800 },
          (res) => {
            res.resume();
            resolve((res.statusCode || 500) < 400);
          },
        );
        req.on("timeout", () => {
          req.destroy();
          resolve(false);
        });
        req.on("error", () => resolve(false));
      });
      if (ok) return { ok: true, port };
    } catch {
      /* try next */
    }
  }
  return { ok: false, port: null };
}

async function spawnOpenCluelyApp() {
  if (openCluelyProcess && !openCluelyProcess.killed) {
    return { ok: true, alreadyRunning: true };
  }
  const bashScript = path.join(projectRoot, "scripts", "start-opencluely-electron.sh");
  const psScript = path.join(projectRoot, "scripts", "start-opencluely-electron.ps1");
  const useWindows = process.platform === "win32";
  const script = useWindows ? psScript : bashScript;
  if (!existsSync(script)) {
    return {
      ok: false,
      error: useWindows
        ? "OpenCluely PowerShell launcher is missing. Run scripts/clone-opencluely.sh first."
        : "OpenCluely start script is missing. Run scripts/clone-opencluely.sh first.",
    };
  }
  if (openCluelyLaunchPromise) return openCluelyLaunchPromise;
  openCluelyLaunchPromise = (async () => {
    try {
      syncOpenCluelyBridgeFromRepo();
      const child = useWindows
        ? spawn(
            "powershell.exe",
            ["-ExecutionPolicy", "Bypass", "-File", script],
            {
              cwd: projectRoot,
              env: {
                ...process.env,
                CLYRA_API_BASE: process.env.CLYRA_API_BASE || `http://127.0.0.1:${appPort}`,
                CLYRA_CONTROL_PORT: process.env.CLYRA_CONTROL_PORT || "3847",
                CLYRA_OPENCLUELY_PREWARM: "1",
              },
              detached: true,
              stdio: "ignore",
            },
          )
        : spawn("bash", [script], {
            cwd: projectRoot,
            env: {
              ...process.env,
              CLYRA_API_BASE: process.env.CLYRA_API_BASE || `http://127.0.0.1:${appPort}`,
              CLYRA_CONTROL_PORT: process.env.CLYRA_CONTROL_PORT || "3847",
              CLYRA_OPENCLUELY_PREWARM: "1",
            },
            detached: true,
            stdio: "ignore",
          });
      child.unref();
      openCluelyProcess = child;
      child.once("exit", () => {
        if (openCluelyProcess === child) openCluelyProcess = null;
      });
      for (let attempt = 0; attempt < 24; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        const health = await probeOpenCluelyHealth();
        if (health.ok) return { ok: true, spawned: true, port: health.port };
      }
      return { ok: false, error: "OpenCluely started but its control API never became ready." };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      openCluelyLaunchPromise = null;
    }
  })();
  return openCluelyLaunchPromise;
}

/** Show / expand OpenCluely; spawn the app if the control API is down. */
async function ensureOpenCluely({ expand = true } = {}) {
  let health = await probeOpenCluelyHealth();
  if (!health.ok) {
    const spawned = await spawnOpenCluelyApp();
    if (!spawned.ok) return spawned;
    health = await probeOpenCluelyHealth();
    if (!health.ok) {
      return { ok: false, error: "OpenCluely did not become reachable after launch." };
    }
  }
  const shown = await postOpenCluelyControl("/show", { windows: expand ? ["chat"] : ["main"] });
  if (expand) await postOpenCluelyControl("/expand", {});
  if (!shown?.ok) {
    const toggled = await toggleOpenCluelyOverlay();
    if (!toggled?.ok) {
      return { ok: false, error: "OpenCluely is running but did not accept show/expand." };
    }
  }
  return { ok: true, port: health.port, action: expand ? "expand" : "show" };
}

function attachLocalService(child, label, { onSpawnError, onUnexpectedExit } = {}) {
  let lastStderr = "";
  reportDesktopLifecycle(`service ${label} spawned pid=${child.pid ?? "unknown"}`);
  child.stdout?.on("data", (chunk) => console.log(`[service] ${String(chunk).trimEnd()}`));
  child.stderr?.on("data", (chunk) => {
    lastStderr = `${lastStderr}${String(chunk)}`.slice(-4_000);
    console.error(`[service] ${String(chunk).trimEnd()}`);
  });
  child.once("error", (error) => {
    console.error(`[service] ${label} could not start:`, error);
    reportDesktopLifecycle(`service ${label} spawn error: ${error.message}`);
    if (serviceProcess === child) serviceProcess = null;
    onSpawnError?.(error);
  });
  child.once("exit", (code, signal) => {
    console.log(`[service] ${label} stopped (${code ?? signal})`);
    reportDesktopLifecycle(`service ${label} exited code=${code ?? "null"} signal=${signal ?? "none"}`);
    if (lastStderr.trim()) {
      reportDesktopLifecycle(`service ${label} stderr: ${lastStderr.trim().replace(/\s+/g, " ").slice(-1_600)}`);
    }
    if (!quitting && serviceProcess === child) onUnexpectedExit?.(code, signal);
  });
  return child;
}

function startPackagedNodeFallback(env) {
  if (serviceFallbackStarted) return;
  serviceFallbackStarted = true;
  const entry = path.join(process.resourcesPath, "dist", "server.js");
  if (!isRunnableFile(entry)) {
    serviceLaunchError = new Error(`Clyra service is missing from the application bundle (${entry}).`);
    return;
  }
  serviceProcess = attachLocalService(
    spawn(process.execPath, [entry], {
      cwd: app.getPath("userData"),
      env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    }),
    "Node fallback",
    { onSpawnError: (error) => { serviceLaunchError = error; } },
  );
}


/**
 * Clyra's Spotify connection, shared with the Notch app: the same playback state Clyra's own notch reads goes out over the
 * local bridge every second or so, and play / pause / next / previous / seek from the Notch come back and run here.
 * The Notch never sees a token.
 */
let notchMediaTimer = null;
let notchAppsState = null;
let notchSettingsState = null;
let notchConfig = null;
let musicLevel = null;
function startNotchMediaLink() {
  const bridge = dictationManager?.notch;
  if (!bridge || notchMediaTimer) return;
  musicLevel = new MusicLevel({
    preloadPath: path.join(here, "music-level-preload.cjs"),
    pagePath: path.join(here, "music-level.html"),
    onLevel: (rms, bands) => bridge.send({ t: "music-level", rms, bands }),
    onState: (state) => bridge.send({ t: "music-level", ...state }),
  });
  const summary = (state) => {
    const item = state?.item;
    if (!item) return null;
    const images = item.album?.images || item.images || [];
    return {
      playing: Boolean(state.is_playing),
      title: item.name || "",
      artist: (item.artists || []).map((artist) => artist.name).join(", ") || item.show?.name || "",
      album: item.album?.name || item.show?.name || "",
      artwork: (images[1] || images[0])?.url || "",
      durationMs: item.duration_ms || 0,
      progressMs: state.progress_ms || 0,
      shuffle: state.shuffle_state,
      repeat: state.repeat_state,
      device: state.device?.name || "",
      volume: state.device?.volume_percent,
      uri: item.uri || "",
    };
  };
  const push = async () => {
    if (!bridge.alive || !spotifyManager) return;
    try {
      const status = await spotifyManager.status();
      if (!status?.connected) { bridge.send({ t: "spotify", connected: false }); return; }
      bridge.send({ t: "spotify", connected: true, state: summary(await spotifyManager.getPlaybackState()) });
    } catch {
      // a failed poll says nothing about whether Spotify is connected; the Notch keeps the last state meanwhile
    }
  };
  bridge.onMessage = async (message) => {
    if (process.env.CLYRA_BRIDGE_DEBUG === "1") console.log("[bridge] op", message?.op, message?.action || "");
    if (message?.op === "computer") { await handleComputerCommand(String(message.action || ""), message).catch((error) => console.warn("[computer]", error?.message || error)); return; }
    if (message?.op === "app-call") {
      try {
        if (!uiView || uiView.webContents.isDestroyed()) return;
        const action = String(message.action || "");
        if (action === "screen" || action === "camera") {
          // Screen and camera need a user gesture: run the toggle inside the page as one, as if the button had been clicked.
          void uiView.webContents.executeJavaScript(`window.__clyraVoiceMedia && window.__clyraVoiceMedia(${JSON.stringify(action)})`, true).catch(() => {});
        } else uiView.webContents.send("voiceapp:command", action, String(message.text || "").slice(0, 2000));
      } catch { /* window closing */ }
      return;
    }
    if (message?.op === "open-app") {
      await showOrCreateWindow().catch(() => {});
      try { if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.send("notch:open-app", String(message.id || "").slice(0, 96), message.kind === "project" ? "project" : "tool", String(message.prompt || "").slice(0, 4000)); } catch { /* window closing */ }
      return;
    }
    if (message?.op === "notch-config") {
      notchConfig = { style: ["notch", "island", "off"].includes(message.style) ? message.style : "notch", gap: Number(message.gap) || 0, x: Number(message.x) || 0, w: Number(message.w) || 0, h: Number(message.h) || 0 };
      try { if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.send("notch:config", notchConfig); } catch { /* window closing */ }
      return;
    }
    if (message?.op === "front") { await showOrCreateWindow().catch(() => {}); return; }
    if (message?.op === "setting") {
      try { if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.send("notch:setting", String(message.key || "").slice(0, 40), message.value); } catch { /* window closing */ }
      return;
    }
    if (message?.op === "open-settings") {
      await showOrCreateWindow().catch(() => {});
      try { if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.send("notch:open-settings", String(message.section || "").slice(0, 40)); } catch { /* window closing */ }
      return;
    }
    if (message?.op === "permissions") { void dictationManager?.ensureAllAccess({ open: true }); return; }
    if (message?.op === "voice-call") { if (message.action === "listen") await dictationManager?.listenForCall(true); else if (message.action === "toggle") await dictationManager?.toggleVoiceCall(); else if (message.action === "mute") { if (dictationManager) { dictationManager.callMuted = true; if (["listening", "arming"].includes(dictationManager.phase)) dictationManager.cancel(); } } else if (message.action === "unmute") { if (dictationManager) { dictationManager.callMuted = false; await dictationManager.listenForCall(); } } else if (message.action === "end") { dictationManager?.endVoiceCall(); } return; }
    if (message?.op === "music") { musicLevel?.set(Boolean(message.on)); return; }
    if (message?.op !== "spotify" || !spotifyManager) return;
    try {
      const action = String(message.action || "");
      if (action === "play" || action === "pause" || action === "next" || action === "previous" || action === "seek" || action === "volume" || action === "shuffle" || action === "repeat") {
        await spotifyManager.control(action, { positionMs: message.positionMs, volumePercent: message.volumePercent, state: message.state });
      }
    } catch (error) {
      console.warn("[notch] spotify control failed:", error?.message || error);
    }
    setTimeout(() => void push(), 250);
  };
  const pushApps = () => { if (notchAppsState) bridge.send({ t: "apps", ...notchAppsState }); };
  ipcMain.removeAllListeners("notch:apps");
  ipcMain.on("notch:apps", (_event, state) => {
    if (!state || typeof state !== "object") return;
    notchAppsState = { active: String(state.active || "").slice(0, 40), open: (Array.isArray(state.open) ? state.open : []).slice(0, 24).map((id) => String(id).slice(0, 40)), generated: (Array.isArray(state.generated) ? state.generated : []).slice(0, 40).map((app) => ({ id: String(app?.id || "").slice(0, 96), name: String(app?.name || "").slice(0, 72) })) };
    pushApps();
  });
  const pushSettings = () => { if (notchSettingsState) bridge.send({ t: "settings", values: notchSettingsState }); };
  ipcMain.removeHandler("notch:get-config");
  ipcMain.handle("notch:get-config", () => notchConfig);
  ipcMain.removeAllListeners("notch:set-config");
  ipcMain.on("notch:set-config", (_event, config) => {
    if (!config || typeof config !== "object") return;
    const next = { ...(notchConfig || { style: "notch", gap: 6, x: 0, w: 0, h: 0 }) };
    if (["notch", "island", "off"].includes(config.style)) next.style = config.style;
    for (const key of ["gap", "x", "w", "h"]) if (Number.isFinite(Number(config[key]))) next[key] = Math.max(-400, Math.min(400, Number(config[key])));
    notchConfig = next;
    bridge.send({ t: "notch-config", ...next });
  });
  ipcMain.removeAllListeners("notch:settings");
  ipcMain.on("notch:settings", (_event, state) => {
    if (!state || typeof state !== "object") return;
    notchSettingsState = JSON.parse(JSON.stringify(state).slice(0, 20_000));
    pushSettings();
  });
  const appsTimer = setInterval(() => { pushApps(); pushSettings(); }, 4_000);
  appsTimer.unref?.();
  notchMediaTimer = setInterval(() => void push(), 1_200);
  notchMediaTimer.unref?.();
  void push();
}

function startLocalService() {
  serviceLaunchError = null;
  serviceFallbackStarted = false;
  const env = serviceEnvironment();
  reportDesktopLifecycle(`starting local service mode=${isDevelopment ? "development" : "packaged"}`);
  if (isDevelopment) {
    const tsxCli = path.join(projectRoot, "node_modules", "tsx", "dist", "cli.mjs");
    serviceProcess = attachLocalService(
      spawn(process.execPath, [tsxCli, "server.ts"], {
        cwd: projectRoot,
        env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      }),
      "development service",
      { onSpawnError: (error) => { serviceLaunchError = error; } },
    );
    return;
  }

  // The compiled Bun sidecar works when invoked from a shell, but macOS
  // LaunchServices can refuse to execute that standalone binary from an
  // unsigned Electron bundle without emitting a usable spawn error. The
  // Electron binary is already a signed, bundled Node runtime and has proved
  // reliable in both direct and Finder launches, so use it for production by
  // default. Keep the sidecar available for explicit diagnostics only.
  if (process.env.CLYRA_USE_BUNDLED_SIDECAR !== "1") {
    reportDesktopLifecycle("using packaged Node local service");
    startPackagedNodeFallback(env);
    return;
  }

  const executable = path.join(process.resourcesPath, process.platform === "win32" ? "clyra-server.exe" : "clyra-server");
  if (!isRunnableFile(executable)) {
    console.warn(`[service] bundled sidecar is unavailable at ${executable}; using packaged Node fallback.`);
    startPackagedNodeFallback(env);
    return;
  }
  reportDesktopLifecycle(`launching bundled sidecar ${executable}`);
  serviceProcess = attachLocalService(
    spawn(executable, [], {
      cwd: app.getPath("userData"),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    }),
    "bundled sidecar",
    {
      onSpawnError: () => {
        // A relocated or malformed bundle can produce ENOENT/ENOTDIR after
        // the file check. Recover with the separately packaged server entry.
        console.warn("[service] falling back to packaged Node service.");
        startPackagedNodeFallback(env);
      },
      onUnexpectedExit: (code, signal) => {
        // Finder/LaunchServices can reject an unsigned sidecar after spawn
        // without surfacing a ChildProcess `error`. A clean app boot should
        // still recover using Electron's packaged Node runtime.
        console.warn(`[service] bundled sidecar exited early (${code ?? signal}); using packaged Node fallback.`);
        startPackagedNodeFallback(env);
      },
    },
  );
}

/**
 * Notch (apps/notch) lives in the menu-bar notch and chats through Clyra's own server, so it needs no API key of its own.
 * It is started through LaunchServices (`open`), not spawned: a spawned child is blamed by macOS privacy checks on
 * Electron, which has no Bluetooth usage text, and Notch is killed on launch.
 */
const notchDir = path.join(projectRoot, "apps", "notch");
const notchBundle = path.join(notchDir, "build", "Clyra’s Notch.app");
const notchExecutable = path.join(notchBundle, "Contents", "MacOS", "Clyra’s Notch");

async function launchNotch() {
  if (process.platform !== "darwin") return;
  const run = promisify(execFile);
  try {
    if (!isRunnableFile(notchExecutable)) {
      console.log("[notch] building Notch (first run)…");
      await run("sh", [path.join(notchDir, "build.sh"), "build/Clyra’s Notch.app"], { cwd: notchDir, timeout: 300_000 });
    }
    const running = await run("pgrep", ["-f", notchExecutable]).then((r) => r.stdout.trim(), () => "");
    if (running) { console.log("[notch] already running"); return; }
    await run("open", ["-n", "-g", "--env", `CLYRA_URL=http://127.0.0.1:${appPort}`, "--env", `CLYRA_SERVICE_TOKEN=${serviceToken}`, notchBundle]);
    notchLaunched = true;
    console.log("[notch] launched");
  } catch (error) {
    console.warn("[notch] could not start:", error?.message || error);
  }
}

function stopNotch() {
  if (notchLaunched) spawn("pkill", ["-f", notchExecutable], { stdio: "ignore" });
}

async function waitForService(timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (serviceLaunchError) {
      throw new Error(`Clyra's local service could not start: ${serviceLaunchError.message}`);
    }
    try {
      // Cold tsx/Electron boots can take several seconds before /api/health answers.
      const response = await fetch(`http://127.0.0.1:${appPort}/api/health`, { signal: AbortSignal.timeout(5_000) });
      if (response.ok) return;
    } catch {
      // The service is still booting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Clyra's local service did not become ready.");
}

function authorize(event) {
  if (!uiView || event.sender.id !== uiView.webContents.id) throw new Error("Untrusted desktop IPC sender.");
}

function authorizeDictation(event) {
  if (!dictationManager?.isSender(event.sender)) throw new Error("Untrusted dictation IPC sender.");
}

function authorizeCompanion(event) {
  if (!companionManager?.isSender(event.sender)) throw new Error("Untrusted companion IPC sender.");
}

async function analyseCompanionVision(imagePath, question = "") {
  const script = path.join(projectRoot, "tools", "companion-vision.py");
  const runRapidOcr = async () => {
    const { stdout } = await execFileAsync("python3", [script, imagePath, "--question", String(question || "")], {
      timeout: 45_000,
      maxBuffer: 4 * 1024 * 1024,
      env: process.env,
    });
    return JSON.parse(String(stdout || "{}"));
  };

  // Prefer RapidOCR first (fast, offline). Only call Ollama when OCR is thin so
  // Companion stay snappy during smoke/guide flows.
  let rapid = null;
  try {
    rapid = await runRapidOcr();
  } catch (error) {
    rapid = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  const ocrLines = Array.isArray(rapid?.ocr?.lines) ? rapid.ocr.lines.length : 0;
  const rapidText = String(rapid?.summary || "").trim();
  const needsVlm = !rapid?.ok || ocrLines < 2 || rapidText.length < 40;
  if (!needsVlm && rapid?.ok) return rapid;

  try {
    const buffer = await fs.readFile(imagePath);
    let visionBuffer = buffer;
    let ext = path.extname(imagePath).toLowerCase() === ".png" ? "png" : "jpeg";
    try {
      const image = nativeImage.createFromBuffer(buffer);
      if (!image.isEmpty()) {
        const { width, height } = image.getSize();
        const maxEdge = 1280;
        const longest = Math.max(width, height);
        let resized = image;
        if (longest > maxEdge) {
          const scale = maxEdge / longest;
          resized = image.resize({
            width: Math.max(1, Math.round(width * scale)),
            height: Math.max(1, Math.round(height * scale)),
            quality: "good",
          });
        }
        visionBuffer = resized.toJPEG(72);
        ext = "jpeg";
      }
    } catch {
      /* use raw buffer */
    }
    const dataUrl = `data:image/${ext};base64,${visionBuffer.toString("base64")}`;
    const visionResponse = await Promise.race([
      fetch(`http://127.0.0.1:${appPort}/api/companion/vision-frame`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: dataUrl, question: String(question || "") }),
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("screen vision timed out")), 30_000)),
    ]);
    const vision = await visionResponse.json().catch(() => ({}));
    if (!visionResponse.ok) throw new Error(String(vision?.error || `screen vision failed (${visionResponse.status})`));
    if (vision && vision.ok !== false && (vision.summary || vision.text)) {
      return {
        ...rapid,
        ...vision,
        ok: true,
        summary: String(vision.summary || vision.text || rapid?.summary || "").trim(),
        model: vision.model || "deepseek-flash",
        ocr: vision.ocr || rapid?.ocr,
      };
    }
  } catch {
    /* keep RapidOCR result */
  }

  if (rapid?.ok) return rapid;
  throw new Error(rapid?.error || "Companion vision failed");
}

function companionVisionFallback({ question, visionSummary, ocrText, controlling, guiding, pointer }) {
  const seen = String(visionSummary || "").trim();
  const ocr = String(ocrText || "").trim().split("\n").filter(Boolean).slice(0, 6).join(" · ");
  const bits = [];
  if (seen) bits.push(seen);
  else if (ocr) bits.push(`I can read: ${ocr}`);
  else bits.push("I captured your screen but could not read much text yet.");
  if (pointer?.label) {
    bits.push(`I'm pointing at “${pointer.label}” with the blue guide cursor — I have not clicked it.`);
  } else if (guiding) {
    bits.push("Guide mode is on: I can point at UI with a visible cursor without taking control.");
  } else if (controlling) {
    bits.push("I have desktop control ready — say what to click or type.");
  } else {
    bits.push("Ask me about what you're doing, tap Guide me to point, or Take over to drive the cursor.");
  }
  if (question) bits.push(`For “${question}”: use the visible text and layout above as the source of truth.`);
  return bits.join(" ");
}

async function askCompanionModel({ question, visionSummary, ocrText, controlling, guiding, pointer }) {
  const system = [
    "You are Clyra Screen Companion — a calm desktop helper with an OpenCluely-style overlay UI.",
    "You can see the user's screen via RapidOCR (open-source ONNX) vision evidence and talk with them.",
    "Help with whatever they are doing. Be concise and practical.",
    guiding
      ? "Guide mode: you show a visible pointer at UI targets but do NOT click or move the OS mouse. Describe what the blue ring is highlighting."
      : controlling
        ? "You currently may control the desktop. Propose concrete next clicks/keys when useful."
        : "You are observing only unless the user asks you to Guide (point) or Take control.",
    pointer?.label ? `You are currently pointing at: ${pointer.label}.` : "",
    "Never claim stealth or hidden overlays. Capture is user-visible.",
  ]
    .filter(Boolean)
    .join(" ");
  const user = [
    `User: ${question}`,
    visionSummary ? `\nScreen vision:\n${visionSummary}` : "",
    ocrText ? `\nOCR text:\n${String(ocrText).slice(0, 2500)}` : "",
  ].join("");
  try {
    const response = await fetch(`http://127.0.0.1:${appPort}/api/companion/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        visionSummary,
        ocrText,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.3,
        max_tokens: 700,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    const text =
      payload?.choices?.[0]?.message?.content ||
      payload?.message?.content ||
      payload?.reply ||
      payload?.text ||
      payload?.content ||
      "";
    if (response.ok && String(text).trim()) return { text: String(text), source: payload?.source || "clyra-api" };
  } catch {
    /* fall through to vision-local reply */
  }
  return {
    text: companionVisionFallback({ question, visionSummary, ocrText, controlling, guiding, pointer }),
    source: "vision-local",
  };
}

function registerIpc() {
  if (ipcRegistered) return;
  ipcRegistered = true;
  ipcMain.handle("anywhere:get-enabled", (event) => { authorize(event); return { ok: true, enabled: isAnywhereEnabled() }; });
  ipcMain.handle("anywhere:set-enabled", (event, enabled) => {
    authorize(event);
    const value = setAnywhereEnabled(Boolean(enabled));
    syncAnywhereTray();
    return { ok: true, enabled: value };
  });
  ipcMain.handle("care:scan", async (event) => {
    authorize(event);
    try {
      return { ok: true, snapshot: await collectCareSnapshot() };
    } catch (error) {
      console.warn("[care] local scan failed:", error?.message || error);
      return { ok: false, error: "Clyra couldn't read local system status. Try again." };
    }
  });
  // Precise location: a tiny CoreLocation helper app (native/location-helper) asks macOS for this Mac's position.
  // It is its own app bundle so the system prompt appears even when the dev Electron binary's prompt never does.
  ipcMain.handle("location:get", async (event, options) => {
    authorize(event);
    return getPreciseLocation(Number(options?.timeoutSeconds) || 12);
  });
  ipcMain.handle("browser:get-state", (event) => { authorize(event); return { ok: true, state: browserManager.getState() }; });
  ipcMain.handle("browser:set-surface", async (event, payload) => { authorize(event); await browserManager.setSurface(payload || {}); return { ok: true }; });
  ipcMain.handle("browser:navigate", async (event, { target }) => { authorize(event); return { ok: true, state: await browserManager.navigate(target) }; });
  ipcMain.handle("browser:action", async (event, { action }) => { authorize(event); return { ok: true, ...(await browserManager.action(action)) }; });
  ipcMain.handle("browser:find", async (event, { text }) => { authorize(event); return { ok: true, ...(await browserManager.find(text)) }; });
  ipcMain.handle("browser:zoom", (event, { delta }) => { authorize(event); return { ok: true, state: browserManager.zoom(delta) }; });
  ipcMain.handle("browser:update-settings", (event, { patch }) => { authorize(event); return { ok: true, state: browserManager.updateSettings(patch) }; });
  ipcMain.handle("browser:add-bookmark", (event, input) => { authorize(event); return { ok: true, state: browserManager.addBookmark(input || {}) }; });
  ipcMain.handle("browser:remove-bookmark", (event, { id }) => { authorize(event); return { ok: true, state: browserManager.removeBookmark(id) }; });
  ipcMain.handle("browser:clear-history", (event, { ids }) => { authorize(event); return { ok: true, state: browserManager.clearHistory(ids) }; });
  ipcMain.handle("browser:inspect", async (event) => { authorize(event); return { ok: true, snapshot: await browserManager.inspect() }; });
  ipcMain.handle("browser:set-cursor", async (event, cursor) => { authorize(event); await browserManager.setCursor(cursor); return { ok: true }; });
  ipcMain.handle("browser:devtools", (event) => { authorize(event); browserManager.activeContents()?.openDevTools({ mode: "detach" }); return { ok: true }; });
  ipcMain.handle("browser:snip", async (event, { tabId }) => {
    authorize(event);
    try {
      return { ok: true, ...(await browserManager.enterSnipMode(tabId)) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle("browser:cancel-snip", (event, { tabId }) => {
    authorize(event);
    browserManager.cancelSnip(tabId);
    return { ok: true };
  });
  ipcMain.handle("preview:launch-desktop", async (event, payload = {}) => {
    authorize(event);
    const target = String(payload.url || "");
    try {
      const parsed = new URL(target);
      if (!/^https?:$/.test(parsed.protocol) || !["127.0.0.1", "localhost"].includes(parsed.hostname)) {
        return { ok: false, error: "Only the local project preview can be launched." };
      }
      const previewWindow = new BrowserWindow({
        width: 1180,
        height: 760,
        minWidth: 640,
        minHeight: 480,
        title: String(payload.title || "Clyra desktop project"),
        backgroundColor: "#ffffff",
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
      });
      await previewWindow.loadURL(target);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Could not launch the desktop preview." };
    }
  });
  // Task View previews are real pixels from the already-rendered workspace.
  // The renderer sends the exact workspace bounds before it reveals the
  // overview, so no tool is remounted, resized, or asked to recreate itself.
  // A small JPEG of the visible app, for the cards Task View keeps off the live track. Downscaled in the main process so
  // the renderer only ever holds a light texture per app.
  ipcMain.handle("taskview:snapshot", async (event, payload = {}) => {
    authorize(event);
    const contents = uiView?.webContents;
    if (!contents || contents.isDestroyed()) return { ok: false };
    const bounds = payload.bounds || {};
    const rect = {
      x: Math.max(0, Math.round(Number(bounds.x) || 0)),
      y: Math.max(0, Math.round(Number(bounds.y) || 0)),
      width: Math.max(2, Math.round(Number(bounds.width) || 2)),
      height: Math.max(2, Math.round(Number(bounds.height) || 2)),
    };
    try {
      const image = await contents.capturePage(rect);
      const targetWidth = Math.min(1100, Math.max(320, Math.round(Number(payload.maxWidth) || 1100)));
      const small = image.getSize().width > targetWidth ? image.resize({ width: targetWidth, quality: "good" }) : image;
      return { ok: true, src: `data:image/jpeg;base64,${small.toJPEG(74).toString("base64")}` };
    } catch {
      return { ok: false };
    }
  });
  ipcMain.handle("taskview:capture", async (event, payload = {}) => {
    authorize(event);
    const bounds = payload.bounds || {};
    const x = Math.max(0, Math.round(Number(bounds.x) || 0));
    const y = Math.max(0, Math.round(Number(bounds.y) || 0));
    const width = Math.max(2, Math.round(Number(bounds.width) || 2));
    const height = Math.max(2, Math.round(Number(bounds.height) || 2));
    const nativeOnly = Boolean(payload.nativeOnly);
    const contents = uiView?.webContents;
    if (!nativeOnly && (!contents || contents.isDestroyed())) {
      throw new Error("The active workspace is unavailable for capture.");
    }
    let src = "";
    let size = { width, height };
    // While Task View is open, re-capturing the UI shell would snapshot the
    // overview overlay itself. nativeOnly refreshes just the live browser page.
    if (!nativeOnly) {
      const image = await contents.capturePage({ x, y, width, height });
      size = image.getSize();
      src = image.toDataURL();
    }
    let nativeLayer;
    if (payload.nativeBrowser) {
      const nativeContents = browserManager?.activeContents();
      const nativeBounds = browserManager?.surface?.bounds;
      if (nativeContents && !nativeContents.isDestroyed() && nativeBounds) {
        // capturePage works even when the WebContentsView is hidden for Task View.
        const nativeImage = await nativeContents.capturePage();
        const nativeSize = nativeImage.getSize();
        nativeLayer = {
          src: nativeImage.toDataURL(),
          // BrowserViews are positioned in the same BrowserWindow coordinate
          // system as the UI capture. These offsets restore the real page
          // exactly inside its captured toolbar/sidebar shell.
          left: nativeBounds.x - x,
          top: nativeBounds.y - y,
          width: nativeBounds.width,
          height: nativeBounds.height,
          imageWidth: nativeSize.width,
          imageHeight: nativeSize.height,
        };
      }
    }
    if (nativeOnly && !nativeLayer) {
      return { ok: false, src: "", width: size.width, height: size.height };
    }
    return { ok: true, src, width: size.width, height: size.height, nativeLayer };
  });
  ipcMain.handle("surface:update", (event, payload) => { authorize(event); return { ok: true, surface: surfaceManager.update(payload) }; });
  ipcMain.handle("surface:hide", (event, { id }) => { authorize(event); surfaceManager.hide(id); return { ok: true }; });
  ipcMain.handle("dictation:set-state", (event, payload) => { authorize(event); dictationManager?.setState(payload || { phase: "idle" }); return { ok: true }; });
  ipcMain.handle("dictation:toggle", (event, options) => { authorize(event); void dictationManager?.toggle({ inline: Boolean(options?.inline), selection: String(options?.selection || "") }); return { ok: true }; });
  ipcMain.handle("dictation:cancel", (event) => { authorize(event); void dictationManager?.action("cancel"); return { ok: true }; });
  ipcMain.handle("dictation:shortcut-status", (event) => { authorize(event); return { registered: Boolean(dictationManager?.shortcutRegistered || dictationManager?.hotkeyMode === "hold"), ...dictationManager?.hotkeyInfo() }; });
  /* Flow's local speech engine for Clyra's own pages (lecture capture in Notes). Audio stays on this machine. */
  ipcMain.handle("speech:status", (event) => { authorize(event); return { ok: true, available: Boolean(flowEngine?.available) }; });
  ipcMain.handle("speech:warm", async (event) => {
    authorize(event);
    if (!flowEngine?.available) return { ok: false, error: "Clyra's speech engine isn't installed." };
    try { await flowEngine.warm(); return { ok: true }; } catch (error) { return { ok: false, error: error?.message || String(error) }; }
  });
  ipcMain.handle("speech:transcribe", async (event, payload) => {
    authorize(event);
    if (!flowEngine) return { ok: false, error: "Speech engine unavailable." };
    const raw = payload?.pcm;
    const pcm = Buffer.isBuffer(raw) ? raw : raw instanceof Uint8Array ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength) : raw instanceof ArrayBuffer ? Buffer.from(raw) : null;
    if (!pcm || pcm.length < 3200 || pcm.length > 16_000 * 2 * 90) return { ok: false, error: "Invalid audio segment." };
    try { return { ok: true, text: await flowEngine.transcribe(pcm, Number(payload?.sampleRate) || 16_000) }; }
    catch (error) { return { ok: false, error: error?.message || String(error) }; }
  });

  ipcMain.handle("dictation:service-url", (event) => {
    authorize(event);
    return `http://127.0.0.1:${appPort}`;
  });
  ipcMain.handle("dictation:insert", async (event, payload) => { authorize(event); return dictationManager?.presentAndInsert(payload || {}); });
  ipcMain.handle("dictation:ensure-permissions", async (event) => {
    authorize(event);
    const mic = await dictationManager?.ensureMicrophoneAccess();
    const status = await dictationManager?.permissionStatus();
    if (mic && mic.ok === false) return { ...status, ...mic };
    return { ok: true, ...(status || {}), ...(mic || {}) };
  });
  // The voice call decides by itself when to look at the screen or the camera: this runs the switch as a user gesture.
  ipcMain.handle("voiceapp:media", async (event, mode) => {
    authorize(event);
    const wanted = mode === "screen" || mode === "camera" ? mode : null;
    const contents = uiView?.webContents;
    if (!contents || contents.isDestroyed()) return { ok: false };
    await contents.executeJavaScript(`window.__clyraVoiceMediaSet && window.__clyraVoiceMediaSet(${JSON.stringify(wanted)})`, true).catch(() => {});
    return { ok: true };
  });
  // Pointing on a shared screen: read the frame Clyra is looking at, find what was asked about, and move the AI cursor there.
  let pointTimer = null;
  ipcMain.handle("voiceapp:point", async (event, payload) => {
    authorize(event);
    try {
      const data = String(payload?.image || "");
      const match = data.match(/^data:image\/jpeg;base64,(.+)$/);
      if (!match || !desktopControlService) return { ok: false, error: "No frame to read." };
      const file = path.join(app.getPath("temp"), `clyra-point-${Date.now()}.jpg`);
      await fs.writeFile(file, Buffer.from(match[1], "base64"));
      const question = String(payload?.question || "");
      const vision = await analyseCompanionVision(file, question).finally(() => fs.rm(file, { force: true }).catch(() => {}));
      const display = screen.getPrimaryDisplay();
      const pointer = pickGuideTarget(vision, { bounds: display.bounds, dimensions: { width: Number(payload?.width) || 960, height: Number(payload?.height) || 600 } }, question);
      if (!pointer) return { ok: true, pointer: null };
      await desktopControlService.setGuideOnly(true);
      desktopControlService.setCursorEnabled(true);
      await desktopControlService.setCursor({ x: pointer.x, y: pointer.y, label: pointer.label, kind: "point", guide: true, durationMs: 0, jump: false });
      clearTimeout(pointTimer);
      pointTimer = setTimeout(() => { void desktopControlService.setCursor(null); void desktopControlService.setGuideOnly(false); }, 7000);
      return { ok: true, pointer: { label: pointer.label } };
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
  });
  // The voice call running in Clyra's own window is mirrored on the notch, which can also end or mute it.
  let screenShareIndicator = null;
  ipcMain.on("screenshare:set", (event, on) => {
    if (!screenShareIndicator) screenShareIndicator = new ScreenShareIndicator({
      rimHtml: path.join(here, "screenshare-rim.html"), pillHtml: path.join(here, "screenshare-pill.html"),
      pillPreload: path.join(here, "screenshare-pill-preload.cjs"),
      onStop: () => { try { if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.send("screenshare:stop-request"); } catch { /* window closing */ } void screenShareIndicator?.hide(); },
    });
    // With the notch running, its own notification and controls say it; the floating pill is only for when it is not.
    void (on ? screenShareIndicator.show({ pill: !dictationManager?.notch?.alive }) : screenShareIndicator.hide());
  });
  // App logos for tool-call rows: the real icon of the app the agent is using.
  const appIconCache = new Map();
  ipcMain.handle("app:icon", async (event, name) => {
    authorize(event);
    const clean = String(name || "").replace(/[^\w .&+\-]/g, "").slice(0, 60);
    if (!clean || process.platform !== "darwin") return null;
    if (appIconCache.has(clean)) return appIconCache.get(clean);
    for (const dir of ["/Applications", "/System/Applications", "/System/Applications/Utilities", "/Applications/Utilities", "/System/Library/CoreServices", `${process.env.HOME}/Applications`]) {
      const candidate = `${dir}/${clean}.app`;
      if (existsSync(candidate)) {
        try {
          // The bundle's own .icns gives the real logo; the system file icon can come back generic.
          const { stdout } = await promisify(execFile)("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleIconFile", `${candidate}/Contents/Info.plist`]);
          let file = String(stdout).trim();
          if (file && !file.endsWith(".icns")) file += ".icns";
          const icns = `${candidate}/Contents/Resources/${file}`;
          if (file && existsSync(icns)) {
            const image = nativeImage.createFromPath(icns);
            if (!image.isEmpty()) { const url = image.resize({ width: 48, height: 48 }).toDataURL(); appIconCache.set(clean, url); return url; }
          }
        } catch { /* fall back to the system icon */ }
        try { const icon = await app.getFileIcon(candidate, { size: "large" }); const url = icon.toDataURL(); appIconCache.set(clean, url); return url; } catch { /* try the next folder */ }
      }
    }
    appIconCache.set(clean, null);
    return null;
  });
  ipcMain.on("voiceapp:state", (event, state) => {
    try { dictationManager?.notch?.send({ t: "app-call", active: Boolean(state?.active), state: String(state?.state || "Voice call").slice(0, 24), muted: Boolean(state?.muted), media: ["camera", "screen"].includes(state?.media) ? state.media : "none" }); } catch { /* notch not running */ }
  });
  ipcMain.handle("permissions:status", async (event) => { authorize(event); return { ok: true, status: dictationManager?.accessStatus() || {} }; });
  ipcMain.handle("permissions:ensure-all", async (event) => { authorize(event); return (await dictationManager?.ensureAllAccess({ open: true })) || { ok: false }; });
  ipcMain.handle("dictation:ensure-screen", async (event) => {
    authorize(event);
    return (await dictationManager?.ensureScreenAccess()) || { ok: true };
  });
  ipcMain.handle("dictation:ensure-camera", async (event) => {
    authorize(event);
    const camera = await dictationManager?.ensureCameraAccess();
    const status = await dictationManager?.permissionStatus();
    if (camera && camera.ok === false) return { ...status, ...camera };
    return { ok: true, ...(status || {}), ...(camera || {}) };
  });
  ipcMain.handle("dictation:open-microphone-settings", async (event) => {
    authorize(event);
    await dictationManager?.openMicrophoneSettings();
    return { ok: true };
  });
  ipcMain.handle("dictation:open-camera-settings", async (event) => {
    authorize(event);
    await dictationManager?.openCameraSettings();
    return { ok: true };
  });
  ipcMain.handle("dictation:renderer-ready", (event, ready) => { authorize(event); dictationManager?.setRendererReady(Boolean(ready)); return { ok: true }; });
  ipcMain.handle("dictation:get-settings", (event) => { authorize(event); return { ok: true, ...(dictationManager?.readFlowSettings() || {}) }; });
  ipcMain.handle("dictation:sync-settings", (event, settings) => { authorize(event); dictationManager?.writeFlowSettings(settings || {}); return { ok: true }; });
  ipcMain.handle("companion:get-state", (event) => {
    authorizeCompanion(event);
    return companionManager?.getState() || { phase: "idle" };
  });
  ipcMain.handle("companion:show", async (event) => { authorizeCompanion(event); await companionManager?.show(); return { ok: true }; });
  ipcMain.handle("companion:hide", (event) => { authorizeCompanion(event); companionManager?.hide(); return { ok: true }; });
  ipcMain.handle("companion:ask", async (event, payload) => {
    authorizeCompanion(event);
    return companionManager?.ask(String(payload?.text || ""));
  });
  ipcMain.handle("companion:see", async (event, payload) => {
    // Allow Companion overlay OR main Clyra window (voice call camera/screen vision)
    try {
      authorizeCompanion(event);
    } catch {
      authorize(event);
    }
    return companionManager?.seeScreen(String(payload?.question || ""));
  });
  // Timers, alarms and the stopwatch asked for in Clyra's chat are set on the Notch itself, exactly as when asked there.
  ipcMain.handle("notch:op", async (event, payload) => {
    authorize(event);
    const kind = String(payload?.kind || "");
    if (!["timer", "stopwatch", "alarm"].includes(kind)) return { ok: false, error: "Unsupported Notch action." };
    dictationManager?.notch?.send({
      t: "notch-op", kind, action: String(payload?.action || "start"),
      seconds: Number(payload?.seconds) || 0, label: String(payload?.label || "").slice(0, 40),
      hour: Number(payload?.hour), minute: Number(payload?.minute),
    });
    return { ok: true };
  });
  for (const action of ["start", "pause", "resume", "human-done", "stop", "message", "state"]) {
    ipcMain.handle(`computer:${action}`, async (event, payload) => { authorize(event); return handleComputerCommand(action, payload || {}); });
  }
  ipcMain.handle("desktop:see-screen", async (event, payload) => {
    authorize(event);
    return companionManager?.seeScreen(String(payload?.question || ""));
  });
  ipcMain.handle("companion:start-guide", async (event, payload) => {
    authorizeCompanion(event);
    return companionManager?.startGuide(String(payload?.question || ""));
  });
  ipcMain.handle("companion:start-control", async (event) => {
    authorizeCompanion(event);
    return companionManager?.startControl();
  });
  ipcMain.handle("companion:take-control", async (event) => {
    authorizeCompanion(event);
    return companionManager?.takeManualControl();
  });
  ipcMain.handle("companion:pause", async (event) => {
    authorizeCompanion(event);
    return companionManager?.pauseAi();
  });
  ipcMain.handle("companion:resume", async (event) => {
    authorizeCompanion(event);
    return companionManager?.resumeAi();
  });
  ipcMain.handle("companion:stop", async (event) => {
    authorizeCompanion(event);
    return companionManager?.stopControl();
  });
  ipcMain.handle("companion:action", async (event, payload) => {
    authorizeCompanion(event);
    return companionManager?.runDesktopAction(payload?.action || {});
  });
  ipcMain.handle("companion:expand", (event) => {
    authorizeCompanion(event);
    return companionManager?.expand() || { ok: true };
  });
  ipcMain.handle("companion:collapse", (event) => {
    authorizeCompanion(event);
    return companionManager?.collapse() || { ok: true };
  });
  // Main renderer may open the companion overlay.
  ipcMain.handle("companion:toggle", async (event) => {
    authorize(event);
    await companionManager?.toggle();
    return { ok: true, registered: Boolean(companionManager?.shortcutRegistered) };
  });
  ipcMain.on("smart-toolbar:action", (event, payload) => {
    if (!smartToolbarManager?.isSender(event.sender)) throw new Error("Untrusted smart toolbar IPC sender.");
    void smartToolbarManager.action(payload || {});
  });
  ipcMain.handle("google:status", (event) => { authorize(event); return googleWorkspaceManager?.status() || { connected:false }; });
  ipcMain.handle("google:sign-in", (event) => { authorize(event); return googleWorkspaceManager?.signIn() || { ok:false, error:"Google integration is unavailable." }; });
  ipcMain.handle("google:disconnect", (event) => { authorize(event); return googleWorkspaceManager?.disconnect() || { ok:true }; });
  ipcMain.handle("google:execute", (event, payload) => {
    authorize(event);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid Google Workspace IPC payload.");
    // Renderer input is only a request envelope. Tokens, credentials, raw API
    // responses, and filesystem paths never cross this boundary.
    const keys = Object.keys(payload);
    if (keys.some((key) => !["tool", "prompt", "runId", "service", "action", "args", "confirmed"].includes(key))) throw new Error("Unsupported Google Workspace IPC field.");
    return googleWorkspaceManager?.execute(payload) || { ok:false, text:"Google integration is unavailable." };
  });
  ipcMain.handle("research:execute", (event, payload) => {
    authorize(event);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid Deep Research IPC payload.");
    const keys = Object.keys(payload);
    if (keys.some((key) => !["prompt", "runId", "checkpointId", "answers", "action"].includes(key))) throw new Error("Unsupported Deep Research IPC field.");
    return deepResearchManager?.execute(payload) || { ok:false, text:"Deep Research is unavailable." };
  });
  ipcMain.handle("memory:list", (event, payload) => { authorize(event); return localMemoryManager?.list(String(payload?.userId || "local")) || []; });
  ipcMain.handle("memory:search", (event, payload) => { authorize(event); return localMemoryManager?.search({ userId:String(payload?.userId || "local"), query:String(payload?.query || ""), limit:Number(payload?.limit || 5) }) || []; });
  ipcMain.handle("memory:add", (event, payload) => { authorize(event); return localMemoryManager?.add({ userId:String(payload?.userId || "local"), text:String(payload?.text || ""), force:Boolean(payload?.force) }) || {saved:false}; });
  ipcMain.handle("memory:update", (event, payload) => { authorize(event); return localMemoryManager?.update({ userId:String(payload?.userId || "local"), id:String(payload?.id || ""), text:String(payload?.text || "") }) || {ok:false}; });
  ipcMain.handle("memory:remove", (event, payload) => { authorize(event); return localMemoryManager?.remove({ userId:String(payload?.userId || "local"), id:String(payload?.id || "") }) || {ok:false}; });
  ipcMain.handle("memory:clear", (event, payload) => { authorize(event); return localMemoryManager?.clear(String(payload?.userId || "local")) || {ok:false}; });
  if (isDevelopment) ipcMain.handle("google:diagnostic", (event, payload) => { authorize(event); return googleWorkspaceManager?.diagnostic(payload || {}) || { ok:false, stage:"desktop", errorCode:"GOOGLE_UNAVAILABLE" }; });
  ipcMain.handle("spotify:status", (event) => { authorize(event); return spotifyManager?.status() || { connected:false }; });
  ipcMain.handle("spotify:sign-in", (event) => { authorize(event); return spotifyManager?.signIn() || { ok:false, error:"Spotify integration is unavailable." }; });
  ipcMain.handle("spotify:disconnect", (event) => { authorize(event); return spotifyManager?.disconnect() || { ok:true }; });
  ipcMain.handle("spotify:profile", async (event) => { authorize(event); try { return { ok:true, profile: await spotifyManager?.getProfile() }; } catch (error) { return { ok:false, error: error?.message || "Spotify profile is unavailable.", code: error?.code }; } });
  ipcMain.handle("spotify:playlists", async (event) => { authorize(event); try { return { ok:true, playlists: await spotifyManager?.getPlaylists() }; } catch (error) { return { ok:false, error: error?.message || "Spotify playlists are unavailable.", code: error?.code }; } });
  ipcMain.handle("spotify:playlist-tracks", async (event, payload) => {
    authorize(event);
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.playlistId !== "string") throw new Error("Invalid Spotify playlist-tracks IPC payload.");
    try {
      return { ok:true, items: await spotifyManager?.getPlaylistTracks(payload.playlistId) };
    } catch (error) {
      const forbidden = error?.httpStatus === 403;
      return {
        ok:false,
        error: forbidden
          ? "Spotify only allows Clyra to open playlists you own or collaborate on."
          : error?.message || "Spotify playlist tracks are unavailable.",
        code: error?.errorCode || error?.code,
      };
    }
  });
  ipcMain.handle("spotify:devices", async (event) => { authorize(event); try { return { ok:true, devices: await spotifyManager?.getDevices() }; } catch (error) { return { ok:false, error: error?.message || "Spotify devices are unavailable.", code: error?.code }; } });
  ipcMain.handle("spotify:playback-state", async (event) => { authorize(event); try { return { ok:true, state: await spotifyManager?.getPlaybackState() }; } catch (error) { return { ok:false, error: error?.message || "Spotify playback state is unavailable.", code: error?.code }; } });
  ipcMain.handle("spotify:queue", async (event) => { authorize(event); try { return { ok:true, queue: await spotifyManager?.getQueue() }; } catch (error) { return { ok:false, error: error?.message || "Spotify queue is unavailable.", code: error?.code }; } });
  ipcMain.handle("spotify:recently-played", async (event) => { authorize(event); try { const history = await spotifyManager?.getRecentlyPlayed(); return { ok:true, tracks: history?.tracks || [], contexts: history?.contexts || [] }; } catch (error) { return { ok:false, error: error?.message || "Spotify recently played items are unavailable.", code: error?.httpStatus === 403 ? "SPOTIFY_SCOPE_REQUIRED" : error?.code }; } });
  ipcMain.handle("spotify:prepare-device", async (event, payload) => {
    authorize(event);
    const preferId = payload && typeof payload === "object" && typeof payload.preferId === "string" ? payload.preferId.slice(0, 128) : "";
    try {
      return { ok:true, device: await spotifyManager?.prepareDevice({ preferId }) };
    } catch (error) {
      return { ok:false, error: error?.message || "No Spotify device is available.", code: error?.code };
    }
  });
  ipcMain.handle("spotify:lyrics", async (event, payload) => {
    authorize(event);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid Spotify lyrics IPC payload.");
    const keys = Object.keys(payload);
    if (keys.some((key) => !["trackName", "artistName", "albumName", "durationMs"].includes(key))) throw new Error("Unsupported Spotify lyrics IPC field.");
    if (typeof payload.trackName !== "string" || typeof payload.artistName !== "string") throw new Error("Invalid Spotify lyrics track details.");
    try {
      return { ok:true, lyrics: await spotifyManager?.getLyrics(payload) };
    } catch (error) {
      return { ok:false, error: error?.message || "Lyrics are unavailable for this track.", code: error?.code };
    }
  });
  ipcMain.handle("spotify:saved-tracks", async (event) => { authorize(event); try { return { ok:true, tracks: await spotifyManager?.getSavedTracks() }; } catch (error) { return { ok:false, error: error?.message || "Spotify saved tracks are unavailable.", code: error?.code }; } });
  for (const [channel, method] of [["spotify:library-contains", "libraryContains"], ["spotify:library-save", "saveLibrary"], ["spotify:library-remove", "removeLibrary"]]) {
    ipcMain.handle(channel, async (event, payload) => {
      authorize(event);
      if (!payload || typeof payload !== "object" || Array.isArray(payload) || !Array.isArray(payload.uris) || payload.uris.some((uri) => typeof uri !== "string")) {
        throw new Error("Invalid Spotify library IPC payload.");
      }
      try {
        const result = await spotifyManager?.[method](payload.uris);
        return { ok: true, ...(method === "libraryContains" ? { contains: result } : {}) };
      } catch (error) {
        return { ok: false, error: error?.message || "Spotify library request failed.", code: error?.code || error?.errorCode };
      }
    });
  }
  ipcMain.handle("spotify:search", async (event, payload) => {
    authorize(event);
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.query !== "string") throw new Error("Invalid Spotify search IPC payload.");
    try {
      return { ok:true, ...(await spotifyManager?.search(payload.query, payload.types, payload.limit)) };
    } catch (error) {
      return { ok:false, error: error?.message || "Spotify search failed.", code: error?.code };
    }
  });
  const SPOTIFY_BROWSE_KINDS = new Set(["artist", "artist-top-tracks", "artist-albums", "album", "search-all", "followed-artists", "saved-albums", "top-artists", "top-tracks", "new-releases", "made-for-you", "popular-playlists", "recommendations", "is-following", "follow-artist", "unfollow-artist", "create-playlist", "add-to-playlist"]);
  ipcMain.handle("spotify:browse", async (event, payload) => {
    authorize(event);
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.kind !== "string" || !SPOTIFY_BROWSE_KINDS.has(payload.kind)) throw new Error("Invalid Spotify browse IPC payload.");
    const args = payload.args && typeof payload.args === "object" && !Array.isArray(payload.args) ? payload.args : {};
    try {
      return { ok:true, ...(await spotifyManager?.browse(payload.kind, args)) };
    } catch (error) {
      const scopeMissing = error?.httpStatus === 401 || error?.httpStatus === 403;
      const writing = ["follow-artist", "unfollow-artist", "create-playlist", "add-to-playlist"].includes(payload.kind);
      return {
        ok:false,
        error: scopeMissing && writing ? "Reconnect Spotify (profile menu → Log out, then Connect) to allow editing playlists and following artists." : error?.message || "Spotify request failed.",
        code: error?.errorCode || error?.code,
      };
    }
  });
  ipcMain.handle("spotify:control", async (event, payload) => {
    authorize(event);
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.action !== "string") throw new Error("Invalid Spotify control IPC payload.");
    const keys = Object.keys(payload);
    if (keys.some((key) => !["action", "deviceId", "positionMs", "volumePercent", "contextUri", "uris", "play", "state", "uri", "offsetUri", "offsetPosition"].includes(key))) throw new Error("Unsupported Spotify control IPC field.");
    try {
      await spotifyManager?.control(payload.action, payload);
      return { ok:true };
    } catch (error) {
      return { ok:false, error: error?.message || "Spotify control action failed.", code: error?.code };
    }
  });
}

/* ------------------------------------------------------------------ */
/* Integrated terminal — real PTY shells owned by the main process.    */
/* ------------------------------------------------------------------ */
{
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  let nodePty = null;
  try {
    nodePty = require("node-pty");
  } catch {
    /* piped-shell fallback below */
  }
  const terminalSessions = new Map(); // sender id + tab id -> { pty, buffer }
  const TERMINAL_BUFFER_LIMIT = 64 * 1024;

  function terminalDir(projectId) {
    const safe = String(projectId || "scratch").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 96) || "scratch";
    const nativeRoot = path.join(app.getPath("userData"), "projects", safe, "files");
    const developmentRoot = path.join(process.cwd(), "projects", safe, "files");
    const root = existsSync(nativeRoot) ? nativeRoot : existsSync(developmentRoot) ? developmentRoot : nativeRoot;
    fs.mkdir(root, { recursive: true }).catch(() => undefined);
    return root;
  }

  function terminalEnvironment(cwd) {
    const inherited = ["PATH", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "SYSTEMROOT", "SystemRoot", "WINDIR", "ComSpec", "PATHEXT"];
    const env = { TERM: "xterm-256color", HOME: cwd, USER: "clyra", LOGNAME: "clyra", CLYRA_TERMINAL_ROOT: cwd };
    for (const key of inherited) if (process.env[key]) env[key] = process.env[key];
    return env;
  }

  function shellArgs(shell) {
    const name = path.basename(shell).toLowerCase();
    if (name === "zsh") return ["-f"];
    if (name === "bash") return ["--noprofile", "--norc"];
    return [];
  }

  function spawnTerminalShell(cwd) {
    const shell = process.platform === "win32" ? "powershell.exe" : process.env.SHELL || "/bin/bash";
    if (nodePty) {
      try {
      const pty = nodePty.spawn(shell, shellArgs(shell), {
          name: "xterm-256color",
          cols: 100,
          rows: 30,
          cwd,
          env: terminalEnvironment(cwd),
        });
        return {
          write: (data) => { try { pty.write(data); } catch { /* closed */ } },
          resize: (cols, rows) => { try { pty.resize(cols, rows); } catch { /* closed */ } },
          kill: () => { try { pty.kill(); } catch { /* closed */ } },
          onData: (cb) => pty.onData(cb),
          onExit: (cb) => pty.onExit(({ exitCode }) => cb(exitCode)),
        };
      } catch (error) {
        // A package can be installed for Node while its Electron ABI binary is
        // unavailable. Do not reject terminal:open in that case — use the
        // interactive fallback below instead.
        console.warn("[terminal] node-pty spawn failed; using expect fallback:", error?.message || error);
      }
    }
    // Keep the desktop fallback interactive too. A piped zsh does not emit a
    // prompt and can leave line editing unusable, which made the Vibe terminal
    // look like it failed even though a process existed. `expect` provides a
    // small local pseudo-terminal when node-pty's native module is unavailable.
    const expectScript = "set timeout -1; spawn -noecho $env(CLYRA_TERMINAL_SHELL) -i; interact";
    const child = process.platform === "win32"
      ? spawn(shell, ["-NoLogo", "-NoExit"], { cwd, env: terminalEnvironment(cwd), stdio: ["pipe", "pipe", "pipe"] })
      : spawn("/usr/bin/expect", ["-c", expectScript], {
          cwd,
          env: { ...terminalEnvironment(cwd), CLYRA_TERMINAL_SHELL: shell },
          stdio: ["pipe", "pipe", "pipe"],
        });
    const listeners = [];
    const exitListeners = [];
    child.stdout.on("data", (chunk) => { const data = chunk.toString("utf8"); for (const cb of listeners) cb(data); });
    child.stderr.on("data", (chunk) => { const data = chunk.toString("utf8"); for (const cb of listeners) cb(data); });
    child.on("exit", (code) => { for (const cb of exitListeners) cb(code ?? 0); });
    return {
      write: (data) => { try { child.stdin.write(String(data)); } catch { /* closed */ } },
      resize: () => undefined,
      kill: () => { try { child.kill(); } catch { /* closed */ } },
      onData: (cb) => listeners.push(cb),
      onExit: (cb) => exitListeners.push(cb),
    };
  }

  ipcMain.handle("dialog:select-folder", async (event) => {
    authorize(event);
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openDirectory", "createDirectory"],
      title: "Open Existing Project",
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    return { canceled: false, path: result.filePaths[0] };
  });

  ipcMain.handle("terminal:open", (event, payload) => {
    authorize(event);
    const senderId = event.sender.id;
    const tabId = String(payload?.tabId || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "default";
    const sessionId = `${senderId}:${tabId}`;
    const existing = terminalSessions.get(sessionId);
    // The terminal panel can collapse, remount, or switch tabs without
    // replacing the user's shell. Only an explicit close/restart kills it.
    if (existing) {
      return { ok: true, cwd: existing.cwd };
    }
    const cwd = terminalDir(String(payload?.projectId || ""));
    const shell = spawnTerminalShell(cwd);
    const session = { shell, buffer: "", createdAt: Date.now(), cwd };
    shell.onData((data) => {
      session.buffer = (session.buffer + data).slice(-TERMINAL_BUFFER_LIMIT);
      if (!event.sender.isDestroyed()) event.sender.send("terminal:data", { tabId, data });
    });
    shell.onExit((code) => {
      if (!event.sender.isDestroyed()) event.sender.send("terminal:exit", { tabId, code });
    });
    terminalSessions.set(sessionId, session);
    return { ok: true, cwd };
  });

  ipcMain.handle("terminal:write", (event, payload) => {
    authorize(event);
    const tabId = String(payload?.tabId || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "default";
    const session = terminalSessions.get(`${event.sender.id}:${tabId}`);
    session?.shell.write(String(payload?.data || ""));
    return { ok: true };
  });

  ipcMain.handle("terminal:resize", (event, payload) => {
    authorize(event);
    const tabId = String(payload?.tabId || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "default";
    const session = terminalSessions.get(`${event.sender.id}:${tabId}`);
    const cols = Math.max(20, Math.min(400, Number(payload?.cols) || 100));
    const rows = Math.max(4, Math.min(200, Number(payload?.rows) || 30));
    session?.shell.resize(cols, rows);
    return { ok: true };
  });

  ipcMain.handle("terminal:kill", (event, payload) => {
    authorize(event);
    const tabId = String(payload?.tabId || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "default";
    const sessionId = `${event.sender.id}:${tabId}`;
    const session = terminalSessions.get(sessionId);
    session?.shell.kill();
    terminalSessions.delete(sessionId);
    return { ok: true };
  });
}

function resizeUi() {
  if (!mainWindow || !uiView) return;
  const [width, height] = mainWindow.getContentSize();
  uiView.setBounds({ x: 0, y: 0, width, height });
  void browserManager?.setSurface({ visible: browserManager.surface.visible });
}

async function createWindow() {
  if (mainWindow) return mainWindow;
  if (createWindowPromise) return createWindowPromise;

  createWindowPromise = (async () => {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    // The workspace collapses to one column below 720px, so the window can
    // narrow to a phone-sized content width as well.
    minWidth: 360,
    minHeight: 680,
    show: false,
    backgroundColor: "#ffffff",
    // Keep Clyra's custom canvas on macOS, but retain the native caption
    // controls on Windows 10/11. A hidden macOS-style title bar on Windows
    // leaves users without reliable move/minimise/close affordances.
    titleBarStyle: process.platform === "darwin" ? "hidden" : "default",
    title: "Clyra",
  });
  uiView = new WebContentsView({
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
      // Keep dictation capture + IPC responsive while Clyra is in the background.
      backgroundThrottling: false,
    },
  });
  mainWindow.contentView.addChildView(uiView);
  resizeUi();
  // Clyra's renderer takes over dictation only while it is loaded and has said
  // so; a reload or crash hands the hotkey straight back to the standalone path.
  uiView.webContents.on("console-message", (details) => {
    const text = String(details?.message ?? "");
    if (text.startsWith("[flow-ui]")) console.log(text);
  });
  uiView.webContents.on("did-start-loading", () => dictationManager?.setRendererReady(false));
  uiView.webContents.on("render-process-gone", () => dictationManager?.setRendererReady(false));
  uiView.webContents.on("destroyed", () => dictationManager?.setRendererReady(false));

  browserManager = new ChromiumBrowserManager({
    window: mainWindow,
    uiView,
    userDataPath: path.join(app.getPath("userData"), "browser"),
    downloadsPath: app.getPath("downloads"),
  });
  surfaceManager = new ChromiumSurfaceManager({ window: mainWindow });
  smartToolbarManager = new SmartToolbarManager({
    uiContents: () => uiView?.webContents ?? null,
    preloadPath: path.join(here, "smart-toolbar-preload.cjs"),
    toolbarPath: path.join(here, "smart-toolbar.html"),
    serviceUrl: () => `http://127.0.0.1:${appPort}`,
    isSuppressed: () => Boolean(dictationManager && dictationManager.phase !== "idle"),
  });
  googleWorkspaceManager = new GoogleWorkspaceManager({
    tokenPath: path.join(app.getPath("userData"), "google-workspace.dat"),
    uiContents: () => uiView?.webContents ?? null,
    development: isDevelopment,
    clientId: process.env.CLYRA_GOOGLE_CLIENT_ID,
    clientSecret: process.env.CLYRA_GOOGLE_CLIENT_SECRET,
    serviceUrl: () => `http://127.0.0.1:${appPort}`,
  });
  spotifyPlayerHost = new SpotifyPlayerHost({
    preloadPath: path.join(here, "spotify-player-preload.cjs"),
    htmlPath: path.join(here, "spotify-player.html"),
    getToken: () => spotifyManager.accessToken(),
  });
  spotifyManager = new SpotifyManager({
    playerHost: spotifyPlayerHost,
    tokenPath: path.join(app.getPath("userData"), "spotify.dat"),
    uiContents: () => uiView?.webContents ?? null,
    development: isDevelopment,
    // The only Spotify credential Clyra ever configures — a Client ID, set
    // by the developer in the local ignored .env / .env.local. PKCE means no
    // Client Secret is needed anywhere in this desktop app.
    clientId: process.env.CLYRA_SPOTIFY_CLIENT_ID,
    redirectPort: process.env.CLYRA_SPOTIFY_REDIRECT_PORT,
  });
  deepResearchManager = new DeepResearchManager({
    uiContents: () => uiView?.webContents ?? null,
    development: isDevelopment,
    serviceUrl: () => `http://127.0.0.1:${appPort}`,
  });
  localMemoryManager = new LocalMemoryManager({ filePath:path.join(app.getPath("userData"), "clyra-memory.dat"), development:isDevelopment });
  screenCaptureService = new ScreenCaptureService();
  desktopControlService = new DesktopControlService();
  const notchPassThrough = () => dictationManager?.notch?.send({ t: "passthrough", ms: 700 });
  computerOverlay = new ComputerOverlay({
    overlayHtml: path.join(here, "computer-overlay.html"),
    barHtml: path.join(here, "computer-bar.html"),
    barPreload: path.join(here, "computer-bar-preload.cjs"),
  });
  computerOverlay.onInject = notchPassThrough;
  computerRun = new ComputerRun({ desktop: desktopControlService, overlay: computerOverlay, getServiceUrl: () => `http://127.0.0.1:${appPort}`, getServiceToken: () => serviceToken, emit: publishComputerEvent });
  computerOverlay.registerIpc(() => computerRun);
  companionManager = new CompanionManager({
    preloadPath: path.join(here, "companion-preload.cjs"),
    htmlPath: path.join(here, "companion.html"),
    getServiceUrl: () => `http://127.0.0.1:${appPort}`,
    capture: screenCaptureService,
    desktop: desktopControlService,
    analyseVision: analyseCompanionVision,
    askModel: askCompanionModel,
  });
  await browserManager.initialize();
  await smartToolbarManager.initialize();
  registerIpc();

  // Every global shortcut lives in one registry (electron/hotkeys.mjs): the palette on the welcome screen lists them and
  // lets the person record a new combination for each.
  const runInPage = (script) => { const contents = uiView?.webContents; if (contents && !contents.isDestroyed()) void contents.executeJavaScript(script, true).catch(() => {}); };
  hotkeyManager = new HotkeyManager({
    userData: app.getPath("userData"),
    authorize,
    readonly: [
      { id: "dictation", label: "Dictation (Flow): tap to start and stop", group: "Voice", accelerator: "Right Option tap", note: "Change it in the Flow menu" },
      { id: "dictationAlt", label: "Dictation (Flow), alternative", group: "Voice", accelerator: dictationManager?.shortcut || "Control+Space" },
      { id: "voiceCallTap", label: "Voice call on the Notch: double-tap", group: "Voice", accelerator: "Right Option ×2" },
      { id: "companion", label: "Clyra companion", group: "General", accelerator: "Alt+J" },
      { id: "aiStop", label: "Emergency stop for AI control", group: "AI control", accelerator: COMPUTER_STOP_SHORTCUT },
    ],
    actions: {
      front: async () => {
        await showOrCreateWindow();
        const win = mainWindow;
        if (!win || win.isDestroyed()) return;
        if (win.isMinimized()) win.restore();
        // Over full-screen apps and on whichever Space is current, then settle back to a normal window.
        try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch { /* older Electron */ }
        if (process.platform === "darwin") app.show();
        win.show();
        win.moveTop();
        win.focus();
        app.focus({ steal: true });
        win.setAlwaysOnTop(true, "floating");
        setTimeout(() => { try { win.setAlwaysOnTop(false); win.setVisibleOnAllWorkspaces(false); } catch { /* closed */ } }, 500);
      },
      hotkeys: () => activateClyraShortcut("hotkeys:toggle"),
      taskview: () => activateClyraShortcut("taskview:toggle"),
      taskviewAll: () => activateClyraShortcut("taskview:all"),
      launcher: () => activateClyraShortcut("launcher:toggle"),
      newChat: () => activateClyraShortcut("chat:new"),
      sidebar: () => activateClyraShortcut("sidebar:toggle"),
      voiceCall: () => dictationManager?.toggleVoiceCall(),
      callMute: () => {
        if (dictationManager?.callMode) {
          dictationManager.callMuted = !dictationManager.callMuted;
          if (dictationManager.callMuted && ["listening", "arming"].includes(dictationManager.phase)) dictationManager.cancel(); else void dictationManager.listenForCall();
        } else uiView?.webContents?.send("voiceapp:command", "togglemute", "");
      },
      screenShare: () => runInPage('window.__clyraVoiceMedia && window.__clyraVoiceMedia("screen")'),
      camera: () => runInPage('window.__clyraVoiceMedia && window.__clyraVoiceMedia("camera")'),
      aiPause: () => { if (!computerRun?.active) return; return computerRun.run?.status === "paused" ? computerRun.resume() : computerRun.pause(); },
      notchToggle: () => { notchPanelOpen = !notchPanelOpen; return promisify(execFile)("open", ["-g", "-a", notchBundle, notchPanelOpen ? "notch://expand" : "notch://collapse"]); },
      notchRestart: async () => { spawn("pkill", ["-f", notchExecutable], { stdio: "ignore" }); await new Promise((resolve) => setTimeout(resolve, 1400)); await launchNotch(); },
      notchQuit: () => { spawn("pkill", ["-f", notchExecutable], { stdio: "ignore" }); },
      reload: () => uiView?.webContents?.reload(),
      restart: () => restartClyra(),
      devtools: () => uiView?.webContents?.toggleDevTools(),
    },
  });
  try { await hotkeyManager.load(); } catch (error) { console.warn("[hotkeys] could not start:", error); }

  // Clyra Flow’s Cmd/Ctrl+L shortcut is registered by DictationManager during
  // startup, before the chat renderer mounts, so it is genuinely system-wide.

  if (process.env.CLYRA_COMPANION_SMOKE === "1") {
    setTimeout(() => {
      void companionManager?.runSmoke().then((report) => {
        console.log("[companion-smoke]", JSON.stringify(report));
        if (process.env.CLYRA_COMPANION_SMOKE_EXIT === "1") {
          destroyNativeManagers();
          app.exit(report?.ok ? 0 : 1);
        }
      });
    }, 2500);
  }

  mainWindow.on("resize", resizeUi);
  // The window close control is an application exit UNLESS Clyra Anywhere is
  // on, in which case closing the window is expected to leave dictation, the
  // selection overlay and the agent running — that is the entire point of
  // the feature. Off (the default), this is byte-for-byte the original
  // behaviour: destroy the native managers, quit.
  mainWindow.on("close", (event) => {
    if (quitting) return;
    if (keepRunningInBackground()) {
      event.preventDefault();
      mainWindow?.hide();
      return;
    }
    event.preventDefault();
    // Release native children while the parent BrowserWindow is still valid.
    // Electron otherwise may destroy a child WebContentsView before its
    // manager receives the later `closed` event.
    destroyNativeManagers();
    app.quit();
  });
  mainWindow.on("closed", () => {
    destroyNativeManagers();
    if (uiView && !uiView.webContents.isDestroyed()) uiView.webContents.close({ waitForBeforeUnload: false });
    uiView = null;
    mainWindow = null;
  });

  uiView.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  const hideNativeSurfaces = () => {
    browserManager?.setSurface({ visible: false });
    surfaceManager?.hideAll();
  };
  uiView.webContents.on("did-start-loading", hideNativeSurfaces);
  uiView.webContents.on("render-process-gone", () => {
    hideNativeSurfaces();
    uiView?.webContents.reload();
  });
  uiView.webContents.on("did-finish-load", () => {
    mainWindow?.show();
    mainWindow?.focus();
    // Register Clyra under System Settings → Privacy (Microphone / Camera).
    // Only prompt when macOS has never asked for this bundle identity.
    void primeMacOsMediaAccess();
  });
  // Cookie the per-launch service token onto the UI origin before the first
  // navigation so every same-origin fetch/XHR/WebSocket the real Clyra
  // window makes carries it automatically — see lib/security/service-token.ts.
  await uiView.webContents.session.cookies.set({
    url: `http://127.0.0.1:${appPort}`,
    name: "clyra_token",
    value: serviceToken,
    httpOnly: true,
    sameSite: "strict",
  });
  // A reload or redirect that interrupts the first load (ERR_ABORTED) is harmless; it must not abort start-up.
  await uiView.webContents.loadURL(`http://127.0.0.1:${appPort}`).catch((error) => { if (error?.code !== "ERR_ABORTED" && error?.errno !== -3) throw error; });
  // Pre-warm OpenCluely in the background so ⌘/ toggles instantly.
  // OpenCluely is an optional companion cloned on demand; with no install there
  // is nothing to warm, so stay quiet instead of logging a misleading warning.
  const openCluelyInstalled = existsSync(path.join(projectRoot, "apps", "opencluely", "node_modules", ".bin", "electron"));
  if (openCluelyInstalled) setTimeout(() => {
    void spawnOpenCluelyApp().then((result) => {
      if (result?.ok) console.log("[opencluely] pre-warmed (control API ready for ⌘/)");
      else console.warn("[opencluely] pre-warm skipped:", result?.error || "unknown");
    });
  }, 1200);
  return mainWindow;
  })();

  try {
    return await createWindowPromise;
  } finally {
    createWindowPromise = null;
  }
}

/**
 * Ask macOS for mic/camera once so "Clyra" appears in Privacy settings.
 * Skips when already granted/denied (does not spam System Settings).
 */
async function primeMacOsMediaAccess() {
  if (process.platform !== "darwin") return;
  for (const kind of ["microphone", "camera"]) {
    try {
      const status = systemPreferences.getMediaAccessStatus(kind);
      if (status !== "not-determined" && status !== "unknown") continue;
      const granted = await systemPreferences.askForMediaAccess(kind);
      console.log(`[privacy] ${kind} access → ${granted ? "granted" : "denied"} (was ${status})`);
    } catch (error) {
      console.warn(`[privacy] could not request ${kind} access:`, error?.message || error);
    }
  }
}

/**
 * Clyra Flow comes up FIRST and on its own: hotkey, hidden mic window and the
 * speech engine are live within a fraction of a second of launch, long before
 * (or entirely without) Clyra's window and local service.
 */
function initFlowEarly() {
  if (dictationManager) return;
  flowEngine = new FlowEngine({ projectRoot });
  flowNative = new FlowNative({
    preloadPath: path.join(here, "flow-capture-preload.cjs"),
    capturePath: path.join(here, "flow-capture.html"),
  });
  dictationManager = new DictationManager({
    uiContents: () => uiView?.webContents ?? null,
    preloadPath: path.join(here, "dictation-preload.cjs"),
    pillPath: path.join(here, "dictation-pill.html"),
    native: flowNative,
    engine: flowEngine,
    settingsPath: path.join(app.getPath("userData"), "flow-settings.json"),
    // Optional language-model polish, available only while Clyra's service is up.
    // Applies a spoken instruction ("make it sound smarter") to selected text; boots the service if needed.
    optimiseViaService: async (body) => {
      if (!appPort || !fullBootPromise) await Promise.race([ensureFullBoot(), new Promise((resolve) => setTimeout(resolve, 25_000))]).catch(() => undefined);
      if (!appPort) return "";
      const response = await fetch(`http://127.0.0.1:${appPort}/api/dictation/optimise`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: `clyra_token=${serviceToken}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(40_000),
      });
      const payload = await response.json().catch(() => null);
      return response.ok && payload?.ok && payload.source !== "local-fallback" ? String(payload.text || "") : "";
    },
    cleanupViaService: async (body) => {
      if (!appPort || !fullBootPromise) return "";
      const response = await fetch(`http://127.0.0.1:${appPort}/api/dictation/cleanup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: `clyra_token=${serviceToken}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6_500),
      });
      const payload = await response.json().catch(() => null);
      return response.ok && payload?.ok ? String(payload.text || "") : "";
    },
  });
  void Promise.resolve(dictationManager.initialize()).then(() => rebuildTrayMenu?.());
  // Test hook (off unless CLYRA_FLOW_TEST_PORT is set): lets automated checks drive the
  // exact same hold/tap gesture the Right Option key produces, on loopback only.
  if (process.env.CLYRA_FLOW_TEST_PORT) {
    http.createServer((req, res) => {
      const route = String(req.url || "").split("?")[0];
      if (route === "/press") dictationManager?.machine.press();
      else if (route === "/release") dictationManager?.machine.release();
      else if (route === "/tap") dictationManager?.hotkeyPressed();
      else if (route === "/open") void showOrCreateWindow();
      else if (route === "/reset") dictationManager?.forceReset();
      else if (route === "/hotkey") { const id = new URL(req.url, "http://x").searchParams.get("id"); if (id) dictationManager?.applyHotkey(id); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(dictationManager?.hotkeyInfo())); return; }
      else if (route === "/present") { const q = new URL(req.url, "http://x").searchParams; dictationManager?.setState({ phase: "processing", detail: "Thinking" }); void dictationManager?.presentAndInsert({ raw: q.get("raw") || "", text: q.get("text") || "inserted", target: { application: q.get("app") || "", selectedText: "" } }).then((r) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(r)); }).catch((e) => res.end(String(e))); return; }
      else if (route === "/insert") { const q = new URL(req.url, "http://x").searchParams; void dictationManager?.insert({ text: q.get("text") || "inserted", target: { application: q.get("app") || "", selectedText: q.get("sel") || "" } }).then((r) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(r)); }).catch((e) => res.end(String(e))); return; }
      else if (route === "/pillinfo") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(dictationManager?.pillInfo())); return; }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ phase: dictationManager?.phase, nativeActive: Boolean(dictationManager?.nativeActive), detail: dictationManager?.payload?.detail, rendererReady: Boolean(dictationManager?.rendererReady), window: Boolean(mainWindow), service: Boolean(fullBootPromise) }));
    }).listen(Number(process.env.CLYRA_FLOW_TEST_PORT), "127.0.0.1");
  }
  void flowNative.ensureWindow();
  // Load the speech model now so the very first dictation is already warm.
  flowEngine.warm().catch((error) => console.warn("[flow] speech engine not ready:", error?.message || error));
}

/** The heavy half of Clyra (browser bridge + local service); started lazily in background mode. */
function ensureFullBoot() {
  if (!fullBootPromise) {
    fullBootPromise = (async () => {
      // No dock.show() here: dictation can boot the service in the background, and the Dock icon popping
      // up looked like a random app opening. showOrCreateWindow() shows the Dock when a window is wanted.
      configureUiSession();
      reportDesktopLifecycle("booting browser bridge");
      await startBrowserBridge();
      reportDesktopLifecycle("browser bridge resolved; starting service");
      startLocalService();
      await waitForService();
      void launchNotch();
      startNotchMediaLink();
    })().catch((error) => {
      // A failed start must not be cached: the next "Open Clyra" gets a fresh attempt.
      fullBootPromise = null;
      throw error;
    });
  }
  return fullBootPromise;
}

async function boot() {
  initAnywhereSettings(app.getPath("userData"));
  initFlowEarly();
  syncAnywhereTray();
  Menu.setApplicationMenu(null);
  if (backgroundLaunch && keepRunningInBackground()) {
    // Login-item start: Flow only. The window and service wait until Clyra is opened.
    app.dock?.hide?.();
    console.log("[flow] background start — Clyra opens on demand");
    return;
  }
  await ensureFullBoot();
  await createWindow();
}

app.whenReady().then(() => {
  // Set the Dock icon once the app is ready (reliably, vs. at module load).
  try {
    const bloubIcon = path.join(here, "..", "build", "icon.icns");
    if (existsSync(bloubIcon)) app.dock?.setIcon?.(bloubIcon);
  } catch { /* cosmetic */ }
  bootPromise = boot();
  return bootPromise;
}).catch(async (error) => {
  console.error(error);
  await dialog.showMessageBox({ type: "error", title: "Clyra could not start", message: error.message || String(error) });
  app.quit();
});

app.on("activate", () => {
  if (mainWindow) {
    mainWindow.show();
    return;
  }
  // macOS can emit `activate` during initial boot. Wait for the boot service
  // before creating a window so we never race `loadURL` or register IPC twice.
  if (bootPromise) {
    void bootPromise.then(() => showOrCreateWindow()).catch(() => undefined);
  }
});

app.on("window-all-closed", () => {
  // Mirrors the per-window close handler above: quitting on every window
  // closing is still the default, and still exactly what happened before
  // this feature existed. Clyra Anywhere is the one case that keeps the
  // process — and with it dictation, the selection overlay and the tray —
  // alive with no windows open at all.
  if (keepRunningInBackground()) return;
  app.quit();
});

process.once("SIGINT", () => { forceQuit = true; app.quit(); });
process.once("SIGTERM", () => { forceQuit = true; app.quit(); });

app.on("before-quit", (event) => {
  if (quitting) return;
  // Packaged Clyra keeps Flow alive in the tray when it is quit from the Dock /
  // Cmd+Q, so the dictation hotkey keeps working. "Quit Clyra" in the tray quits for real.
  if (!forceQuit && app.isPackaged && keepRunningInBackground()) {
    event.preventDefault();
    mainWindow?.hide();
    app.dock?.hide?.();
    return;
  }
  event.preventDefault();
  quitting = true;
  bridgeServer?.close();
  destroyNativeManagers();
  stopNotch();

  const service = serviceProcess;
  if (!service || service.exitCode != null || service.killed) {
    app.exit(0);
    return;
  }

  const finish = () => {
    clearTimeout(forceTimer);
    // The original quit event was intentionally prevented to give the local
    // service time to stop. Exit explicitly once cleanup is complete; calling
    // app.quit() here can be ignored on macOS after that cancelled event.
    app.exit(0);
  };
  const forceTimer = setTimeout(() => {
    if (service.exitCode == null) service.kill("SIGKILL");
    finish();
  }, 8_000);
  service.once("exit", finish);
  service.kill("SIGTERM");
});
