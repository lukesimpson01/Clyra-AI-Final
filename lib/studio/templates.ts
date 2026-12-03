/**
 * Clyra Studio — curated template library.
 *
 * Every template is a real, editable OpenPencil document built with the
 * pinned engine's schema (frames, text, rectangles, gradients) — never a
 * screenshot. The daemon renders authentic PNG thumbnails from these
 * documents via its export route.
 */

import { blankDocument, resetNodeCounter, type PenDocument, type PenFrameNode, type PenNode, type PenRectNode, type PenTextNode } from "./pen-format";

let counter = 0;
function nid(): string {
  counter += 1;
  return `t${counter}`;
}

function frame(id: string, name: string, width: number, height: number, children: PenNode[], extra: Partial<PenFrameNode> = {}): PenFrameNode {
  return {
    type: "frame",
    id,
    name,
    x: 0,
    y: 0,
    width,
    height,
    fill: [{ type: "solid", color: "#FFFFFF" }],
    // The engine paints the first child on top, so reverse the authored
    // (first-on-bottom) stacking order at build time.
    children: children.slice().reverse(),
    ...extra,
  };
}

function text(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  content: string,
  opts: {
    size?: number;
    weight?: number;
    family?: string;
    color?: string;
    align?: "left" | "center" | "right";
    alignV?: "top" | "middle" | "bottom";
    spacing?: number;
    lineHeight?: number;
    rotation?: number;
  } = {},
): PenTextNode {
  return {
    type: "text",
    id,
    x,
    y,
    width,
    height,
    content,
    fontFamily: opts.family ?? "Inter",
    fontSize: opts.size ?? 32,
    fontWeight: opts.weight ?? 400,
    letterSpacing: opts.spacing,
    lineHeight: opts.lineHeight ?? 1.25,
    textAlign: opts.align ?? "left",
    textAlignVertical: opts.alignV ?? "top",
    rotation: opts.rotation,
    fill: [{ type: "solid", color: opts.color ?? "#1C1C1E" }],
  };
}

function rect(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
  extra: Partial<PenRectNode> = {},
): PenRectNode {
  return { type: "rectangle", id, x, y, width, height, fill: [{ type: "solid", color }], ...extra };
}

function line(id: string, x: number, y: number, width: number, color: string): PenRectNode {
  return rect(id, x, y, width, 1, color);
}

function singlePage(width: number, height: number, name: string, nodes: PenNode[]): PenDocument {
  counter = 0;
  const doc = blankDocument(width, height, name);
  const root = doc.children[0] as PenFrameNode;
  // The root artboard keeps its unique n-prefixed id from blankDocument;
  // child ids (t-prefixed) can never collide with it.
  root.name = name;
  // The engine paints the first child on top — reverse the authored order.
  root.children = nodes.slice().reverse();
  return doc;
}

/* ------------------------------------------------------------------ */
/* 1. Modern technology advertisement — square social post             */
/* ------------------------------------------------------------------ */
export function techAdvertisement(): PenDocument {
  return singlePage(1080, 1080, "Launch", [
    rect(nid(), 0, 0, 1080, 1080, "#FFFFFF"),
    rect(nid(), 72, 72, 936, 936, "#F4F6FA"),
    rect(nid(), 72, 72, 936, 8, "#1E6FFF"),
    text(nid(), 148, 176, 560, 40, "CLYRA — PRODUCT LAUNCH", { size: 22, weight: 600, color: "#1E6FFF", spacing: 2.4 }),
    text(nid(), 148, 252, 700, 180, "Meet the future\nof your workflow.", { size: 88, weight: 650, lineHeight: 1.06 }),
    text(nid(), 148, 472, 620, 96, "The new Clyra platform brings AI reasoning, documents and creative tools into one calm workspace.", { size: 30, weight: 400, color: "#5F636B", lineHeight: 1.5 }),
    rect(nid(), 148, 640, 264, 76, "#1C1C1E"),
    text(nid(), 148, 664, 264, 28, "Request access", { size: 24, weight: 600, color: "#FFFFFF", align: "center", alignV: "middle" }),
    rect(nid(), 452, 640, 76, 76, "#FFFFFF"),
    rect(nid(), 474, 662, 32, 32, "#1C1C1E", { cornerRadius: 16 }),
    rect(nid(), 468, 675, 44, 6, "#FFFFFF"),
    rect(nid(), 468, 687, 30, 6, "#FFFFFF"),
    rect(nid(), 640, 148, 292, 292, "#E8EDF7"),
    rect(nid(), 660, 168, 252, 252, "#1E6FFF", { cornerRadius: 126 }),
    rect(nid(), 700, 208, 172, 172, "#FFFFFF", { cornerRadius: 86 }),
    text(nid(), 700, 278, 172, 32, "C", { size: 64, weight: 700, color: "#1E6FFF", align: "center", alignV: "middle" }),
    text(nid(), 640, 476, 292, 30, "One workspace. Everything else.", { size: 20, weight: 500, color: "#3C4043", align: "center" }),
    line(nid(), 640, 540, 292, "#DDE2EA"),
    text(nid(), 640, 556, 292, 26, "Available on Mac, Windows and Web", { size: 18, weight: 400, color: "#80868B", align: "center" }),
    rect(nid(), 72, 928, 936, 80, "#0F1220"),
    text(nid(), 148, 952, 400, 32, "clyra.ai", { size: 22, weight: 600, color: "#FFFFFF" }),
    text(nid(), 684, 952, 248, 32, "Coming this spring", { size: 18, weight: 500, color: "#9AA3B2", align: "right" }),
  ]);
}

