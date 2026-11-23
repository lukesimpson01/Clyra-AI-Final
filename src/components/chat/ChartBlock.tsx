import { useMemo, useState } from "react";

/**
 * A chart the model asks for with a fenced ```chart block holding JSON. Nothing is drawn from anything but the numbers it
 * carries: the payload is validated, rows that are not finite numbers are dropped, and a chart with fewer than two real
 * points is not drawn at all (the fenced text is shown instead). No HTML or script ever comes from the model.
 *
 *   { "type": "bar" | "line" | "area" | "pie", "title": "…", "unit": "%", "source": "…",
 *     "data": [{ "label": "2021", "value": 12 }, …] }
 */
export type ChartSpec = { type: "bar" | "line" | "area" | "pie"; title?: string; unit?: string; source?: string; data: Array<{ label: string; value: number }> };

const TYPES = new Set(["bar", "line", "area", "pie"]);

export function parseChartSpec(text: string): ChartSpec | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== "object") return null;
  const spec = raw as Record<string, unknown>;
  const type = String(spec.type ?? "bar").toLowerCase();
  if (!TYPES.has(type) || !Array.isArray(spec.data)) return null;
  const data = spec.data
    .map((row) => (row && typeof row === "object" ? { label: String((row as Record<string, unknown>).label ?? "").slice(0, 40), value: Number((row as Record<string, unknown>).value) } : null))
    .filter((row): row is { label: string; value: number } => Boolean(row && row.label && Number.isFinite(row.value)))
    .slice(0, 40);
  if (data.length < 2) return null;
  const clip = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined);
  return { type: type as ChartSpec["type"], title: clip(spec.title, 90), unit: clip(spec.unit, 8), source: clip(spec.source, 120), data };
}

const fmt = (value: number, unit = "") => {
  const abs = Math.abs(value);
  const text = abs >= 1e9 ? `${+(value / 1e9).toFixed(2)}B` : abs >= 1e6 ? `${+(value / 1e6).toFixed(2)}M` : abs >= 1e4 ? `${+(value / 1e3).toFixed(1)}K` : `${+value.toFixed(2)}`;
  return unit === "$" || unit === "£" || unit === "€" ? `${unit}${text}` : `${text}${unit}`;
};
const SHADES = ["#1E6FFF", "#5B8DEF", "#8FB0F5", "#B7CCF8", "#D5E1FA", "#9AA3B2", "#C4CAD4"];

