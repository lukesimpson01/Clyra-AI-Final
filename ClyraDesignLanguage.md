# Clyra Design Language

The single visual system behind every Clyra surface. This document is the
source of truth for anyone adding or restyling UI. When in doubt, read the
live chat app — `src/components/chat/ClyraComposerShell.tsx` (composer,
welcome, shell), `src/components/chat/assistant/*` (assistant turns, activity,
sources), and the tokens in `src/index.css`.

---

## 1. The point of the design

Clyra should feel like a carefully engineered premium desktop application —
calm, precise, native — never like a generic AI web app.

The five rules everything else follows:

1. **Text first.** The conversation is a document, not a dashboard. Assistant
   replies are plain typography in a transparent column. Cards exist only
   when they represent a meaningful, self-contained object (a file, a diff,
   a credits notice) — never as decoration around prose.
2. **One identity: Bloub.** Clyra's identity is the Bloub face
   (`src/components/bloub/`). There is no second assistant avatar, no glossy
   logo badge, no star or sparkle anywhere. Assistant messages deliberately
   render no mark at all — the typography is the assistant.
3. **Motion communicates state, nothing more.** Three duration categories
   (below). No shimmer or sweep on ordinary text, no blur-fades on replies,
   no looping decoration beyond tiny breathing dots.
4. **Neutrals do the work; one blue speaks.** Greys, hairlines and spacing
   build hierarchy. The single accent `#1E6FFF` is reserved for the composer
   send, links, focus and the call orb. Amber only warns, red only fails.
5. **Lightweight.** Transforms and opacity only for animation, no filter
   animations, no per-frame JS except the Bloub canvas and voice face.

---

## 2. Design tokens

### 2.1 Colour

| Role | Value | Token |
|---|---|---|
| Chat canvas | `#FAF9F7` | `--chat-bg` |
| Surface / sheet | `#FFFFFF` | `--chat-surface` |
| Surface, muted | `#FCFCFD`, `#F4F4F3` | `--clyra-surface-muted` |
| Ink (primary text) | `#15171C` (chrome) / `#0D0D0D` (reply) | `--chat-ink` |
| Secondary text | `#5F636B` (composer) / `#5D5D5D` (reply) | `--chat-secondary` |
| Muted text | `#8F8F8F` | `--chat-muted` |
| Accent (the only blue) | `#1E6FFF` | `--chat-accent` |
| Hairline | `rgba(0, 0, 0, .07)` | `--clyra-border` |
| Hover tint | `rgba(0, 0, 0, .045–.06)` | `--clyra-hover` |
| Success / warning / danger | `#1A8A4A` / `#B87918` / `#C0392B` | `--clyra-success/warning/danger` |

Light surfaces stay light; a dark surface appears in exactly one place — the
computer-use "your turn" bar — and it is flat `#15171C`, not a gradient.

### 2.2 Typography

One family everywhere: the system stack.

```css
font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
/* code, numbers-in-context, file paths */
font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
```

Scale (the chat, as shipped):

| Use | Size / weight / leading |
|---|---|
| Welcome heading | 38px / 600 / 1.08, tracking −0.034em |
| Reply prose | 15.5px / 400 / 1.68, tracking −0.006em |
| User bubble | 16px / 400 / 1.6, tracking −0.01em |
| Status / activity rows | 12.5px / 400 / 20px |
| Captions, metadata | 11–12px, tabular-nums for numbers |

Rules: numbers always `font-variant-numeric: tabular-nums`. Section labels
may use 10.5–11px uppercase with `letter-spacing: .06em` — that is the only
place uppercase tracking is allowed.

### 2.3 Spacing and radius

Spacing comes from a 4px grid — `6 / 8 / 10 / 12 / 16 / 20 / 24 / 28 / 32`.
Conversation turns are separated by 24–28px; inside an assistant turn
everything sits on a 12px rhythm.

| Element | Radius |
|---|---|
| Composer bar | 32px (28px when expanded) |
| User bubble | 18px |
| Meaningful cards (credits, diffs) | 16px |
| Small controls, chips | 8–12px |
| Status/tool rows, hover targets | 8px (transparent background) |

