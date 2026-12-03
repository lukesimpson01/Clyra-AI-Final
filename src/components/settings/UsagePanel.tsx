import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import "./usage.css";

/*
  Settings → Usage.

  A compact, typography-led usage report that fits the settings column without
  scrolling: a horizontal hero strip (period cost + today/7d/all-time), plan
  allowance, the daily activity chart with a rich hover tooltip, every app's
  share, a short recent list and one footnote. Model names are never shown —
  Clyra reports what the user cares about (apps, activity, cost), not plumbing.
  One accent (Clyra blue #1e6fff) for fills, estimates and warnings; red is
  reserved for exceeded allowance and the destructive action. Motion uses the
  shared tokens: micro 150ms, component 200ms, ease-out.
*/

type Day = { date: string; requests: number; tokens: number; costUsd: number };
type Totals = {
  requests: number;
  tokens: number;
  costUsd: number;
  estimatedCostUsd?: number;
  unpricedRequests?: number;
};
type ByFeature = { feature: string; requests: number; tokens: number; costUsd: number };
type RecentEvent = {
  id: string;
  at: string;
  feature: string;
  status: string;
  usage?: { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number; totalTokens?: number };
  costUsd: number | null;
  costStatus?: "verified-rate" | "estimated" | "no-charge" | "provider-reported";
};
type Usage = {
  total: Totals;
  today: Totals;
  week?: Totals;
  month?: Totals;
  daily: Day[];
  byFeature?: ByFeature[];
  recent?: RecentEvent[];
  updatedAt?: string | null;
};
type Quota = {
  plan: { name: string };
  requests: { used: number; limit: number | null; remaining: number | null; fraction: number | null };
  tokens: { used: number; limit: number | null; remaining: number | null; fraction: number | null };
  state: "ok" | "warning" | "exceeded";
};
type Metric = "costUsd" | "tokens" | "requests";

const money = (value: number) =>
  value > 0 && value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
const compact = (value: number) =>
  new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
const dayKey = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const weekday = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" });
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const FEATURE_LABELS: Record<string, string> = {
  chat: "Chat",
  "screen-vision": "Screen & camera",
  "browser-agent": "Browser agent",
  clipper: "Clipper",
  "clipper-ranking": "Clipper",
  "clipper-transcription": "Clipper",
  "clipper-voiceover": "Clipper",
  "voice-call": "Voice call",
  voice: "Voice call",
  "notes-ai": "Notes",
  "notes-ai-summarize": "Notes",
  "notes-ai-rewrite": "Notes",
  "notes-ai-translate": "Notes",
  "notes-ai-document": "Notes",
  "notes-ai-document-revise": "Notes",
  "notes-ai-chat": "Notes",
  "notes-ai-shorter": "Notes",
  "notes-ai-speech-analysis": "Notes",
  "notes-ai-questions": "Notes",
  "notes-ai-flashcards": "Notes",
  "notes-ai-action_items": "Notes",
  "notes-ai-improve": "Notes",
  "notes-ai-web-decision": "Notes",
  notes: "Notes",
  vibe: "Vibe coder",
  "vibe-plan": "Vibe coder",
  opencode: "OpenCode",
  "deepseek-harness": "Vibe coder",
  "browser-tool": "Browser agent",
  "chat-agent": "Chat agent",
  "maps-tool": "Maps",
  "maps-agent": "Maps",
  "tool-agent": "Tools",
  "computer-use": "Computer use",
  "computer-control": "Computer use",
  "screen-companion": "Screen companion",
  "home-ai": "Home",
  "smart-toolbar": "Smart toolbar",
  "study-answer": "Study Pal",
  "study-materials": "Study Pal",
  "dictation-cleanup": "Dictation",
  "dictation-optimise": "Dictation",
  "editor-video-vision": "Clipper",
  "shorts-ai": "Shorts",
  "openfilm-ai": "Shorts",
  "memory-curation": "Memory",
  model: "Other AI calls",
  "auto-metered": "Other AI calls",
  other: "Other AI calls",
};

/** One canonical app per feature tag, so every AI call in Clyra rolls up into its app. */
const featureApp = (key: string) =>
  FEATURE_LABELS[key] ||
  key.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

const formatMetric = (metric: Metric, value: number) =>
  metric === "costUsd" ? money(value) : compact(value);

const METRICS: Array<{ id: Metric; label: string }> = [
  { id: "costUsd", label: "Cost" },
  { id: "tokens", label: "Tokens" },
  { id: "requests", label: "Requests" },
];
const RANGES: Array<{ days: number; label: string }> = [
  { days: 7, label: "7d" },
  { days: 30, label: "30d" },
  { days: 90, label: "90d" },
];

