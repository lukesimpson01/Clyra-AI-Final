import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { setActivityDetail, useActivityDetail } from "../chat/assistant/detail";
import { LAYOUTS, LAYOUT_RULES, resetPreferences, selectLayout, setPreferences, usePreferences, type Preferences } from "../../lib/presentation";

type Option<T extends string> = { value: T; label: string };

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Option<T>[]; onChange: (value: T) => void }) {
  return (
    <div className="clyra-usage__seg" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} data-on={value === option.value} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}

function Row({ title, detail, children }: { title: string; detail: string; children: React.ReactNode }) {
  return (
    <div className="clyra-resp__row">
      <div><p>{title}</p><small>{detail}</small></div>
      {children}
    </div>
  );
}

const SAMPLE = "Research the best agent frameworks for Clyra";

/** How Clyra shapes replies. Every control here changes display or format guidance only; nothing alters what Clyra does. */
export function ResponsesPanel() {
  const prefs = usePreferences();
  const activity = useActivityDetail();
  const [sample, setSample] = useState(SAMPLE);
  const set = <K extends keyof Preferences>(key: K) => (value: Preferences[K]) => setPreferences({ [key]: value } as Partial<Preferences>);
  const tryLayout = selectLayout({
    userText: sample,
    // A sample question carries no activity of its own, so the signals a real turn would have are implied by its wording.
    mode: /research|latest|sources/i.test(sample) ? "research" : /fix|build|debug|refactor/i.test(sample) ? "coding" : undefined,
    toolCount: /research|fix|build|debug|refactor|latest|check my/i.test(sample) ? 3 : 0,
    sourceCount: /research|latest|sources/i.test(sample) ? 4 : 0,
  });

  return (
    <div className="clyra-resp">
      <div className="flex items-center justify-between gap-4">
        <p className="clys-group__detail">These change presentation only, never what Clyra does.</p>
        <button type="button" className="clys-btn shrink-0 h-8 px-3 text-[11.5px]" onClick={resetPreferences}><RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset</button>
      </div>

      <section className="clyra-usage__panel">
        <Row title="Response length" detail="How much Clyra says by default.">
          <Segmented label="Response length" value={prefs.density} onChange={set("density")} options={[{ value: "concise", label: "Concise" }, { value: "balanced", label: "Balanced" }, { value: "detailed", label: "Detailed" }]} />
        </Row>
        <Row title="Tool activity" detail="How much of its work shows while it runs.">
          <Segmented label="Tool activity" value={activity} onChange={setActivityDetail} options={[{ value: "compact", label: "Minimal" }, { value: "normal", label: "Balanced" }, { value: "detailed", label: "Detailed" }]} />
        </Row>
        <Row title="Research" detail="Lead with the conclusion, or show the sources in detail.">
          <Segmented label="Research" value={prefs.research} onChange={set("research")} options={[{ value: "summary", label: "Summary" }, { value: "sources", label: "Sources" }]} />
        </Row>
        <Row title="Headings" detail="Plain paragraphs, or short headings for longer replies.">
          <Segmented label="Headings" value={prefs.headings} onChange={set("headings")} options={[{ value: "minimal", label: "Minimal" }, { value: "structured", label: "Structured" }]} />
        </Row>
        <Row title="Comparisons" detail="Use a table when it helps, or always a list.">
          <Segmented label="Comparisons" value={prefs.tables} onChange={set("tables")} options={[{ value: "auto", label: "Table" }, { value: "lists", label: "List" }]} />
        </Row>
        <Row title="Technical detail" detail="For code and commands.">
          <Segmented label="Technical detail" value={prefs.technical} onChange={set("technical")} options={[{ value: "normal", label: "Normal" }, { value: "expanded", label: "Expanded" }]} />
        </Row>
        <Row title="Shape of replies" detail="Adapt to each question, or keep one shape.">
          <Segmented label="Shape of replies" value={prefs.organisation} onChange={set("organisation")} options={[{ value: "adaptive", label: "Adaptive" }, { value: "consistent", label: "Consistent" }]} />
        </Row>
        <Row title="Motion" detail="Subtle transitions, or none.">
          <Segmented label="Motion" value={prefs.motion} onChange={set("motion")} options={[{ value: "subtle", label: "Subtle" }, { value: "reduced", label: "Reduced" }]} />
        </Row>
      </section>

      <section className="clyra-usage__panel">
        <p className="clyra-usage__eyebrow">In your own words</p>
        <textarea
          className="clyra-resp__note"
          rows={3}
          maxLength={600}
          value={prefs.custom}
          placeholder="e.g. Keep normal answers short, but use detailed, structured layouts for research and coding."
          onChange={(event) => setPreferences({ custom: event.target.value })}
          aria-label="Your presentation preferences in your own words"
        />
        <p className="clyra-usage__fine">Treated as format guidance. It can't change permissions or what Clyra is allowed to do.</p>
      </section>

      <section className="clyra-usage__panel">
        <p className="clyra-usage__eyebrow">Which layout would a question get?</p>
        <input className="clyra-resp__try" value={sample} onChange={(event) => setSample(event.target.value)} aria-label="Try a question" />
        <p className="clyra-resp__result"><b>{LAYOUTS[tryLayout.primary].label}</b> — {LAYOUTS[tryLayout.primary].summary}</p>
        <ul className="clyra-resp__layouts">
          {Object.entries(LAYOUTS).map(([id, item]) => (
            <li key={id} data-on={id === tryLayout.primary}><span>{item.label}</span><small>{item.summary}</small></li>
          ))}
        </ul>
      </section>

      <section className="clyra-usage__panel">
        <p className="clyra-usage__eyebrow">Rules of thumb</p>
        <ol className="clyra-resp__rules">
          {LAYOUT_RULES.map((rule) => <li key={rule.id}><b>{rule.title}.</b> {rule.text}</li>)}
        </ol>
      </section>
    </div>
  );
}