### 2.4 Shadows

Shadows are rare and quiet. The composer is the one floating object and owns
the only layered shadow in the app:

```css
box-shadow:
  0 1px 1px rgba(16,18,24,0.03),
  0 8px 20px -8px rgba(16,18,24,0.10),
  0 30px 60px -28px rgba(16,18,24,0.20),
  inset 0 0 0 1px rgba(16,18,24,0.055);   /* the hairline ring */
```

Everything else uses at most `0 1px 2px rgba(15,23,42,.04)` plus a hairline
border — or nothing. No colored shadows, no glow.

### 2.5 Motion — the three categories

```css
:root {
  --clyra-motion-micro:      150ms;  /* 120–180: hovers, icon fades, dots, presses  */
  --clyra-motion-component:  200ms;  /* 180–240: rows, status lines, blocks, replies */
  --clyra-motion-workspace:  320ms;  /* 250–350: panels, composer morph, page changes */
  --clyra-ease-out:   cubic-bezier(.22, 1, .36, 1);
  --clyra-ease-standard: cubic-bezier(.4, 0, .2, 1);
}
```

One ease-out for almost everything; the standard curve only for
in-place colour/shape changes.

**Hard rules**

- Ordinary text never shimmers, sweeps or gradients. A label whose work is
  *running* may breathe once, slowly:

  ```css
  animation: clyra-breathe 2.4s ease-in-out infinite;
  @keyframes clyra-breathe { 0%,100% { opacity:.55 } 50% { opacity:1 } }
  ```

- Replies and blocks enter by fading up 4–6px in 180–240ms — **no blur**.
- No entrance may exceed 240ms for component-level things and 350ms for
  workspace things. Staggered group reveals cap at ~30ms per item.
- Buttons never translate on click beyond a `scale(.97)` press; nothing
  bounces, overshoots or springs (the single exception is the voice orb's
  shared-element flight).
- `prefers-reduced-motion: reduce` must collapse every animation to `none`
  (or 1ms) — every new surface ships with the media query.

---

## 3. Layout

### 3.1 The conversation

- Content column: `max-width: 768px`, centred, `padding-inline: 24px`
  (16px under 700px), vertical padding `24px 32px`.
- Assistant column inside it: `max-width: 720px`, transparent background,
  `gap: 12px` between status → answer → sources → actions.
- Turns separated by `24–28px`. User right-aligned, assistant left-aligned.
  Nothing is wrapped in a card; the white stage is the container.
- A reopened conversation never replays entrances — animations are reserved
  for content that arrives while the view is open.

### 3.2 User messages

One quiet bubble. Neutral fill, no border, no shadow, consistent geometry:

```css
.clyra-chat-user-bubble {
  max-width: min(72%, 560px);
  padding: 11px 16px;
  border-radius: 18px;
  background: rgba(16, 18, 24, 0.055);
  border: none;
  box-shadow: none;
  color: #15171C;
  font-size: 16px; line-height: 1.6; letter-spacing: -0.01em;
}
```

Fresh turns rise 10px over 220ms (`--clyra-ease-out`), origin bottom-right.
No word-by-word reveals, no gradient text, no spring overshoot.

### 3.3 Assistant messages

The assistant is text. There is:

- **no avatar**, no `.clyra-assistant-mark`-style glossy badge (that CSS was
  removed — a conic blue/green gradient disc competing with Bloub),
- no container — `background: transparent`,
- one status line above the reply while it works, which settles into
  "Thought 4s" and never keeps animating after the fact.

The reply itself: `font-size 15.5px; line-height 1.68`, enters once
(opacity + 6px rise, 240ms) only when it arrived live.

### 3.4 The welcome page

- Centred column, heading 38px, one 14.5px subtitle line
  (`max-width 420px`, `#63676F`).
- Time-aware greeting + a short, *true* briefing line from the same snapshot
  the voice call uses — when Google is disconnected the line simply falls
  back to the neutral invitation and never invents facts.
- Quick-start pills are transparent text chips with hover tints; the
  composer bar docks beneath, `min(640px, 100%)`, radius 32.