const PERIOD_LABEL: Record<number, string> = {
  7: "Last 7 days",
  30: "Last 30 days",
  90: "Last 90 days",
};

const tokensOf = (usage?: RecentEvent["usage"]) => Number(usage?.totalTokens || 0);

/** One hairline-separated section with an 11px tracked uppercase label. */
function Section({
  label,
  aside,
  children,
}: {
  label: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="usage__section" aria-label={label}>
      <div className="usage__head">
        <h2 className="usage__label">{label}</h2>
        {aside ? <span className="usage__aside">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Segmented({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ value: number | string; label: string }>;
  value: number | string;
  onChange: (value: number | string) => void;
  ariaLabel: string;
}) {
  return (
    <div className="usage__seg" role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          data-on={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function UsagePanel() {
  const [days, setDays] = useState(30);
  const [metric, setMetric] = useState<Metric>("costUsd");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("loading");
  const [hover, setHover] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const refresh = useCallback(async () => {
    setState("loading");
    try {
      const [usageResponse, quotaResponse] = await Promise.all([
        fetch(`/api/usage?days=${days}`, { cache: "no-store" }),
        fetch("/api/usage/quota", { cache: "no-store" }).catch(() => null),
      ]);
      const payload = await usageResponse.json();
      if (!usageResponse.ok || !payload?.ok) throw new Error("Usage unavailable");
      setUsage(payload);
      const q = quotaResponse && quotaResponse.ok ? await quotaResponse.json().catch(() => null) : null;
      if (q?.ok) setQuota(q.quota);
      setState("idle");
    } catch {
      setState("error");
    }
  }, [days]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const series = usage?.daily ?? [];
  const max = useMemo(
    () => Math.max(1e-9, ...series.map((day) => Number(day[metric] || 0))),
    [series, metric],
  );
  const focus = hover != null ? series[hover] : null;
  const rangeTotal = useMemo(() => {
    const from = usage?.total;
    return days === 7 ? usage?.week ?? from : days === 30 ? usage?.month ?? from : from;
  }, [usage, days]);

  const estimated = Number(usage?.total?.estimatedCostUsd || 0);
  const unpriced = Number(usage?.total?.unpricedRequests || 0);

  /* Every app in Clyra, rolled up by app name — not just a top few. */
  const apps = useMemo(() => {
    const byApp = new Map<string, ByFeature>();
    for (const item of usage?.byFeature ?? []) {
      const app = featureApp(item.feature);
      const row = byApp.get(app);
      if (row) {
        row.requests += item.requests;
        row.tokens += item.tokens;
        row.costUsd += item.costUsd;
      } else {
        byApp.set(app, { feature: app, requests: item.requests, tokens: item.tokens, costUsd: item.costUsd });
      }
    }
    return [...byApp.values()].sort((a, b) => b.costUsd - a.costUsd);
  }, [usage]);
  const recent = (usage?.recent ?? []).slice(0, 4);
  const peakIndex = useMemo(() => {
    let index = -1;
    let best = 0;
    series.forEach((day, i) => {
      const value = Number(day[metric] || 0);
      if (value > best) {
        best = value;
        index = i;
      }
    });
    return best > 0 ? index : -1;
  }, [series, metric]);

  const clearHistory = useCallback(async () => {
    await fetch("/api/usage/clear", { method: "POST" }).catch(() => null);
    setConfirmClear(false);
    await refresh();
  }, [refresh]);

  const quotaBars = quota
    ? ([
        { key: "requests", label: "Requests", used: quota.requests.used, limit: quota.requests.limit, fraction: quota.requests.fraction, remaining: quota.requests.remaining },
        { key: "tokens", label: "Tokens", used: quota.tokens.used, limit: quota.tokens.limit, fraction: quota.tokens.fraction, remaining: quota.tokens.remaining },
      ] as const).filter((bar) => bar.limit != null)
    : [];

  const chartDayLabels = useMemo(() => {
    if (series.length <= 14) {
      return series.slice(1, -1).map((day, index) => ({
        date: day.date,
        label: weekday(day.date),
        position: (index + 1 + 0.5) / series.length,
      }));
    }
    const step = series.length <= 40 ? 4 : series.length <= 70 ? 6 : 10;
    return series
      .map((day, index) => ({ date: day.date, label: weekday(day.date), position: (index + 0.5) / series.length }))
      .filter((entry, index) => index % step === 0 && index !== 0 && index !== series.length - 1);
  }, [series]);

  /* The hover tooltip follows its bar; a px clamp keeps it fully inside the
     panel even in the narrow settings strip (half the tooltip's width each side). */
  const tooltipX = useMemo(() => {
    if (hover == null || !series.length) return 0;
    return ((hover + 0.5) / series.length) * 100;
  }, [hover, series]);

  const rangeText = PERIOD_LABEL[days] ?? `Last ${days} days`;
  const updatedAt = usage?.updatedAt ? timeOf(usage.updatedAt) : null;

  return (
    <div className="usage">
      {state === "error" && !usage ? (
        <p className="usage__error" role="alert">
          <span>Usage data is temporarily unavailable. Your calls continue normally.</span>
          <button type="button" className="usage__retry" onClick={() => void refresh()}>
            Retry
          </button>
        </p>
      ) : null}

      {!usage && state === "loading" ? (
        <div className="usage__state usage__state--loading" aria-busy="true">
          <span>
            Loading usage
            <span className="usage__breath" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          </span>
        </div>
      ) : null}

      {usage ? (
        <>
          <section className="usage__hero" data-refreshing={state === "loading"} aria-label="Spend">
            <div className="usage__hero-top">
              <div className="usage__hero-main">
                <p className="usage__period">{rangeText}</p>
                <p className="usage__amount">{money(Number(rangeTotal?.costUsd || 0))}</p>
                <p className="usage__subline">
                  <span>{compact(Number(rangeTotal?.tokens || 0))} tokens</span>
                  <span aria-hidden>·</span>
                  <span>{Number(rangeTotal?.requests || 0).toLocaleString()} requests</span>
                  {estimated > 0 || unpriced > 0 ? (
                    <span className="usage__est-inline" title="Priced at a conservative rate because no verified public rate exists">
                      <i className="usage__dot" aria-hidden /> {money(estimated)} est.
                      {unpriced > 0 ? ` · ${unpriced.toLocaleString()} unpriced` : ""}
                    </span>
                  ) : null}
                </p>
              </div>
              <dl className="usage__hero-stats">
                <div className="usage__stat">
                  <dt>Today</dt>
                  <dd>{money(Number(usage.today?.costUsd || 0))}</dd>
                </div>
                <div className="usage__stat">
                  <dt>7 days</dt>
                  <dd>{money(Number(usage.week?.costUsd || 0))}</dd>
                </div>
                <div className="usage__stat">
                  <dt>All time</dt>
                  <dd>{money(Number(usage.total?.costUsd || 0))}</dd>
                </div>
              </dl>
            </div>
            {quota && quotaBars.length > 0 ? (
              <div className="usage__quota">
                {quotaBars.map((bar) => (
                  <div className="usage__quota-line" key={bar.key}>
                    <div className="usage__quota-meta">
                      <b>{bar.label}</b>
                      <span>
                        {bar.used.toLocaleString()} of {bar.limit!.toLocaleString()}
                        {bar.remaining != null ? ` · ${bar.remaining.toLocaleString()} left` : ""}
                      </span>
                    </div>
                    <div
                      className="usage__track"
                      data-state={quota.state}
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(Math.min(1, bar.fraction ?? 0) * 100)}
                    >
                      <i style={{ ["--usage-fill" as string]: String(Math.min(1, bar.fraction ?? 0)) }} />
                    </div>
                  </div>
                ))}
                {quota.state !== "ok" ? (
                  <p className="usage__quota-note" data-state={quota.state}>
                    {quota.state === "exceeded"
                      ? "You've reached this period's allowance."
                      : "You're close to this period's allowance."}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>

          <Section
            label="Activity"
            aside={
              <div className="usage__chart-head">
                <Segmented
                  options={RANGES.map((range) => ({ value: range.days, label: range.label }))}
                  value={days}
                  onChange={(value) => {
                    setDays(Number(value));
                    setHover(null);
                  }}
                  ariaLabel="Range"
                />
                <Segmented
                  options={METRICS.map((item) => ({ value: item.id, label: item.label }))}
                  value={metric}
                  onChange={(value) => {
                    setMetric(value as Metric);
                    setHover(null);
                  }}
                  ariaLabel="Measure"
                />
              </div>
            }
          >
            {series.length ? (
              <>
                <p className="usage__readout" aria-live="polite">
                  {rangeText} <b>{formatMetric(metric, series.reduce((sum, day) => sum + Number(day[metric] || 0), 0))}</b>
                </p>
                <div
                  className="usage__chart"
                  data-ready="true"
                  onMouseLeave={() => setHover(null)}
                  role="group"
                  aria-label={`${metric === "costUsd" ? "Cost" : metric} per day`}
                >
                  {series.map((day, index) => {
                    const value = Number(day[metric] || 0);
                    return (
                      <button
                        key={day.date}
                        type="button"
                        className="usage__bar"
                        data-empty={value === 0}
                        data-hot={hover === index}
                        data-peak={peakIndex === index}
                        onMouseEnter={() => setHover(index)}
                        onFocus={() => setHover(index)}
                        onBlur={() => setHover(null)}
                        aria-label={`${dayKey(day.date)}: ${formatMetric(metric, value)}`}
                      >
                        <i style={{ ["--usage-h" as string]: String(value ? Math.max(5, (value / max) * 100) : 0) }} />
                      </button>
                    );
                  })}
                  {focus ? (
                    <span
                      className="usage__tooltip"
                      style={{ left: `clamp(59px, ${tooltipX}%, calc(100% - 59px))` }}
                      role="status"
                    >
                      <b>{dayKey(focus.date)}</b>
                      <span className="usage__tooltip-row">
                        Cost <b>{money(Number(focus.costUsd || 0))}</b>
                      </span>
                      <span className="usage__tooltip-row">
                        Tokens <b>{compact(Number(focus.tokens || 0))}</b>
                      </span>
                      <span className="usage__tooltip-row">
                        Requests <b>{Number(focus.requests || 0).toLocaleString()}</b>
                      </span>
                    </span>
                  ) : null}
                </div>
                <div className="usage__axis">
                  <span>{series[0] ? dayKey(series[0].date) : ""}</span>
                  <span className="usage__axis-days" aria-hidden>
                    {chartDayLabels.map((entry) => (
                      <span key={entry.date} style={{ left: `${entry.position * 100}%` }}>
                        {entry.label}
                      </span>
                    ))}
                  </span>
                  <span>{series.length ? dayKey(series[series.length - 1].date) : ""}</span>
                </div>
              </>
            ) : (
              <p className="usage__empty">No calls recorded in this range yet — activity appears here as it happens.</p>
            )}
          </Section>

          {apps.length ? (
            <Section label="Where it went" aside="All apps">
              <ul className="usage__list">
                {apps.map((item) => (
                  <li key={item.feature}>
                    <div className="usage__row">
                      <p className="usage__name">
                        {item.feature}
                        <span className="usage__meta">
                          {" "}
                          · {compact(item.tokens)} tokens · {item.requests.toLocaleString()}
                        </span>
                      </p>
                      <span className="usage__value">{money(item.costUsd)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {recent.length ? (
            <Section label="Recent activity">
              <ul className="usage__recent">
                {recent.map((event) => {
                  const statusTone =
                    event.costStatus === "estimated"
                      ? "estimated"
                      : event.costStatus === "no-charge"
                        ? "no-charge"
                        : null;
                  return (
                    <li key={event.id}>
                      <p className="usage__name">
                        {featureApp(event.feature)}
                        <span className="usage__meta">
                          {tokensOf(event.usage) > 0 ? `${compact(tokensOf(event.usage))} tokens` : ""}
                        </span>
                      </p>
                      <span className="usage__time">{timeOf(event.at)}</span>
                      <span className="usage__value">
                        {event.costUsd == null ? "—" : money(event.costUsd)}
                        {statusTone ? (
                          <span className="usage__status" data-tone={statusTone} title="No verified rate — priced at a conservative estimate">
                            {" "}
                            <i className="usage__dot" aria-hidden /> {statusTone === "estimated" ? "Est." : "Free"}
                          </span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : null}
        </>
      ) : null}

      <div className="usage__footer">
        <p className="usage__method">
          {updatedAt ? `Updated ${updatedAt} · ` : ""}
          Metered from each provider&apos;s own response; figures without a verified rate are marked{" "}
          <span className="usage__method-est">Est.</span> and priced conservatively.
        </p>
        <button
          type="button"
          className="usage__clear"
          data-confirming={confirmClear}
          onClick={() => {
            if (confirmClear) {
              void clearHistory();
            } else {
              setConfirmClear(true);
            }
          }}
        >
          <Trash2 aria-hidden />
          {confirmClear ? "Confirm — this cannot be undone" : "Clear usage history"}
        </button>
      </div>
    </div>
  );
}