/* ------------------------------------------------------------------ */
/* 2. Premium Instagram carousel — 3 slides                            */
/* ------------------------------------------------------------------ */
export function instagramCarousel(): PenDocument {
  counter = 0;
  const doc = blankDocument(1080, 1350, "Aura");
  const page1: PenNode[] = [
    rect(nid(), 0, 0, 1080, 1350, "#101216"),
    rect(nid(), 96, 96, 888, 1158, "#171A21"),
    text(nid(), 160, 200, 760, 44, "01 / 03", { size: 24, weight: 600, color: "#7C8A9D", spacing: 2 }),
    text(nid(), 160, 320, 760, 300, "Three ideas that\ndefine modern AI.", { size: 108, weight: 650, color: "#FFFFFF", lineHeight: 1.08 }),
    line(nid(), 160, 720, 760, "#2A2F3A"),
    text(nid(), 160, 768, 760, 140, "A short, visual series about the ideas behind the products we use every day.", { size: 36, weight: 400, color: "#A6AFBD", lineHeight: 1.55 }),
    rect(nid(), 160, 1030, 10, 10, "#1E6FFF"),
    text(nid(), 196, 1018, 700, 34, "Swipe →", { size: 26, weight: 600, color: "#E4E9F0" }),
  ];
  const page2: PenNode[] = [
    rect(nid(), 0, 0, 1080, 1350, "#F4F6FA"),
    text(nid(), 160, 180, 760, 40, "02 / 03", { size: 24, weight: 600, color: "#1E6FFF", spacing: 2 }),
    text(nid(), 160, 300, 760, 150, "Idea one: context.", { size: 92, weight: 650, color: "#101216", lineHeight: 1.1 }),
    text(nid(), 160, 520, 760, 190, "Great answers are not about longer prompts. They are about the model knowing what you are working on — the files, the conversation, the goal.", { size: 38, weight: 400, color: "#5F636B", lineHeight: 1.5 }),
    rect(nid(), 160, 790, 760, 340, "#FFFFFF"),
    rect(nid(), 160, 790, 8, 340, "#1E6FFF"),
    text(nid(), 220, 850, 640, 90, "“The right context turns a good answer into an obvious one.”", { size: 40, weight: 500, color: "#20232A", lineHeight: 1.4 }),
    text(nid(), 220, 1010, 640, 30, "— Clyra design notes", { size: 22, weight: 500, color: "#8A9099" }),
  ];
  const page3: PenNode[] = [
    rect(nid(), 0, 0, 1080, 1350, "#1E6FFF"),
    text(nid(), 160, 220, 760, 40, "03 / 03", { size: 24, weight: 600, color: "#BFD4FF", spacing: 2 }),
    text(nid(), 160, 380, 760, 220, "Where ideas\nbecome work.", { size: 108, weight: 650, color: "#FFFFFF", lineHeight: 1.08 }),
    text(nid(), 160, 690, 640, 150, "Clyra Studio turns a sentence into a designed document you can edit, refine and export.", { size: 38, weight: 400, color: "#DCE7FB", lineHeight: 1.5 }),
    rect(nid(), 160, 950, 300, 84, "#FFFFFF"),
    text(nid(), 160, 976, 300, 32, "Try Clyra Studio", { size: 26, weight: 650, color: "#1E6FFF", align: "center", alignV: "middle" }),
  ];
  doc.children = [];
  doc.pages = [
    { id: "page-1", name: "Slide 1", children: [frame(nid(), "Slide 1", 1080, 1350, page1)] },
    { id: "page-2", name: "Slide 2", children: [frame(nid(), "Slide 2", 1080, 1350, page2)] },
    { id: "page-3", name: "Slide 3", children: [frame(nid(), "Slide 3", 1080, 1350, page3)] },
  ];
  return doc;
}

