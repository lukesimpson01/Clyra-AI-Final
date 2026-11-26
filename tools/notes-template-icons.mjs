/* Builds public/notes/js/template-icons.js: one glyph and one colour per template, so no two cards in the
   gallery share an icon. Glyphs come from Lucide (ISC licence, already a dependency of the app) and are flattened
   to the single stroked path the Notes icon renderer draws.

   Usage:  node tools/notes-template-icons.mjs */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* Colours: one quiet family, each template picks what suits it (an incident is red, a grocery list green). */
const C = { blue: "#2f6fd0", indigo: "#5156d6", violet: "#8455e0", pink: "#d6457a", red: "#d4473a", orange: "#e07a2e", amber: "#c98d14", green: "#2f9461", teal: "#13868c", slate: "#4f5b6b" };

const PICK = {
  // Study & Education
  "lecture-notes-studio": ["presentation", C.blue],
  "cornell-notes": ["notebook-pen", C.indigo],
  "reading-notes": ["book-open", C.amber],
  "concept-map-notes": ["network", C.teal],
  "study-notes-dashboard": ["layout-dashboard", C.violet],
  "vocabulary-builder": ["spell-check", C.pink],
  "study-group-agenda": ["users", C.orange],
  "past-paper-tracker": ["file-check", C.green],
  "lab-report-notes": ["flask-conical", C.teal],
  "language-learning-log": ["languages", C.red],
  "seminar-discussion-notes": ["messages-square", C.slate],
  "thesis-chapter-tracker": ["graduation-cap", C.indigo],
  // Résumés & Cover Letters
  "creative-portfolio-resume": ["palette", C.pink],
  "career-change-resume": ["signpost", C.green],
  "internship-cover-letter": ["mail", C.blue],
  "executive-resume": ["briefcase-business", C.slate],
  "career-change-cover-letter": ["send", C.teal],
  "academic-cv": ["landmark", C.indigo],
  "references-and-thank-you": ["handshake", C.amber],
  // Official Documents
  "meeting-agenda-formal": ["clipboard-list", C.blue],
  "expense-report": ["receipt", C.green],
  "incident-report": ["triangle-alert", C.red],
  "performance-review": ["trending-up", C.violet],
  "press-release": ["newspaper", C.slate],
  "purchase-request": ["shopping-cart", C.orange],
  "event-run-sheet": ["list-ordered", C.teal],
  "statement-of-work": ["signature", C.indigo],
  "terms-of-reference": ["book-text", C.amber],
  // Letters
  "thank-you-letter": ["heart", C.pink],
  "leave-request-letter": ["plane", C.blue],
  "complaint-letter": ["message-square-warning", C.red],
  "refund-request-letter": ["banknote", C.green],
  "resignation-letter": ["door-open", C.slate],
  "reference-request-letter": ["user-check", C.teal],
  "recommendation-letter": ["award", C.amber],
  "landlord-notice-letter": ["house", C.orange],
  "letter-of-intent": ["feather", C.violet],
  // Planning & Productivity
  "event-planner": ["party-popper", C.pink],
  "home-move-checklist": ["truck", C.orange],
  "gratitude-journal": ["sun", C.amber],
  "reading-challenge": ["library", C.indigo],
  "okr-planner": ["target", C.red],
  "sprint-retrospective": ["refresh-ccw", C.teal],
  "podcast-episode-planner": ["mic", C.violet],
  // Lists
  "daily-todo": ["list-checks", C.blue],
  "grocery-list": ["shopping-basket", C.green],
  "packing-list": ["luggage", C.orange],
  "pros-cons-list": ["scale", C.slate],
  "gift-list": ["gift", C.red],
  "watch-read-list": ["clapperboard", C.violet],
  "bucket-list": ["mountain", C.teal],
};

const n = (value) => Number(value ?? 0);
/* Every Lucide element as path data, so one <path> draws the whole glyph. */
function toPath([tag, a]) {
  switch (tag) {
    case "path": {
      /* A path's opening "m" is absolute only while it is the first command; joined after another path it would
         become relative. Make it absolute, keeping any implicit line-tos that follow it relative. */
      const m = /^m\s*(-?[\d.]+)[\s,]*(-?[\d.]+)(.*)$/s.exec(a.d);
      if (!m) return a.d;
      const rest = m[3].trimStart();
      return `M${m[1]} ${m[2]}${/^[-\d.]/.test(rest) ? `l${rest}` : rest}`;
    }
    case "line": return `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`;
    case "polyline": case "polygon": {
      const pts = String(a.points).trim().split(/[\s,]+/).map(Number);
      let d = `M${pts[0]} ${pts[1]}`;
      for (let i = 2; i < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
      return tag === "polygon" ? `${d}Z` : d;
    }
    case "circle": case "ellipse": {
      const cx = n(a.cx), cy = n(a.cy), rx = n(a.rx ?? a.r), ry = n(a.ry ?? a.r);
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
    }
    case "rect": {
      const x = n(a.x), y = n(a.y), w = n(a.width), h = n(a.height);
      const r = Math.min(n(a.rx ?? a.ry), w / 2, h / 2);
      if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
    default: throw new Error(`Unsupported element ${tag}`);
  }
}

const out = {};
for (const [id, [name, accent]] of Object.entries(PICK)) {
  const file = path.join(root, "node_modules", "lucide-react", "dist", "esm", "icons", `${name}.js`);
  const { __iconNode } = await import(pathToFileURL(file).href);
  out[id] = { glyph: __iconNode.map(toPath).join(""), accent, name };
}
const glyphs = new Set(Object.values(out).map((entry) => entry.name));
if (glyphs.size !== Object.keys(out).length) throw new Error("Two templates share a glyph");

const body = `/* Generated by tools/notes-template-icons.mjs — edit the picks there, not here.
   One glyph and one colour per template. Glyphs: Lucide (https://lucide.dev), ISC licence. */
export const TEMPLATE_ICONS = ${JSON.stringify(Object.fromEntries(Object.entries(out).map(([id, { glyph, accent }]) => [id, { glyph, accent }])), null, 0).replace(/\},"/g, '},\n  "')};
`;
await writeFile(path.join(root, "public", "notes", "js", "template-icons.js"), body);
console.log(`Wrote ${Object.keys(out).length} template icons.`);
