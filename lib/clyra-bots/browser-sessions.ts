/**
 * Per-bot browser sessions for Clyra Bots.
 *
 * Every bot gets its own isolated Playwright BrowserContext (its own cookies,
 * storage, tabs and history). The home page is the real local Clyra app,
 * deep-linked straight into the bot's tool (`/?embedTool=…`) — bots are
 * spawned into their workspace, not the welcome screen.
 *
 * The model sees text only: structured DOM snapshots (roles, accessible
 * names, text) come back through tool results. Frames are captured for the
 * human screen viewer and never enter a model request.
 */
import type { Browser, BrowserContext, Page } from "playwright";

export interface BotBrowserSession {
  botId: string;
  url: string;
  title: string;
  viewport: { width: number; height: number };
  working: boolean;
  cursor: { x: number; y: number; kind?: string; id: number } | null;
  frameVersion: number;
  watching: number;
  watchingUntil: number;
  openTool?: string;
}

const DEFAULT_VIEWPORT = { width: 1280, height: 800 };

export class BotsBrowserManager {
  private browser: Browser | null = null;
  private sessions = new Map<string, { context: BrowserContext; page: Page; session: BotBrowserSession; frameBuffer: Buffer | null; captureTimer: NodeJS.Timeout | null }>();
  private localBaseUrl = "";
  private warmed = false;

  setLocalBaseUrl(base: string) {
    this.localBaseUrl = base;
    this.warmLocalAppSoon();
  }

  /**
   * In dev the local app's modules are transformed on first request, which
   * makes a bot's very first page load slow. One quiet headless visit after
   * boot warms Vite's transform cache for the whole app, so every bot's
   * session (and this machine's own reloads) start fast. Retried a few times
   * in case the server is still booting; never blocks anything.
   */
  private warmLocalAppSoon() {
    if (this.warmed) return;
    const delaysMs = [45_000, 150_000, 360_000];
    let attempt = 0;
    const tryOnce = async () => {
      if (this.warmed || !this.localBaseUrl) return;
      try {
        const browser = await this.ensureBrowser();
        const context = await browser.newContext({ viewport: DEFAULT_VIEWPORT });
        const page = await context.newPage();
        await page.goto(`${this.localBaseUrl}/`, { waitUntil: "domcontentloaded", timeout: 90_000 });
        await page.waitForTimeout(8_000);
        await context.close();
        this.warmed = true;
      } catch {
        if (attempt < delaysMs.length - 1) {
          attempt += 1;
          setTimeout(() => void tryOnce(), delaysMs[attempt]);
        }
      }
    };
    setTimeout(() => void tryOnce(), delaysMs[0]);
  }

  getLocalBaseUrl() {
    return this.localBaseUrl;
  }

  /** Deep link into a Clyra tool — the bot opens its workspace, not the welcome screen. */
  localUrlForTool(tool?: string) {
    if (tool === "notes") return `${this.localBaseUrl}/notes`;
    const params = tool && tool !== "chat" ? `?embedTool=${encodeURIComponent(tool)}` : "";
    return `${this.localBaseUrl}/${params}`;
  }

  async closeAll() {
    for (const entry of this.sessions.values()) {
      if (entry.captureTimer) clearInterval(entry.captureTimer);
      await entry.context.close().catch(() => undefined);
    }
    this.sessions.clear();
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
  }