/* ------------------------------------------------------------------ */
/* 3. YouTube thumbnail                                                */
/* ------------------------------------------------------------------ */
export function youtubeThumbnail(): PenDocument {
  return singlePage(1280, 720, "Thumbnail", [
    rect(nid(), 0, 0, 1280, 720, "#0E1116"),
    rect(nid(), 0, 0, 1280, 8, "#1E6FFF"),
    text(nid(), 84, 96, 760, 210, "I BUILT AN AI\nWORKSPACE", { size: 116, weight: 800, color: "#FFFFFF", lineHeight: 1.02 }),
    text(nid(), 84, 330, 760, 40, "in one weekend", { size: 52, weight: 650, color: "#1E6FFF" }),
    rect(nid(), 84, 420, 240, 66, "#1E6FFF", { cornerRadius: 8 }),
    text(nid(), 84, 440, 240, 26, "WATCH NOW", { size: 24, weight: 700, color: "#FFFFFF", align: "center", alignV: "middle", spacing: 1.5 }),
    rect(nid(), 900, 60, 320, 600, "#1B1F27"),
    rect(nid(), 930, 90, 260, 470, "#2A3040", { cornerRadius: 12 }),
    rect(nid(), 960, 130, 200, 14, "#3A4156"),
    rect(nid(), 960, 160, 140, 14, "#3A4156"),
    rect(nid(), 960, 200, 200, 100, "#1E6FFF", { cornerRadius: 8 }),
    rect(nid(), 960, 330, 200, 12, "#3A4156"),
    rect(nid(), 960, 356, 170, 12, "#3A4156"),
    text(nid(), 930, 470, 260, 30, "clyra.ai/studio", { size: 22, weight: 600, color: "#8A94A8", align: "center" }),
  ]);
}