---

## 4. Components

### 4.1 The composer

The most engineered object in the app. One white surface, hairline inset
ring, 4-layer soft shadow (above). Key behaviours:

- **Focus**: the inset ring darkens `rgba(16,18,24,.055) → .07`; there is
  **no blue ring, no glow** on any text field anywhere in Clyra.
- **Hover**: controls tint `rgba(16,18,24,.05) → .09` over 150ms.
- **Controls**: 34px round icon buttons, lucide glyphs at 1.7 stroke,
  `#5C6069`, aligned attachment/voice/send on one baseline.
- **Send**: `#1E6FFF` circle when ready, quiet `#EDEEF1` when empty; morphs
  to a dark stop square while the reply streams — the same slot, never two
  buttons.
- **Expansion** (Manage/Settings): the bar grows height+width on one
  320–340ms workspace transition, faces cross-fade (opacity 260ms, transform
  340ms `SHELL_EASE`), the docked sidebar slides 240ms. One choreography,
  one object — nothing moves twice.
- **Keyboard**: Enter sends, Shift+Enter breaks, Esc closes any open sheet
  (unless a menu/field inside handled it), `/` opens the source palette.

### 4.2 Thinking / status line

```
[16px icon or breathing orb]  Label (12.5px, #737373)  ···   [favicons]
```

- The label is **static text**. Liveness comes from the three 4.5px
  breathing dots (1.25s stagger 125/250ms) or the 8px graphite orb.
- Label changes cross-fade in 200ms / out 120ms; the row never moves.
- Running *activity rows* (e.g. "Searching the web") may breathe (opacity
  .55→1, 2.4s) — never a gradient sweep.

### 4.3 Tool-call rows

One row per real action, 29px min-height, transparent, 12.5px:

```
[icon 17px, 1.65 stroke]  Verb  file · +a −d        [counts]
```

- Enter: 200ms fade-up. Groups reveal with ≤30ms stagger per item, total
  capped ~600ms.
- Running → the row label breathes. Completed → quiet grey with counts.
  Failed → `#B3382F` label. Detail (diff/terminal/output) expands on a
  200ms height fold behind a hairline indent — collapsed by default.
- Raw JSON arguments and internal function names never appear; every row
  carries a human verb ("Reading `file.ts`", "Searching for …").
- In Vibe Coder the same grammar applies: 24px rows, phase-grouped, the
  run header's progress line is a **static grey hairline**
  (`rgba(0,0,0,.09)`, 1px, max-width 168px) with the elapsed time sitting
  right beside the label in tabular figures — no blue sweep.

### 4.4 Web sources

Small circular favicons (21px) glide in beside the status line — 220ms,
45ms stagger — and the finished answer closes with a quiet
"Sources · 5 ›" pill that expands the same icons into named chips.

### 4.5 Usage tracker (Settings)

Typography-led, not a dashboard, and compact enough that the settings sheet
barely scrolls: one hero surface (period cost at 27px with today/7d/all-time
beside it, plan-allowance tracks beneath a hairline), a 56px daily bar chart
whose hover raises a floating tooltip with that day's cost, tokens and
requests, an "all apps" two-column spec sheet (every app, rolled up — model
names are never shown), four recent events, and a one-line methodology
footnote with the destructive Clear action. Everything is blue-and-grey:
estimates and quota warnings use the same `#1E6FFF` accent, red appears only
for an exceeded allowance and Clear. Numbers are tabular; sections reveal in
a 200ms stagger; bars and fills move on the shared ease-out.

### 4.6 Credits notice

A meaningful card, therefore allowed one: `#FCFCFD` surface, hairline,
radius 16, flat neutral shadow, accent icon at `#1E6FFF`, primary action a
quiet ink button. It appears in chat, Vibe and voice (voice surface keeps
the same anatomy on the dark stage).

---

## 5. Identity: Bloub

- Bloub (`src/components/bloub/`) is **the** Clyra identity — home screen,
  boot, and the voice call face all use it. The canvas engine draws a soft
  blob with living eyes, per-state moods and a restrained palette
  (default blue `#3B82F6`, or theme colours — ocean, sunset, forest, mono,
  noir).