export function ChartBlock({ spec }: { spec: ChartSpec }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 560, H = 220, L = 44, R = 12, T = 14, B = 30;
  const values = spec.data.map((d) => d.value);
  const max = Math.max(0, ...values), min = Math.min(0, ...values);
  const span = max - min || 1;
  const nice = useMemo(() => {
    const step = Math.pow(10, Math.floor(Math.log10(span / 4 || 1)));
    const unit = [1, 2, 2.5, 5, 10].map((m) => m * step).find((s) => span / s <= 5) ?? step * 10;
    const ticks: number[] = [];
    for (let t = Math.ceil(min / unit) * unit; t <= max + unit * 0.001; t += unit) ticks.push(+t.toFixed(6));
    return ticks;
  }, [min, max, span]);
  const y = (v: number) => T + (H - T - B) * (1 - (v - min) / span);
  const n = spec.data.length;
  const x = (i: number) => L + ((W - L - R) * (spec.type === "bar" ? i + 0.5 : n === 1 ? 0.5 : i / (n - 1) * 0.96 + 0.02)) / (spec.type === "bar" ? n : 1);
  const barW = Math.min(44, ((W - L - R) / n) * 0.62);
  const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;

  let body: React.ReactNode;
  if (spec.type === "pie") {
    let angle = -Math.PI / 2;
    const cx = 110, cy = 110, r = 88, ir = 54;
    body = (
      <svg viewBox="0 0 560 220" className="clyra-chart__svg" role="img" aria-label={spec.title ?? "Pie chart"}>
        {spec.data.map((d, i) => {
          const share = Math.max(0, d.value) / total;
          const a0 = angle, a1 = angle + share * Math.PI * 2; angle = a1;
          const large = a1 - a0 > Math.PI ? 1 : 0;
          const p = (rad: number, a: number) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`;
          return <path key={i} d={`M ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1 - 0.0001)} L ${p(ir, a1 - 0.0001)} A ${ir} ${ir} 0 ${large} 0 ${p(ir, a0)} Z`} fill={SHADES[i % SHADES.length]} opacity={hover === null || hover === i ? 1 : 0.35} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />;
        })}
        <text x={cx} y={cy - 2} textAnchor="middle" className="clyra-chart__big">{hover === null ? fmt(values.reduce((a, b) => a + b, 0), spec.unit) : `${Math.round((Math.max(0, values[hover]) / total) * 100)}%`}</text>
        <text x={cx} y={cy + 16} textAnchor="middle" className="clyra-chart__tick">{hover === null ? "Total" : spec.data[hover].label}</text>
        {spec.data.slice(0, 8).map((d, i) => (
          <g key={i} transform={`translate(240 ${24 + i * 24})`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <rect width="10" height="10" rx="3" y="-9" fill={SHADES[i % SHADES.length]} />
            <text x="18" className="clyra-chart__legend">{d.label}</text>
            <text x="300" textAnchor="end" className="clyra-chart__tick">{fmt(d.value, spec.unit)}</text>
          </g>
        ))}
      </svg>
    );
  } else {
    const line = spec.data.map((d, i) => `${i ? "L" : "M"} ${x(i)} ${y(d.value)}`).join(" ");
    body = (
      <svg viewBox={`0 0 ${W} ${H}`} className="clyra-chart__svg" role="img" aria-label={spec.title ?? "Chart"} onMouseLeave={() => setHover(null)}>
        {nice.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className={t === 0 ? "clyra-chart__axis" : "clyra-chart__grid"} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="clyra-chart__tick">{fmt(t, spec.unit)}</text>
          </g>
        ))}
        {spec.type === "area" ? <path d={`${line} L ${x(n - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`} className="clyra-chart__area" /> : null}
        {spec.type === "bar"
          ? spec.data.map((d, i) => (
              <rect key={i} x={x(i) - barW / 2} width={barW} y={Math.min(y(d.value), y(0))} height={Math.max(1, Math.abs(y(d.value) - y(0)))} rx={4} className="clyra-chart__bar" opacity={hover === null || hover === i ? 1 : 0.4} />
            ))
          : <path d={line} className="clyra-chart__line" />}
        {spec.type !== "bar" ? spec.data.map((d, i) => <circle key={i} cx={x(i)} cy={y(d.value)} r={hover === i ? 4.5 : 2.5} className="clyra-chart__dot" />) : null}
        {spec.data.map((d, i) => (
          <g key={`l${i}`}>
            {n <= 12 || i % Math.ceil(n / 10) === 0 ? <text x={x(i)} y={H - 10} textAnchor="middle" className="clyra-chart__tick">{d.label.length > 9 ? `${d.label.slice(0, 8)}…` : d.label}</text> : null}
            <rect x={x(i) - (W - L - R) / n / 2} y={T} width={(W - L - R) / n} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
          </g>
        ))}
        {hover !== null ? (
          <g transform={`translate(${Math.min(W - 118, Math.max(L, x(hover) - 54))} ${Math.max(2, y(spec.data[hover].value) - 44)})`} pointerEvents="none">
            <rect width="108" height="34" rx="8" className="clyra-chart__tip" />
            <text x="10" y="14" className="clyra-chart__tipk">{spec.data[hover].label}</text>
            <text x="10" y="27" className="clyra-chart__tipv">{fmt(spec.data[hover].value, spec.unit)}</text>
          </g>
        ) : null}
      </svg>
    );
  }
  return (
    <figure className="clyra-chart">
      {spec.title ? <figcaption className="clyra-chart__title">{spec.title}</figcaption> : null}
      {table ? (
        <table className="clyra-md-table clyra-chart__table"><tbody>{spec.data.map((d, i) => <tr key={i}><td>{d.label}</td><td style={{ textAlign: "right" }}>{fmt(d.value, spec.unit)}</td></tr>)}</tbody></table>
      ) : body}
      <div className="clyra-chart__foot">
        <span>{spec.source ? `Source: ${spec.source}` : "From the figures in this answer"}</span>
        <button type="button" onClick={() => setTable((v) => !v)}>{table ? "Chart" : "Data"}</button>
      </div>
    </figure>
  );
}