/* ------------------------------------------------------------------ */
/* 4. Startup pitch deck — 5 slides                                    */
/* ------------------------------------------------------------------ */
export function pitchDeck(): PenDocument {
  counter = 0;
  const doc = blankDocument(1920, 1080, "Pitch");
  const accent = "#1E6FFF";
  const ink = "#12141A";
  const muted = "#5F636B";
  const slide = (name: string, nodes: PenNode[]) => frame(nid(), name, 1920, 1080, [
    rect(nid(), 0, 0, 1920, 1080, "#FFFFFF"),
    ...nodes,
  ]);
  const slides = [
    slide("Title", [
      text(nid(), 160, 130, 1600, 40, "CLYRA / SERIES A", { size: 26, weight: 600, color: accent, spacing: 3 }),
      text(nid(), 160, 340, 1500, 220, "The workspace that\nreasons with you.", { size: 120, weight: 650, lineHeight: 1.05 }),
      text(nid(), 160, 660, 900, 80, "Clyra unifies AI chat, documents, and creative tools in one local-first platform.", { size: 34, weight: 400, color: muted, lineHeight: 1.45 }),
      line(nid(), 160, 880, 1600, "#EEF0F3"),
      text(nid(), 160, 920, 500, 30, "December 2026", { size: 22, weight: 500, color: muted }),
      text(nid(), 900, 920, 500, 30, "Confidential", { size: 22, weight: 500, color: muted, align: "center" }),
    ]),
    slide("Problem", [
      text(nid(), 160, 120, 800, 40, "01 — PROBLEM", { size: 26, weight: 600, color: accent, spacing: 3 }),
      text(nid(), 160, 260, 1200, 150, "Work is scattered across\ntoo many tools.", { size: 88, weight: 650, lineHeight: 1.08 }),
      text(nid(), 160, 500, 520, 260, "Chat\n\nDocs\n\nDesign\n\nFiles", { size: 34, weight: 500, color: muted, lineHeight: 1.6 }),
      rect(nid(), 800, 480, 960, 320, "#F4F6FA", { cornerRadius: 16 }),
      text(nid(), 860, 560, 840, 160, "The average team toggles between six tools per task. Context is lost at every handoff — and with it, the thinking.", { size: 36, weight: 400, color: ink, lineHeight: 1.5 }),
      text(nid(), 860, 700, 840, 30, "Source: internal interviews, 2026", { size: 20, weight: 400, color: "#9AA0A8" }),
    ]),
    slide("Solution", [
      text(nid(), 160, 120, 800, 40, "02 — SOLUTION", { size: 26, weight: 600, color: accent, spacing: 3 }),
      text(nid(), 160, 260, 1200, 150, "One workspace.\nOne shared brain.", { size: 88, weight: 650, lineHeight: 1.08 }),
      rect(nid(), 160, 540, 480, 320, "#F4F6FA", { cornerRadius: 16 }),
      text(nid(), 220, 600, 380, 70, "AI that knows\nyour context", { size: 40, weight: 600 }),
      text(nid(), 220, 720, 380, 100, "Every surface shares the same model, memory and documents.", { size: 26, weight: 400, color: muted, lineHeight: 1.45 }),
      rect(nid(), 720, 540, 480, 320, "#F4F6FA", { cornerRadius: 16 }),
      text(nid(), 780, 600, 380, 70, "Local-first\nby default", { size: 40, weight: 600 }),
      text(nid(), 780, 720, 380, 100, "Your data stays on your machine. No cloud account required.", { size: 26, weight: 400, color: muted, lineHeight: 1.45 }),
      rect(nid(), 1280, 540, 480, 320, "#F4F6FA", { cornerRadius: 16 }),
      text(nid(), 1340, 600, 380, 70, "Designed to\nfeel calm", { size: 40, weight: 600 }),
      text(nid(), 1340, 720, 380, 100, "A premium, minimal interface that disappears into the work.", { size: 26, weight: 400, color: muted, lineHeight: 1.45 }),
    ]),
    slide("Market", [
      text(nid(), 160, 120, 800, 40, "03 — MARKET", { size: 26, weight: 600, color: accent, spacing: 3 }),
      text(nid(), 160, 260, 1200, 150, "A large, underserved\naudience.", { size: 88, weight: 650, lineHeight: 1.08 }),
      rect(nid(), 160, 540, 500, 320, "#F4F6FA", { cornerRadius: 16 }),
      text(nid(), 220, 590, 400, 120, "38M", { size: 110, weight: 700, color: accent }),
      text(nid(), 220, 730, 400, 90, "knowledge workers who start every task in a different tool", { size: 26, weight: 400, color: muted, lineHeight: 1.45 }),
      rect(nid(), 710, 540, 500, 320, "#F4F6FA", { cornerRadius: 16 }),
      text(nid(), 770, 590, 400, 120, "$46B", { size: 110, weight: 700, color: accent }),
      text(nid(), 770, 730, 400, 90, "productivity software spend per year in our core segment", { size: 26, weight: 400, color: muted, lineHeight: 1.45 }),
      rect(nid(), 1260, 540, 500, 320, "#F4F6FA", { cornerRadius: 16 }),
      text(nid(), 1320, 590, 400, 120, "3.4×", { size: 110, weight: 700, color: accent }),
      text(nid(), 1320, 730, 400, 90, "retention uplift for users who adopt two or more Clyra surfaces", { size: 26, weight: 400, color: muted, lineHeight: 1.45 }),
    ]),
    slide("Closing", [
      rect(nid(), 0, 0, 1920, 1080, "#12141A"),
      text(nid(), 160, 300, 1600, 180, "Build with us.", { size: 130, weight: 650, color: "#FFFFFF" }),
      text(nid(), 160, 560, 900, 80, "Clyra is raising to bring one calm, intelligent workspace to every team.", { size: 34, weight: 400, color: "#A6AFBD", lineHeight: 1.45 }),
      rect(nid(), 160, 760, 340, 84, accent),
      text(nid(), 160, 786, 340, 32, "Get in touch", { size: 26, weight: 650, color: "#FFFFFF", align: "center", alignV: "middle" }),
      text(nid(), 1240, 940, 520, 30, "hello@clyra.ai", { size: 24, weight: 500, color: "#7C8A9D", align: "right" }),
    ]),
  ];
  doc.children = [];
  doc.pages = slides.map((slideFrame, index) => ({
    id: `page-${index + 1}`,
    name: slideFrame.name ?? `Slide ${index + 1}`,
    children: [slideFrame],
  }));
  return doc;
}