  private async ensureBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    const { chromium } = await import("playwright");
    this.browser = await chromium.launch({ headless: true });
    return this.browser;
  }

  async sessionFor(botId: string, openTool?: string): Promise<{ session: BotBrowserSession; page: Page }> {
    let entry = this.sessions.get(botId);
    if (entry) {
      if (openTool) {
        entry.session.openTool = openTool;
        await entry.page.goto(this.localUrlForTool(openTool), { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => undefined);
      }
      return { session: entry.session, page: entry.page };
    }
    const browser = await this.ensureBrowser();
    const context = await browser.newContext({ viewport: DEFAULT_VIEWPORT });
    const page = await context.newPage();
    const session: BotBrowserSession = {
      botId,
      url: "",
      title: "",
      viewport: DEFAULT_VIEWPORT,
      working: false,
      cursor: null,
      frameVersion: 0,
      watching: 0,
      watchingUntil: 0,
      openTool,
    };
    entry = { context, page, session, frameBuffer: null, captureTimer: null };
    this.sessions.set(botId, entry);
    const target = this.localUrlForTool(openTool);
    session.url = target;
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => undefined);
    await this.refreshMeta(botId);
    return { session, page: entry.page };
  }

  isOpen(botId: string) {
    return this.sessions.has(botId);
  }

  async closeSession(botId: string) {
    const entry = this.sessions.get(botId);
    if (!entry) return;
    if (entry.captureTimer) clearInterval(entry.captureTimer);
    await entry.context.close().catch(() => undefined);
    this.sessions.delete(botId);
  }

  sessionState(botId: string): BotBrowserSession | null {
    return this.sessions.get(botId)?.session ?? null;
  }

  listSessions(): BotBrowserSession[] {
    return [...this.sessions.values()].map((entry) => entry.session);
  }

  private async refreshMeta(botId: string) {
    const entry = this.sessions.get(botId);
    if (!entry) return;
    try {
      const info = await entry.page.evaluate(() => ({ url: window.location.href, title: document.title }));
      entry.session.url = info.url;
      entry.session.title = info.title;
      const size = entry.page.viewportSize();
      if (size) entry.session.viewport = size;
    } catch { /* page navigated away */ }
  }

  setWorking(botId: string, working: boolean) {
    const entry = this.sessions.get(botId);
    if (entry) entry.session.working = working;
  }

  /** The screen inspector polls frames while it is visible; each poll refreshes a short watch window. */
  setWatching(botId: string) {
    const entry = this.sessions.get(botId);
    if (entry) {
      entry.session.watching = 1;
      entry.session.watchingUntil = Date.now() + 3_200;
      this.scheduleCapture(botId);
    }
  }

  /** Capture only while someone watches or the bot is mid-action; ~1 fps while working, ~0.4 fps otherwise. */
  private scheduleCapture(botId: string) {
    const entry = this.sessions.get(botId);
    if (!entry) return;
    const wanted = entry.session.working || entry.session.watchingUntil > Date.now();
    if (!wanted) {
      if (entry.captureTimer) { clearInterval(entry.captureTimer); entry.captureTimer = null; }
      return;
    }
    if (entry.captureTimer) return;
    const interval = entry.session.working ? 900 : 2400;
    entry.captureTimer = setInterval(() => {
      void this.captureFrame(botId);
    }, interval);
    void this.captureFrame(botId);
  }

  private async captureFrame(botId: string) {
    const entry = this.sessions.get(botId);
    if (!entry) return;
    if (!entry.session.working && entry.session.watchingUntil <= Date.now()) {
      entry.session.watching = 0;
      if (entry.captureTimer) { clearInterval(entry.captureTimer); entry.captureTimer = null; }
      return;
    }
    try {
      const buffer = await entry.page.screenshot({ type: "jpeg", quality: 58, scale: "css" });
      entry.frameBuffer = buffer;
      entry.session.frameVersion += 1;
    } catch { /* tab closed mid-capture */ }
  }

  frameFor(botId: string): { buffer: Buffer; version: number } | null {
    const entry = this.sessions.get(botId);
    if (!entry?.frameBuffer) return null;
    return { buffer: entry.frameBuffer, version: entry.session.frameVersion };
  }

  /* ----------------------------------------------------------- agent actions */

  async openTool(botId: string, tool: string) {
    const { page, session } = await this.sessionFor(botId, tool);
    await this.refreshMeta(botId);
    return { url: session.url, tool: session.openTool };
  }

  async navigate(botId: string, url: string) {
    const { page } = await this.sessionFor(botId);
    const target = /^https?:\/\//.test(url) ? url : this.localUrlForTool(url);
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 25_000 });
    await this.refreshMeta(botId);
    const entry = this.sessions.get(botId)!;
    return { url: entry.session.url, title: entry.session.title };
  }

  async back(botId: string) {
    const { page } = await this.sessionFor(botId);
    await page.goBack({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => undefined);
    await this.refreshMeta(botId);
    const entry = this.sessions.get(botId)!;
    return { url: entry.session.url, title: entry.session.title };
  }

  /** Text-only page snapshot: URL, title, headings, interactive elements with roles/names, visible text. */
  async snapshot(botId: string) {
    const { page } = await this.sessionFor(botId);
    await this.refreshMeta(botId);
    const data = await page.evaluate(() => {
      const visible = (element: Element) => {
        const style = window.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };
      const textOf = (element: Element) => (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 140);
      const nameOf = (element: Element) => {
        const labelled = element.getAttribute("aria-label") || element.getAttribute("alt") || element.getAttribute("title") || element.getAttribute("placeholder") || element.getAttribute("data-testid");
        if (labelled) return labelled;
        const inner = textOf(element);
        return inner || `(${element.tagName.toLowerCase()})`;
      };
      const interactive = Array.from(document.querySelectorAll("a, button, input, textarea, select, [role='button'], [role='tab'], [role='menuitem'], [role='link'], [role='textbox'], [role='searchbox'], [role='checkbox'], [role='switch'], [contenteditable='true'], summary"))
        .filter(visible)
        .slice(0, 160);
      const elements = interactive.map((element, index) => ({
        ref: index,
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role") || undefined,
        type: element instanceof HTMLInputElement ? element.type : undefined,
        name: nameOf(element),
        value: element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? String(element.value).slice(0, 80) : undefined,
      }));
      const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4"))
        .filter(visible)
        .slice(0, 40)
        .map((element) => `${element.tagName.toLowerCase()} ${textOf(element)}`);
      const bodyText = (document.body.innerText || "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000);
      return {
        url: window.location.href,
        title: document.title,
        headings,
        elements,
        text: bodyText,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });
    return data;
  }

  /** Resolve an element by its snapshot ref, or by an accessible-name/CSS hint the model supplies. */
  private async resolveElement(page: Page, target: string | number) {
    if (typeof target === "number") {
      const data = await page.evaluate(() => {
        const interactive = Array.from(document.querySelectorAll("a, button, input, textarea, select, [role='button'], [role='tab'], [role='menuitem'], [role='link'], [role='textbox'], [role='searchbox'], [role='checkbox'], [role='switch'], [contenteditable='true'], summary"));
        return interactive.map((element) => {
          const style = window.getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
        });
      });
      const visibleIndexes = data.map((isVisible, index) => (isVisible ? index : -1)).filter((index) => index >= 0);
      const realIndex = visibleIndexes[target];
      if (realIndex == null) throw new Error(`Element ref ${target} no longer exists on this page. Take a fresh snapshot.`);
      return page.locator("a, button, input, textarea, select, [role='button'], [role='tab'], [role='menuitem'], [role='link'], [role='textbox'], [role='searchbox'], [role='checkbox'], [role='switch'], [contenteditable='true'], summary").nth(realIndex);
    }
    const text = String(target);
    if (text.startsWith("[aria-label=") || text.startsWith("text=") || /^[.#][\w-]/.test(text) || text.includes(" >> ")) {
      return page.locator(text);
    }
    const byLabel = page.locator(`[aria-label="${text.replace(/"/g, '\\"')}"]`);
    if (await byLabel.count()) return byLabel.first();
    const byText = page.getByText(text, { exact: true });
    if (await byText.count()) return byText.first();
    return page.getByText(text).first();
  }

  private async recordCursor(botId: string, page: Page, kind: string, x?: number, y?: number) {
    const entry = this.sessions.get(botId);
    if (!entry) return;
    let point = { x: x ?? 0, y: y ?? 0 };
    if (x == null || y == null) {
      try {
        const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
        point = { x: 0, y: 0 };
        void scroll;
      } catch { /* ignore */ }
    }
    const viewport = entry.page.viewportSize() ?? DEFAULT_VIEWPORT;
    entry.session.cursor = { x: point.x, y: point.y, kind, id: Date.now() };
    entry.session.viewport = viewport;
  }

  getCursor(botId: string) {
    return this.sessions.get(botId)?.session.cursor ?? null;
  }

  async click(botId: string, target: string | number) {
    const { page } = await this.sessionFor(botId);
    const element = await this.resolveElement(page, target);
    const box = await element.boundingBox();
    if (!box) throw new Error("The element is not visible, so it cannot be clicked.");
    await this.recordCursor(botId, page, "click", box.x + box.width / 2, box.y + box.height / 2);
    await element.click({ timeout: 12_000 });
    await this.refreshMeta(botId);
    const entry = this.sessions.get(botId)!;
    return { clicked: target, url: entry.session.url };
  }

  async type(botId: string, target: string | number, text: string) {
    const { page } = await this.sessionFor(botId);
    const element = await this.resolveElement(page, target);
    const box = await element.boundingBox().catch(() => null);
    if (box) await this.recordCursor(botId, page, "type", box.x + box.width / 2, box.y + box.height / 2);
    await element.click({ timeout: 12_000 });
    await element.fill(String(text), { timeout: 12_000 });
    await this.refreshMeta(botId);
    return { typed: text.slice(0, 60) };
  }

  async scroll(botId: string, direction: "down" | "up", amount?: number) {
    const { page } = await this.sessionFor(botId);
    const distance = Math.max(120, Math.min(1600, amount || 480));
    await page.mouse.wheel(0, direction === "down" ? distance : -distance);
    await this.refreshMeta(botId);
    const entry = this.sessions.get(botId)!;
    return { scrolled: direction, url: entry.session.url };
  }

  async press(botId: string, key: string) {
    const { page } = await this.sessionFor(botId);
    await page.keyboard.press(key);
    await this.refreshMeta(botId);
    return { pressed: key };
  }
}
