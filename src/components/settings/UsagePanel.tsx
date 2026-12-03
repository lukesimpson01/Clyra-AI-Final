import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import "./usage.css";

/*
  Settings → Usage.

  A quiet, typography-led usage report (not a dashboard of cards): a light hero
  surface with the period's actual cost first and any estimated portion
  labelled, then hairline-separated sections for quota, the daily chart,
  features, models and recent activity. One accent (Clyra blue #1e6fff) for
  the quota fill, the chart's peak bar and focus rings; amber marks estimates
  and quota warnings; red marks exceeded quota and the danger action. Motion
  uses the shared tokens: micro 150ms, component 200ms, ease-out. All data
  comes from GET /api/usage?days=N, GET /api/usage/quota and POST
  /api/usage/clear — polling and clearing behaviour is unchanged.
*/

type Day = { date: string; requests: number; tokens: number; costUsd: number };
type Totals = {
  requests: number;
  tokens: number;
  costUsd: number;
  estimatedCostUsd?: number;
  unpricedRequests?: number;
};
type ByModel = {
  provider: string;
  model: string;
  requests: number;
  tokens: number;
  costUsd: number;
  unpricedRequests?: number;
};
type ByFeature = { feature: string; requests: number; tokens: number; costUsd: number };
type RecentEvent = {
  id: string;
  at: string;
  provider: string;
  model: string;
  feature: string;
  status: string;
  usage?: { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number; totalTokens?: number };
  costUsd: number | null;
  costStatus?: "verified-rate" | "estimated" | "no-charge" | "provider-reported";
  metered?: boolean;
};
type Usage = {
  total: Totals;
  today: Totals;
  week?: Totals;
  month?: Totals;
  daily: Day[];
  byModel: ByModel[];
  byFeature?: ByFeature[];
  recent?: RecentEvent[];
  methodology?: string;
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
const dayKey = (date: string) => {
  const d = new Date(`${date}T00:00:00`);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
const weekday = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" });
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const FEATURE_LABELS: Record<string, string> = {
  chat: "Chat",
  "screen-vision": "Screen & camera",
  "browser-agent": "Browser agent",
  clipper: "Clipper",
  "voice-call": "Voice call",
  voice: "Voice call",
  "notes-ai": "Notes",
  "notes-ai-summarize": "Notes summary",
  "notes-ai-rewrite": "Notes rewrite",
  "notes-ai-translate": "Notes translate",
  notes: "Notes",
  vibe: "Vibe coder",
  opencode: "Opencode",
  "auto-metered": "Other AI calls",
  other: "Other AI calls",
};
const featureLabel = (key: string) =>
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

/** A cost is an estimate when it carries no verified provider rate. */
const isEstimate = (status?: string) => status === "estimated" || status === "verified-rate";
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

/** Amber "Est." tag — shown wherever a dollar figure is an estimate. */
function EstTag({ title = "No verified rate for this model — priced at a conservative estimate" }: { title?: string }) {
  return (
    <em className="usage__est" title={title}>
      <i className="usage__dot" aria-hidden /> Est.
    </em>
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

  const features = useMemo(
    () =>
      (usage?.byFeature ?? [])
        .filter((item) => item.costUsd > 0 || item.requests > 0)
        .sort((a, b) => b.costUsd - a.costUsd)
        .slice(0, 6),
    [usage],
  );
  const featureMax = useMemo(
    () => Math.max(1e-9, ...features.map((item) => item.costUsd), 0),
    [features],
  );
  const models = (usage?.byModel ?? []).slice(0, 8);
  const recent = (usage?.recent ?? []).slice(0, 12);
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
    if (series.length <= 14) return series.map((day) => weekday(day.date));
    const step = series.length <= 40 ? 2 : series.length <= 70 ? 4 : 7;
    return series.map((day, index) => (index % step === 0 ? weekday(day.date) : ""));
  }, [series]);

  const rangeText = PERIOD_LABEL[days] ?? `Last ${days} days`;
  const updatedAt = usage?.updatedAt ? timeOf(usage.updatedAt) : null;

  return (
    <div className="usage">
      <div className="usage__intro">
        <p>
          Every AI call across Clyra, metered from the provider&apos;s own response. Where a model has no verified
          public rate, it is priced at a conservative estimate and marked <EstTag /> so totals never fall short of
          what was really spent.
        </p>
      </div>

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
            <div>
              <p className="usage__period">{rangeText}</p>
              <p className="usage__amount">{money(Number(rangeTotal?.costUsd || 0))}</p>
              <p className="usage__subline">
                <span>{compact(Number(rangeTotal?.tokens || 0))} tokens</span>
                <span aria-hidden>·</span>
                <span>{Number(rangeTotal?.requests || 0).toLocaleString()} requests</span>
              </p>
              {estimated > 0 || unpriced > 0 ? (
                <p className="usage__est-note" title="Priced at a conservative rate because no verified rate exists for the model">
                  <i className="usage__dot" aria-hidden /> Includes {money(estimated)} estimated
                  {unpriced > 0 ? ` · ${unpriced.toLocaleString()} unpriced request${unpriced === 1 ? "" : "s"}` : ""}
                </p>
              ) : null}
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
          </section>

          {quota && quotaBars.length > 0 ? (
            <Section label="Plan allowance" aside={quota.plan.name}>
              <div className="usage__quota-lines">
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
              </div>
              {quota.state !== "ok" ? (
                <p className="usage__quota-note" data-state={quota.state}>
                  {quota.state === "exceeded"
                    ? "You've reached this period's allowance."
                    : "You're close to this period's allowance."}
                </p>
              ) : null}
            </Section>
          ) : null}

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
                  {focus ? (
                    <>
                      <b>{dayKey(focus.date)}</b>
                      {focus.requests > 0 ? <> · {formatMetric(metric, Number(focus[metric] || 0))}</> : " · nothing"}{" "}
                      {focus.requests > 0 ? (
                        <>
                          · {focus.requests.toLocaleString()} request{focus.requests === 1 ? "" : "s"}
                        </>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {rangeText} <b>{formatMetric(metric, series.reduce((sum, day) => sum + Number(day[metric] || 0), 0))}</b>
                    </>
                  )}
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
                </div>
                <div className="usage__axis">
                  <span>{series[0] ? dayKey(series[0].date) : ""}</span>
                  <span className="usage__axis-days" aria-hidden>
                    {chartDayLabels.map((label, index) => (
                      <span key={series[index]?.date ?? index}>{label}</span>
                    ))}
                  </span>
                  <span>{series.length ? dayKey(series[series.length - 1].date) : ""}</span>
                </div>
              </>
            ) : (
              <p className="usage__empty">No calls recorded in this range yet — activity appears here as it happens.</p>
            )}
          </Section>

          {features.length ? (
            <Section label="Where it went">
              <ul className="usage__list">
                {features.map((item) => (
                  <li key={item.feature}>
                    <div className="usage__row">
                      <p className="usage__name">{featureLabel(item.feature)}</p>
                      <span className="usage__meta">
                        {compact(item.tokens)} tokens · {item.requests.toLocaleString()}
                      </span>
                      <span className="usage__value">{money(item.costUsd)}</span>
                      <div className="usage__barline" aria-hidden>
                        <i style={{ ["--usage-fill" as string]: String(Math.max(0.02, item.costUsd / featureMax)) }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          <Section label="By model">
            {models.length ? (
              <ul className="usage__list">
                {models.map((item) => (
                  <li key={`${item.provider}-${item.model}`}>
                    <div className="usage__row usage__row--model">
                      <p className="usage__name">
                        {item.model}
                        <span className="usage__provider">
                          {item.provider} · {compact(item.tokens)} tokens · {item.requests.toLocaleString()} request
                          {item.requests === 1 ? "" : "s"}
                        </span>
                      </p>
                      <span className="usage__value usage__value--with-tag">
                        {money(item.costUsd)}
                        {item.unpricedRequests ? <EstTag /> : null}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="usage__empty">No AI calls recorded yet.</p>
            )}
          </Section>

          {recent.length ? (
            <Section label="Recent activity">
              <ul className="usage__recent">
                {recent.map((event) => {
                  const statusTone = isEstimate(event.costStatus)
                    ? "estimated"
                    : event.costStatus === "no-charge"
                      ? "no-charge"
                      : null;
                  return (
                    <li key={event.id}>
                      <p className="usage__name">
                        {featureLabel(event.feature)}
                        <span className="usage__meta">
                          {event.model}
                          {tokensOf(event.usage) > 0 ? ` · ${compact(tokensOf(event.usage))} tokens` : ""}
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

          <Section label="How this is measured">
            <p className="usage__method">{usage.methodology}</p>
          </Section>
        </>
      ) : null}

      <div className="usage__footer">
        <span className="usage__aside">{updatedAt ? `Updated ${updatedAt}` : null}</span>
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