/* ------------------------------------------------------------------ */
/* 5. Event invitation — story                                         */
/* ------------------------------------------------------------------ */
export function eventInvitation(): PenDocument {
  return singlePage(1080, 1920, "Invitation", [
    rect(nid(), 0, 0, 1080, 1920, "#F7F5F0"),
    rect(nid(), 0, 0, 1080, 14, "#B98A2F"),
    text(nid(), 120, 170, 840, 40, "AN EVENING IN THE CITY", { size: 26, weight: 600, color: "#B98A2F", spacing: 3, align: "center" }),
    text(nid(), 120, 340, 840, 260, "Clyra\nLaunch Party", { size: 130, weight: 650, lineHeight: 1.04, align: "center", family: "Playfair Display" }),
    line(nid(), 470, 690, 140, "#D8CDBB"),
    text(nid(), 120, 760, 840, 220, "Thursday, December 17\n6:00 PM — Late", { size: 48, weight: 500, lineHeight: 1.5, align: "center" }),
    rect(nid(), 140, 1080, 800, 420, "#1C1A16", { cornerRadius: 12 }),
    text(nid(), 240, 1170, 600, 90, "The Foundry", { size: 64, weight: 600, color: "#FFFFFF", align: "center" }),
    text(nid(), 240, 1290, 600, 60, "18 Wharf Street, Level 4\nCocktails and canapés served", { size: 28, weight: 400, color: "#C9C2B4", lineHeight: 1.5, align: "center" }),
    text(nid(), 120, 1580, 840, 40, "RSVP by December 10", { size: 26, weight: 500, color: "#8B8474", align: "center", spacing: 1 }),
    text(nid(), 120, 1660, 840, 30, "events@clyra.ai", { size: 24, weight: 600, color: "#B98A2F", align: "center" }),
  ]);
}

/* ------------------------------------------------------------------ */
/* 6. Restaurant menu — A4                                             */
/* ------------------------------------------------------------------ */
export function restaurantMenu(): PenDocument {
  const starters: Array<[string, string]> = [
    ["Charred sourdough, whipped ricotta, honey", "9"],
    ["Heirloom tomato, basil, aged balsamic", "11"],
    ["Burrata, blood orange, pistachio", "12"],
  ];
  const mains: Array<[string, string]> = [
    ["Slow-braised lamb, mint, pearl barley", "24"],
    ["Wood-fired sea bream, fennel, lemon", "23"],
    ["Wild mushroom risotto, aged parmesan", "19"],
  ];
  const desserts: Array<[string, string]> = [
    ["Burnt Basque cheesecake, cherry", "9"],
    ["Dark chocolate tart, sea salt", "9"],
    ["Affogato", "6"],
  ];
  const dishRow = (dish: string, price: string, y: number): PenNode[] => [
    text(nid(), 80, y, 480, 26, dish, { size: 19, weight: 400, color: "#3A362E" }),
    text(nid(), 560, y, 154, 26, price, { size: 19, weight: 500, color: "#3A362E", align: "right" }),
  ];
  const nodes: PenNode[] = [
    rect(nid(), 0, 0, 794, 1123, "#FBF9F5"),
    text(nid(), 80, 72, 634, 60, "OLIVE & THYME", { size: 54, weight: 650, align: "center", family: "Playfair Display", spacing: 2 }),
    text(nid(), 80, 140, 634, 30, "SEASONAL KITCHEN", { size: 18, weight: 600, color: "#8A7A5C", align: "center", spacing: 4 }),
    line(nid(), 257, 192, 280, "#DED5C4"),
    text(nid(), 80, 240, 634, 40, "To Start", { size: 30, weight: 600, align: "center", family: "Playfair Display" }),
  ];
  starters.forEach(([dish, price], index) => nodes.push(...dishRow(dish, price, 320 + index * 66)));
  nodes.push(text(nid(), 80, 540, 634, 40, "Mains", { size: 30, weight: 600, align: "center", family: "Playfair Display" }));
  mains.forEach(([dish, price], index) => nodes.push(...dishRow(dish, price, 620 + index * 66)));
  nodes.push(text(nid(), 80, 840, 634, 40, "Dessert", { size: 30, weight: 600, align: "center", family: "Playfair Display" }));
  desserts.forEach(([dish, price], index) => nodes.push(...dishRow(dish, price, 920 + index * 62)));
  nodes.push(text(nid(), 80, 1090, 634, 20, "Open Thursday — Sunday · 5pm to late · 18 Wharf Street", { size: 14, weight: 400, color: "#9C937F", align: "center" }));
  return singlePage(794, 1123, "Menu", nodes);
}

