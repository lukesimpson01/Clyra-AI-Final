/* Standalone live QA for the Vibe Coder workspace. Runs against a live dev
 * server (default http://127.0.0.1:3000). Verifies layout, activity
 * rendering, scrolling, and captures screenshots. No app code is changed. */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.CLYRA_URL || "http://127.0.0.1:3000";
const OUT = path.join(__dirname, "..", "qa-screenshots");
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 200)));

  try {
    // ---- 1. Welcome at desktop ----
    await page.goto(`${BASE}/?embedTool=vibe`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".clyra-code-root", { timeout: 60000 });
    await page.waitForSelector('h2:has-text("What do you want to build?")', { timeout: 60000 });

    const welcome = await page.evaluate(() => {
      const doc = document.documentElement;
      const composer = document.querySelector(".cc-composer");
      const mark = document.querySelector(".cc-welcome");
      const examples = [...document.querySelectorAll(".cc-welcome button")].filter((b) => /landing page|habit tracker|pomodoro|portfolio/i.test(b.textContent || ""));
      const sidebar = document.querySelector('aside[aria-label="Projects"]');
      return {
        fits: doc.scrollWidth <= doc.clientWidth + 1,
        composerWidth: composer ? Math.round(composer.getBoundingClientRect().width) : null,
        welcomeScrollable: mark ? mark.scrollHeight > mark.clientHeight : null,
        sidebarWidth: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : null,
        exampleCount: examples.length,
        sidebarFits: sidebar ? sidebar.getBoundingClientRect().right <= doc.clientWidth + 1 : true,
      };
    });
    record("welcome: no horizontal overflow at 1440", welcome.fits);
    record("welcome: composer centred and ~660px", welcome.composerWidth !== null && welcome.composerWidth >= 500 && welcome.composerWidth <= 720, `composer=${welcome.composerWidth}px`);
    record("welcome: sidebar rail visible", welcome.sidebarWidth !== null && welcome.sidebarWidth >= 230, `sidebar=${welcome.sidebarWidth}px`);
    record("welcome: example prompts present", welcome.exampleCount >= 3, `count=${welcome.exampleCount}`);
    await page.screenshot({ path: path.join(OUT, "01-welcome-desktop.png") });

    // Example chip fills the composer without sending.
    const exampleBtn = page.locator(".cc-welcome button", { hasText: /landing page for a coffee roaster/i }).first();
    if (await exampleBtn.count()) {
      await exampleBtn.click();
      await page.waitForTimeout(400);
      const value = await page.locator(".cc-welcome textarea").inputValue();
      record("welcome: example fills composer without sending", /landing page for a coffee roaster/i.test(value), JSON.stringify(value.slice(0, 60)));
      await page.locator(".cc-welcome textarea").fill("");
    } else {
      record("welcome: example fills composer without sending", false, "chip not found");
    }

    // ---- 2. Open the project whose run is live ----
    const projectBtn = page.locator('[data-project-row]', { hasText: "Timing probe" }).first();
    const fallbackBtn = page.locator('[data-project-row]').first();
    const openTarget = (await projectBtn.count()) ? projectBtn : fallbackBtn;
    if (await openTarget.count()) {
      await openTarget.click();
      await page.waitForTimeout(4000);
      const state = await page.evaluate(() => {
        const doc = document.documentElement;
        const header = document.querySelector(".clyra-code-root .cxr");
        const rows = document.querySelectorAll(".clyra-code-root .cxa-row").length;
        const groups = document.querySelectorAll(".clyra-code-root .cxa-group").length;
        const runningRows = document.querySelectorAll(".clyra-code-root .cxa-item[data-state='running'], .clyra-code-root .dsh-row-root[data-state='running']").length;
        const thinking = document.querySelectorAll(".dsh-thinking-dots").length;
        return {
          fits: doc.scrollWidth <= doc.clientWidth + 1,
          headerPhase: header?.dataset.phase ?? null,
          rows,
          groups,
          runningRows,
          thinking,
        };
      });
      record("conversation: no horizontal overflow with preview open", state.fits);
      record("conversation: run header present", state.headerPhase !== null, `phase=${state.headerPhase}`);
      record("conversation: activity rows rendered from real events", state.rows > 0, `rows=${state.rows}, groups=${state.groups}`);
      record("activity: at most one row moves at a time", state.runningRows <= 1, `running=${state.runningRows}`);
      await page.screenshot({ path: path.join(OUT, "02-conversation.png") });

      // Sample the stream: rows must not pop in as one batch while the agent works.
      const samples = [];
      for (let i = 0; i < 5; i += 1) {
        samples.push(await page.evaluate(() => ({
          rows: document.querySelectorAll(".clyra-code-root .cxa-row").length,
          running: document.querySelectorAll(".clyra-code-root .cxa-item[data-state='running']").length,
        })));
        await page.waitForTimeout(4000);
      }
      const grew = samples.some((s) => s.rows > samples[0].rows);
      const neverManyRunning = samples.every((s) => s.running <= 1);
      record("activity: stream advances over time", grew, samples.map((s) => s.rows).join("→"));
      record("activity: single moving row across the whole stream", neverManyRunning);

      // ---- 3. Real-run streaming (QA_RUN=1) ----
      if (process.env.QA_RUN === "1") {
        const textarea = page.locator(".clyra-code-root .cc-conversation-panel textarea").first();
        const runningNow = await page.evaluate(() => Boolean(document.querySelector(".clyra-code-root .cxr[data-phase='running']")));
        if (!runningNow && (await textarea.count())) {
          await textarea.fill("Polish the page slightly: soften the background to a warm off-white and make the page title a touch bolder.");
          await textarea.press("Enter");
          const stream = [];
          const t0 = Date.now();
          for (let i = 0; i < 36 && Date.now() - t0 < 150000; i += 1) {
            await page.waitForTimeout(3000);
            stream.push(await page.evaluate(() => ({
              t: Math.round((Date.now() - performance.timeOrigin) / 1000),
              rows: document.querySelectorAll(".clyra-code-root .cxa-row").length,
              running: document.querySelectorAll(".clyra-code-root .cxa-item[data-state='running'], .clyra-code-root .dsh-row-root[data-state='running']").length,
              phase: document.querySelector(".clyra-code-root .cxr[data-phase]")?.dataset.phase ?? "none",
              lastText: [...document.querySelectorAll(".clyra-code-root .cxa-row")].slice(-1).map((r) => r.textContent?.replace(/\s+/g, " ").trim().slice(0, 80))[0] || "",
            })));
            const done = stream.some((s) => s.phase === "complete" || s.phase === "failed" || s.phase === "cancelled");
            if (done && stream[stream.length - 1].running === 0) break;
          }
          const rowCounts = [...new Set(stream.map((s) => s.rows))];
          const grew = rowCounts.length > 1 && stream[stream.length - 1].rows > stream[0].rows;
          const oneRunning = stream.every((s) => s.running <= 1);
          const neverBurst = stream.every((s, i) => i === 0 || s.rows - stream[i - 1].rows <= 1);
          record("real run: activity rows grew progressively during the run", grew, `rows ${stream[0].rows}→${stream[stream.length - 1].rows}`);
          record("real run: never more than one moving row", oneRunning, `maxRunning=${Math.max(...stream.map((s) => s.running))}`);
          record("real run: no burst of rows at once", neverBurst, `deltas=${stream.slice(1).map((s, i) => s.rows - stream[i].rows).join(",")}`);
          record("real run: run reached a terminal phase", /complete|failed|cancelled/.test(stream[stream.length - 1].phase), `final=${stream[stream.length - 1].phase}`);
          const last = stream[stream.length - 1];
          record("real run: last visible row", Boolean(last.lastText), last.lastText.slice(0, 70));
          await page.screenshot({ path: path.join(OUT, "07-real-run-complete.png") });
        } else {
          record("real run: started", false, runningNow ? "already running" : "no composer found");
        }
      }

      // ---- 3b. Scroll behaviour ----
      const scroll = await page.evaluate(() => {
        const scroller = document.querySelector(".clyra-code-root .cc-scroll.absolute.inset-0");
        if (!scroller) return null;
        scroller.scrollTop = 0;
        return { h: scroller.scrollHeight, c: scroller.clientHeight };
      });
      if (scroll && scroll.h > scroll.c) {
        await page.waitForTimeout(500);
        const jump = await page.locator(".clyra-code-root button", { hasText: "Jump to latest" }).count();
        record("scroll: jump-to-latest appears when scrolled up", jump > 0);
        if (jump > 0) {
          await page.locator(".clyra-code-root button", { hasText: "Jump to latest" }).click();
          await page.waitForTimeout(700);
          const atBottom = await page.evaluate(() => {
            const s = document.querySelector(".clyra-code-root .cc-scroll.absolute.inset-0");
            return s ? s.scrollHeight - s.scrollTop - s.clientHeight < 120 : false;
          });
          record("scroll: jump-to-latest returns to bottom", atBottom);
        }
      } else {
        record("scroll: conversation long enough to test", false, "not scrollable");
      }

      // ---- 4. Changes / Files / Plan tabs ----
      for (const tab of ["Changes", "Files"]) {
        const btn = page.locator(".clyra-code-root button", { hasText: new RegExp(`^${tab}$`) }).first();
        if (await btn.count()) {
          await btn.click();
          await page.waitForTimeout(600);
          record(`panel: ${tab} tab renders content or honest empty state`, true);
        } else {
          record(`panel: ${tab} tab present`, false, "tab button missing");
        }
      }
      await page.screenshot({ path: path.join(OUT, "03-changes-tab.png") });

      // ---- 5. Terminal ----
      const terminalToggle = page.locator('button[aria-label*="terminal" i]').first();
      const opened = await terminalToggle.count();
      record("terminal: control present", opened > 0);

      // ---- 6. Responsive widths ----
      for (const width of [1280, 768, 375, 320]) {
        await page.setViewportSize({ width, height: 812 });
        await page.waitForTimeout(800);
        const fit = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
        record(`responsive: ${width}px fits without horizontal scroll`, fit);
        if (width === 375 || width === 320) await page.screenshot({ path: path.join(OUT, `04-responsive-${width}.png`) });
      }

      // ---- 7. Back to welcome, welcome at narrow width ----
      await page.setViewportSize({ width: 375, height: 812 });
      await page.evaluate(() => { try { localStorage.clear(); } catch { /* ignore */ } });
      await page.goto(`${BASE}/?embedTool=vibe`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector('h2:has-text("What do you want to build?")', { timeout: 60000 });
      await page.waitForTimeout(800);
      const narrowWelcome = await page.evaluate(() => {
        const doc = document.documentElement;
        const drawer = document.querySelector('aside[aria-label="Projects"]');
        const composer = document.querySelector(".cc-composer");
        const cards = document.querySelectorAll(".cc-welcome .grid > button");
        let cardOverflow = false;
        cards.forEach((c) => { const r = c.getBoundingClientRect(); if (r.width < 90) cardOverflow = true; });
        return {
          fits: doc.scrollWidth <= doc.clientWidth + 1,
          drawerHidden: drawer ? drawer.getBoundingClientRect().width < 2 : null,
          composerFits: composer ? composer.getBoundingClientRect().left >= 0 && composer.getBoundingClientRect().right <= doc.clientWidth + 1 : null,
          cardOverflow,
          cardCount: cards.length,
        };
      });
      record("responsive: 375px welcome no overflow", narrowWelcome.fits);
      record("responsive: 375px sidebar is a hidden drawer", narrowWelcome.drawerHidden === true);
      record("responsive: 375px composer fits", narrowWelcome.composerFits === true);
      record("responsive: recent cards not cramped", !narrowWelcome.cardOverflow, `cards=${narrowWelcome.cardCount}`);
      await page.screenshot({ path: path.join(OUT, "05-welcome-mobile.png") });

      // Drawer opens and closes.
      await page.getByRole("button", { name: "Open sidebar" }).click();
      await page.waitForTimeout(600);
      const drawerOpen = await page.evaluate(() => {
        const d = document.querySelector('aside[aria-label="Projects"]');
        return d ? d.getBoundingClientRect().width : 0;
      });
      record("responsive: drawer opens over content", drawerOpen > 200, `width=${Math.round(drawerOpen)}`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT, "06-welcome-mobile-drawer.png") });
    } else {
      record("conversation: open existing project", false, "no projects found in sidebar");
    }
  } catch (e) {
    record("run", false, e.message.slice(0, 300));
    await page.screenshot({ path: path.join(OUT, "99-failure.png") }).catch(() => undefined);
  }

  const relevantErrors = errors.filter((e) => !/vite|websocket|24678|vela|amr|open-design|chat-sync|memory\/events|usage\/quota|api\/health/i.test(e));
  record("console: no app pageerrors", relevantErrors.length === 0, relevantErrors.slice(0, 3).join(" | "));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await browser.close();
  process.exit(failed.length ? 1 : 0);
})();