- Assistant messages in chat use no avatar by design: one identity, no
  competing marks. Never add a second AI symbol (no orb logos, no gradient
  discs, no robots).

## 6. Iconography

- Lucide everywhere, `stroke-width 1.65–1.75` (2.4 only for tiny 10px
  glyphs), size 16–18px in rows, 20px in cards.
- Icons sit on **transparent backgrounds** — there are no filled rounded
  squares behind icons, no gradients, no double-strokes.
- Colour: `#5C6069`–`#6C6C6C` neutral; `#1E6FFF` only when the icon *is* the
  accent (send); red/green only for add/remove line counts.

## 7. Anti-patterns (what "AI slop" means here)

| Never | Instead |
|---|---|
| Gradient text, shimmer sweeps on labels, word-by-word blur reveals | Static text; 150–240ms fade-up; a breathing dot |
| Blur/scale spring on every reply | One 240ms rise, once, on live replies only |
| Blue focus glow on text fields | Inset ring darkening a hairline |
| Stars, sparkles, ✨, emoji as UI | Lucide line icons |
| Filled icon squares, glassmorphism, purple accents | Transparent icons, flat neutrals, `#1E6FFF` |
| Cards around prose | A transparent column; cards only for real objects |
| Thick borders (`2px`), heavy shadows, giant radii (24px+ on small controls) | 1px hairlines, quiet shadows, 8–18px |
| Repeating entrance animations on reopened views | Animations gated to live arrivals |
| A different ease/duration per component | `--clyra-motion-*` + `--clyra-ease-out` |

## 8. Copy

Clyra writes like a person, not a robot: sentence case, no "As an AI
language model", no emoji, no exclamation marks in system text. Status lines
are verbs in the present continuous ("Searching the web", "Reading a file")
and settle into past tense ("Thought 4s", "Read 3 files"). Empty states say
what to do next; errors say what happened and what to do — honestly.

---

## 9. Reference implementation snippets

```css
/* status line */
.clyra-ai-status__line {
  display: flex; align-items: center; gap: 10px; min-height: 28px;
  animation: clyra-act-fade 200ms ease both;
}
.clyra-ai-status__dots i {
  width: 4.5px; height: 4.5px; border-radius: 50%; background: #656565;
  animation: clyra-act-dots 1460ms cubic-bezier(.45,.12,.23,1) infinite;
}

/* activity row */
.clyra-ai-row {
  display: flex; align-items: center; gap: 10px; min-height: 29px;
  font: 400 12.5px/20px var(--chat-font); color: #737373;
  animation: clyra-act-enter 200ms var(--act-ease) both;
}

/* composer ring (focus) */
.clyra-composer-shell__bar { border-radius: 32px; background: #fff; }
/* focus-within: inset ring rgba(16,18,24,.055) → rgba(16,18,24,.07) */
```

```tsx
// assistant reply — enters once, only when it arrived live
<motion.article
  initial={enterOnMount && !reduced ? { opacity: 0, y: 6 } : false}
  animate={{ opacity: 1, y: 0 }}
  transition={{ duration: reduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1], delay: reduced ? 0 : delay }}
/>
```

```tsx
// running label — breathes, never shimmers
<span className="clyra-ai-shimmer">{label}</span>
/* .clyra-ai-shimmer { animation: clyra-breathe 2.4s ease-in-out infinite; } */
```

## 10. Where each rule lives

| Concern | File |
|---|---|
| Motion tokens, chat tokens, bubbles, marks | `src/index.css` |
| Assistant turns, status, rows, sources, credits | `src/components/chat/assistant/*.css`, `motion.ts` |
| Composer, welcome, shell choreography | `src/components/chat/ClyraComposerShell.tsx` |
| Vibe Coder workspace, tool rows, run header | `src/components/clyra-code/harness.css` |
| Voice call stage, listening bars, orb | `src/index.css` (voice sections), `src/components/voice/` |
| Usage tracker | `src/components/settings/usage.css` |
| Bloub | `src/components/bloub/` |
| Computer-use dock | `electron/computer-bar.html` |