/* ------------------------------------------------------------------ */
/* 7. Business proposal cover — A4                                     */
/* ------------------------------------------------------------------ */
export function proposalCover(): PenDocument {
  const sections: Array<[string, string]> = [
    ["01", "Summary"],
    ["02", "Research"],
    ["03", "Plan"],
    ["04", "Budget"],
  ];
  const nodes: PenNode[] = [
    rect(nid(), 0, 0, 794, 1123, "#FFFFFF"),
    rect(nid(), 0, 0, 794, 10, "#1E6FFF"),
    rect(nid(), 0, 0, 794, 420, "#F4F6FA"),
    text(nid(), 72, 84, 650, 26, "CLYRA STUDIO / PROPOSAL", { size: 16, weight: 600, color: "#1E6FFF", spacing: 3 }),
    text(nid(), 72, 160, 650, 130, "A proposal for a\nnew creative workspace.", { size: 52, weight: 650, lineHeight: 1.15 }),
    text(nid(), 72, 330, 650, 30, "Prepared for the Clyra product team", { size: 18, weight: 400, color: "#5F636B" }),
    text(nid(), 72, 520, 650, 60, "CONTENTS", { size: 20, weight: 650, spacing: 2, color: "#1C1C1E" }),
  ];
  sections.forEach(([num, label], index) => {
    const y = 640 + index * 72;
    nodes.push(
      text(nid(), 72, y, 80, 30, num, { size: 18, weight: 600, color: "#1E6FFF" }),
      text(nid(), 170, y, 480, 30, label, { size: 20, weight: 500 }),
      line(nid(), 170, y + 44, 480, "#EEF0F3"),
    );
  });
  nodes.push(text(nid(), 72, 1000, 650, 30, "December 2026", { size: 16, weight: 400, color: "#9AA0A8" }));
  return singlePage(794, 1123, "Proposal", nodes);
}

/* ------------------------------------------------------------------ */
/* 8. Educational infographic — story                                  */
/* ------------------------------------------------------------------ */
export function educationInfographic(): PenDocument {
  const steps: Array<[string, string, string]> = [
    ["1", "Focus", "Remove distractions and work on one thing at a time."],
    ["2", "Connect", "Link new ideas to what you already know."],
    ["3", "Practise", "Retrieve the idea from memory without notes."],
    ["4", "Review", "Space your practice across days, not hours."],
  ];
  const nodes: PenNode[] = [
    rect(nid(), 0, 0, 1080, 1920, "#FFFFFF"),
    text(nid(), 100, 100, 880, 40, "HOW WE LEARN", { size: 24, weight: 600, color: "#1E6FFF", spacing: 3 }),
    text(nid(), 100, 200, 880, 150, "The four steps of\neffective learning.", { size: 92, weight: 650, lineHeight: 1.1 }),
  ];
  steps.forEach(([num, title, body], index) => {
    const y = 480 + index * 330;
    nodes.push(
      rect(nid(), 100, y, 880, 280, "#F4F6FA", { cornerRadius: 16 }),
      rect(nid(), 100, y, 8, 280, "#1E6FFF"),
      text(nid(), 160, y + 40, 90, 90, num, { size: 72, weight: 700, color: "#1E6FFF", align: "center", alignV: "middle" }),
      text(nid(), 290, y + 48, 620, 60, title, { size: 44, weight: 650 }),
      text(nid(), 290, y + 140, 620, 100, body, { size: 30, weight: 400, color: "#5F636B", lineHeight: 1.5 }),
    );
  });
  nodes.push(
    rect(nid(), 100, 1800, 880, 2, "#EEF0F3"),
    text(nid(), 100, 1830, 880, 30, "Source: cognitive science of learning · clyra.ai/notes", { size: 20, weight: 400, color: "#9AA0A8" }),
  );
  return singlePage(1080, 1920, "Infographic", nodes);
}

/* ------------------------------------------------------------------ */
/* 9. Product flyer — A5                                               */
/* ------------------------------------------------------------------ */
export function productFlyer(): PenDocument {
  return singlePage(559, 794, "Flyer", [
    rect(nid(), 0, 0, 559, 794, "#0F1220"),
    rect(nid(), 0, 0, 559, 10, "#1E6FFF"),
    text(nid(), 48, 64, 463, 30, "CLYRA STUDIO", { size: 20, weight: 600, color: "#7C8A9D", spacing: 3 }),
    text(nid(), 48, 140, 463, 180, "Design anything.\nJust describe it.", { size: 62, weight: 650, color: "#FFFFFF", lineHeight: 1.08 }),
    text(nid(), 48, 350, 463, 120, "Describe a post, a deck or a poster. Clyra designs it on a real canvas you can edit.", { size: 22, weight: 400, color: "#A6AFBD", lineHeight: 1.5 }),
    rect(nid(), 48, 520, 463, 150, "#171A21", { cornerRadius: 12 }),
    rect(nid(), 74, 546, 120, 100, "#1E6FFF", { cornerRadius: 8 }),
    text(nid(), 74, 586, 120, 30, "AI", { size: 28, weight: 700, color: "#FFFFFF", align: "center", alignV: "middle" }),
    text(nid(), 220, 556, 280, 90, "Describe → generate → refine on canvas", { size: 21, weight: 500, color: "#E4E9F0", lineHeight: 1.4 }),
    text(nid(), 48, 700, 463, 24, "clyra.ai/studio", { size: 18, weight: 600, color: "#7C8A9D" }),
  ]);
}

/* ------------------------------------------------------------------ */
/* 10. Business card — 1050×600                                        */
/* ------------------------------------------------------------------ */
export function businessCard(): PenDocument {
  return singlePage(1050, 600, "Card", [
    rect(nid(), 0, 0, 1050, 600, "#FFFFFF"),
    rect(nid(), 0, 0, 1050, 8, "#1E6FFF"),
    text(nid(), 70, 100, 500, 70, "Jordan Lee", { size: 62, weight: 650 }),
    text(nid(), 70, 200, 500, 30, "Head of Design", { size: 24, weight: 400, color: "#5F636B" }),
    rect(nid(), 70, 300, 500, 1, "#EEF0F3"),
    text(nid(), 70, 340, 500, 90, "jordan@clyra.ai\n+1 (415) 555-0182\nclyra.ai", { size: 22, weight: 400, color: "#3C4043", lineHeight: 1.6 }),
    rect(nid(), 700, 100, 260, 260, "#F4F6FA", { cornerRadius: 130 }),
    text(nid(), 700, 210, 260, 60, "C", { size: 110, weight: 700, color: "#1E6FFF", align: "center", alignV: "middle", family: "Playfair Display" }),
  ]);
}

/* ------------------------------------------------------------------ */
/* 11. Story promo — 1080×1920                                         */
/* ------------------------------------------------------------------ */
export function storyPromo(): PenDocument {
  return singlePage(1080, 1920, "Story", [
    rect(nid(), 0, 0, 1080, 1920, "#FFFFFF"),
    rect(nid(), 0, 0, 1080, 1120, "#F0F3F9"),
    rect(nid(), 240, 260, 600, 600, "#1E6FFF", { cornerRadius: 300 }),
    text(nid(), 240, 540, 600, 90, "Clyra", { size: 130, weight: 700, color: "#FFFFFF", align: "center", alignV: "middle" }),
    text(nid(), 100, 980, 880, 40, "A NEW WAY TO WORK", { size: 26, weight: 600, color: "#1E6FFF", spacing: 3, align: "center" }),
    text(nid(), 100, 1240, 880, 200, "Your ideas,\nbeautifully made.", { size: 110, weight: 650, lineHeight: 1.05, align: "center" }),
    text(nid(), 100, 1520, 880, 80, "Describe a design and watch it appear on a real canvas. Then refine it — your way.", { size: 34, weight: 400, color: "#5F636B", lineHeight: 1.45, align: "center" }),
    rect(nid(), 340, 1660, 400, 96, "#12141A"),
    text(nid(), 340, 1694, 400, 28, "Try it now", { size: 30, weight: 650, color: "#FFFFFF", align: "center", alignV: "middle" }),
  ]);
}

/* ------------------------------------------------------------------ */
/* 12. Report cover — A4                                               */
/* ------------------------------------------------------------------ */
export function reportCover(): PenDocument {
  return singlePage(794, 1123, "Report", [
    rect(nid(), 0, 0, 794, 1123, "#FFFFFF"),
    rect(nid(), 72, 100, 650, 1, "#1C1C1E"),
    text(nid(), 72, 130, 650, 30, "QUARTERLY REVIEW", { size: 18, weight: 600, color: "#5F636B", spacing: 4 }),
    text(nid(), 72, 240, 650, 260, "The state of\nthe product.", { size: 76, weight: 650, lineHeight: 1.08 }),
    text(nid(), 72, 580, 550, 120, "A review of Q4 progress, usage and what we learned building the new workspace.", { size: 24, weight: 400, color: "#5F636B", lineHeight: 1.55 }),
    text(nid(), 72, 920, 650, 30, "Clyra Research · December 2026", { size: 18, weight: 500, color: "#9AA0A8" }),
    text(nid(), 72, 960, 650, 30, "Internal — not for distribution", { size: 16, weight: 400, color: "#B7BCC4" }),
  ]);
}

/* ------------------------------------------------------------------ */

export interface StudioTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  format: string;
  width: number;
  height: number;
  tags: string[];
  build: () => PenDocument;
}

export const TEMPLATE_CATEGORIES = [
  "Social Media",
  "Marketing",
  "Business",
  "Presentations",
  "Education",
  "Events",
  "Documents",
  "Personal",
  "Branding",
] as const;

export const STUDIO_TEMPLATES: StudioTemplate[] = [
  {
    id: "tech-ad",
    name: "Product Launch",
    description: "A clean square post announcing a new product, with a bold headline and a simple mark.",
    category: "Social Media",
    format: "instagram-post",
    width: 1080,
    height: 1080,
    tags: ["technology", "launch", "minimal"],
    build: techAdvertisement,
  },
  {
    id: "insta-carousel",
    name: "Idea Carousel",
    description: "A three-slide editorial carousel for a short visual story.",
    category: "Social Media",
    format: "instagram-portrait",
    width: 1080,
    height: 1350,
    tags: ["carousel", "editorial", "story"],
    build: instagramCarousel,
  },
  {
    id: "story-promo",
    name: "Story Promo",
    description: "A vertical story announcing something new, with a soft illustration block.",
    category: "Social Media",
    format: "instagram-story",
    width: 1080,
    height: 1920,
    tags: ["story", "promo", "vertical"],
    build: storyPromo,
  },
  {
    id: "yt-thumbnail",
    name: "Video Thumbnail",
    description: "A high-contrast YouTube thumbnail with a bold headline and preview panel.",
    category: "Social Media",
    format: "youtube-thumbnail",
    width: 1280,
    height: 720,
    tags: ["youtube", "video", "bold"],
    build: youtubeThumbnail,
  },
  {
    id: "pitch-deck",
    name: "Pitch Deck",
    description: "A five-slide startup deck: title, problem, solution, market and closing.",
    category: "Presentations",
    format: "presentation",
    width: 1920,
    height: 1080,
    tags: ["startup", "deck", "slides"],
    build: pitchDeck,
  },
  {
    id: "proposal-cover",
    name: "Proposal Cover",
    description: "A calm A4 cover for a business proposal, with a contents block.",
    category: "Business",
    format: "document",
    width: 794,
    height: 1123,
    tags: ["proposal", "business", "cover"],
    build: proposalCover,
  },
  {
    id: "report-cover",
    name: "Report Cover",
    description: "A restrained editorial cover for a quarterly report.",
    category: "Documents",
    format: "document",
    width: 794,
    height: 1123,
    tags: ["report", "editorial", "print"],
    build: reportCover,
  },
  {
    id: "event-invite",
    name: "Event Invitation",
    description: "An elegant evening-event invitation with serif display type.",
    category: "Events",
    format: "instagram-story",
    width: 1080,
    height: 1920,
    tags: ["invitation", "event", "serif"],
    build: eventInvitation,
  },
  {
    id: "restaurant-menu",
    name: "Restaurant Menu",
    description: "A warm one-page menu with sections for starters, mains and dessert.",
    category: "Marketing",
    format: "document",
    width: 794,
    height: 1123,
    tags: ["menu", "food", "print"],
    build: restaurantMenu,
  },
  {
    id: "education-infographic",
    name: "Learning Infographic",
    description: "A four-step vertical infographic explaining how effective learning works.",
    category: "Education",
    format: "instagram-story",
    width: 1080,
    height: 1920,
    tags: ["education", "infographic", "steps"],
    build: educationInfographic,
  },
  {
    id: "product-flyer",
    name: "Product Flyer",
    description: "A compact dark A5 flyer for a product announcement.",
    category: "Marketing",
    format: "flyer",
    width: 559,
    height: 794,
    tags: ["flyer", "dark", "print"],
    build: productFlyer,
  },
  {
    id: "business-card",
    name: "Business Card",
    description: "A minimal two-sided-ready business card with a single letter mark.",
    category: "Branding",
    format: "business-card",
    width: 1050,
    height: 600,
    tags: ["identity", "card", "minimal"],
    build: businessCard,
  },
];

export function findTemplate(id: string): StudioTemplate | undefined {
  return STUDIO_TEMPLATES.find((template) => template.id === id);
}

/** Build a template document with fresh, unique node ids. */
export function buildTemplateDocument(id: string): PenDocument | null {
  const template = findTemplate(id);
  if (!template) return null;
  resetNodeCounter(0);
  return template.build();
}

export function templateCatalog(): Array<Omit<StudioTemplate, "build">> {
  return STUDIO_TEMPLATES.map((template) => {
    const { build: _build, ...meta } = template;
    return meta;
  });
}
