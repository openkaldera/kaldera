import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUpRight, ScrollText } from "lucide-react";
import { formatDateTime, formatNumber, useT } from "@openkaldera/app-sdk";
import { Checkbox, EmptyState, ErrorNote, Loading, SegmentedControl, Select, useVirtualList, fieldClassXs } from "@openkaldera/ui";
import { stationsMessages } from "../messages";
import { activity, matchesStream, STREAM_SHOWS, type StreamEntry, type StreamShow } from "./stream";

const ROW = 28;
const BARS = 90;
export const SPANS = ["300", "900", "3600"] as const;
export type Span = (typeof SPANS)[number];

export const clock = (iso: string, millis = true) =>
  formatDateTime(iso, { hour: "2-digit", minute: "2-digit", second: "2-digit", ...(millis && { fractionalSecondDigits: 3 }), hourCycle: "h23" });

export function StreamPane(p: {
  entries: StreamEntry[];
  now: number;
  span: Span;
  onSpan: (s: Span) => void;
  fold: boolean;
  onFold: (f: boolean) => void;
  selected: string | null;
  onSelect: (e: StreamEntry) => void;
  pending: boolean;
  error: unknown;
  onRetry: () => void;
  truncated: boolean;
  full: boolean;
  actions: ReactNode;
}) {
  const t = useT(stationsMessages);
  const id = useId();
  const [show, setShow] = useState<StreamShow>("all");
  const [query, setQuery] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => p.entries.filter((e) => matchesStream(e, show, query)), [p.entries, show, query]);
  const v = useVirtualList({ count: rows.length, rowHeight: ROW, scroller });
  const at = rows.findIndex((e) => e.key === p.selected);
  const problems = p.entries.filter((e) => e.problem).length;

  const move = (e: KeyboardEvent) => {
    const to = { ArrowDown: at + 1, ArrowUp: Math.max(0, at - 1), Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined || !rows[to]) return;
    e.preventDefault();
    p.onSelect(rows[to]);
    v.reveal(to);
  };

  return (
    <section aria-label={t("streamTitle")} className="flex min-w-0 flex-col rounded-xl bg-surface lg:min-h-0 lg:flex-1 lg:rounded-none">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <SegmentedControl
          size="xs"
          label={t("streamShow")}
          value={show}
          onChange={setShow}
          options={STREAM_SHOWS.map((s) => ({ value: s, label: t(`streamShow_${s}`), count: s === "problems" ? problems : undefined }))}
        />
        <input type="search" aria-label={t("streamFilter")} placeholder={t("streamFilter")} value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClassXs} min-w-32 flex-1`} />
        <Select fieldSize="xs" width="auto" aria-label={t("streamSpan")} value={p.span} onChange={(e) => p.onSpan(e.target.value as Span)} options={SPANS.map((s) => ({ value: s, label: t("streamMinutes", { minutes: Number(s) / 60 }) }))} />
        <Checkbox size="xs" checked={p.fold} onChange={p.onFold}>{t("streamFold")}</Checkbox>
        <span className="ms-auto flex items-center gap-1">{p.actions}</span>
      </div>
      <Activity entries={p.entries} now={p.now} seconds={Number(p.span)} />
      {p.error ? (
        <div className="flex items-center gap-2 px-3 py-2">
          <ErrorNote error={p.error} />
          <button type="button" className="text-sm font-medium text-link hover:underline" onClick={p.onRetry}>{t("streamRetry")}</button>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <div className="grid min-h-60 place-items-center lg:flex-1">
          {p.pending ? (
            <Loading label={t("streamTitle")} />
          ) : p.entries.length > 0 ? (
            <EmptyState title={t("streamNoMatch")} description={t("streamNoMatchBody")} />
          ) : (
            <EmptyState title={t("streamNone")} description={p.full ? t("streamNoneFull") : t("streamNoneBody")} />
          )}
        </div>
      ) : (
        <div
          ref={scroller}
          role="listbox"
          aria-label={t("streamTitle")}
          aria-activedescendant={at >= v.start && at < v.end ? `${id}-${at}` : undefined}
          tabIndex={0}
          onKeyDown={move}
          className="relative overflow-auto max-lg:h-[26rem] lg:min-h-0 lg:flex-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <div role="presentation" style={{ paddingTop: v.start * ROW, paddingBottom: (rows.length - v.end) * ROW }}>
            {rows.slice(v.start, v.end).map((e, i) => (
              <Row key={e.key} id={`${id}-${v.start + i}`} entry={e} selected={e.key === p.selected} onSelect={() => p.onSelect(e)} />
            ))}
          </div>
        </div>
      )}
      <p className="shrink-0 border-t border-line px-3 py-1.5 text-xs text-fg-muted">
        {[p.full ? t("streamAll") : t("streamProblemsOnly"), p.truncated && t("streamTruncated")].filter(Boolean).join(" ")}
      </p>
    </section>
  );
}

function Row({ id, entry: e, selected, onSelect }: { id: string; entry: StreamEntry; selected: boolean; onSelect: () => void }) {
  const t = useT(stationsMessages);
  const Icon = e.kind === "request" ? ArrowUpRight : ScrollText;
  const r = e.kind === "request" ? e.request : null;
  const bad = r ? r.status >= 400 : e.kind === "log" && e.line.level === "error";
  const tone = bad ? "text-bad" : e.problem ? "text-warn" : "text-fg-muted";
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      style={{ height: ROW }}
      className={`flex cursor-default items-center gap-3 border-b border-line px-3 font-mono text-xs ${selected ? "bg-accent-soft" : bad ? "bg-bad-soft/50 hover:bg-bad-soft" : "hover:bg-surface-2"}`}
    >
      <span className="shrink-0 tabular-nums text-fg-muted">{clock(e.time)}</span>
      <Icon aria-hidden className={`size-3.5 shrink-0 ${tone}`} />
      <span className={`w-9 shrink-0 font-semibold ${tone}`}>{r ? r.status : e.kind === "log" && e.line.level}</span>
      <span className="min-w-0 flex-1 truncate text-fg">
        {r ? (
          <>
            {r.method} {r.path}
            {(r.error || r.code || r.accepted !== null) && (
              <span className={`ms-3 ${e.problem ? tone : "text-fg-muted"}`}>
                {r.status >= 400 ? r.error || r.code : t("requestReadings", { accepted: e.kind === "request" ? e.accepted : 0, rejected: r.rejected ?? 0 })}
              </span>
            )}
          </>
        ) : (
          e.kind === "log" && (
            <>
              {e.line.message}
              <span className="ms-3 text-fg-muted">{Object.entries(e.line.fields).map(([k, x]) => `${k}=${x}`).join(" ")}</span>
            </>
          )
        )}
      </span>
      {e.count > 1 && (
        <span className="shrink-0 rounded-full bg-tonal px-2 py-0.5 text-[0.6875rem] font-medium tabular-nums text-fg">
          <span aria-hidden>×{formatNumber(e.count)}</span>
          <span className="sr-only">{t("streamTimes", { count: e.count })}</span>
        </span>
      )}
      <span className="w-20 shrink-0 whitespace-nowrap text-end tabular-nums text-fg-muted max-sm:hidden">{r ? t("ms", { ms: r.duration_ms }) : ""}</span>
    </div>
  );
}

function Activity({ entries, now, seconds }: { entries: StreamEntry[]; now: number; seconds: number }) {
  const t = useT(stationsMessages);
  const from = now - seconds * 1000;
  // A folded entry stands for requests spread over its time.
  const spread = entries.flatMap((e) => {
    if (e.count === 1) return [e];
    const a = Date.parse(e.since);
    const step = (Date.parse(e.time) - a) / (e.count - 1);
    return Array.from({ length: e.count }, (_, i) => ({ time: new Date(a + i * step).toISOString(), problem: e.problem }));
  });
  const bars = activity(spread, from, now, BARS);
  const top = Math.max(1, ...bars.map((b) => b.ok + b.problem));
  const total = bars.reduce((n, b) => ({ ok: n.ok + b.ok, problem: n.problem + b.problem }), { ok: 0, problem: 0 });
  return (
    <div className="shrink-0 border-b border-line px-3 pb-1 pt-2">
      <svg role="img" aria-label={t("streamActivity", { total: total.ok + total.problem, problems: total.problem, minutes: seconds / 60 })} viewBox={`0 0 ${BARS * 4} 32`} preserveAspectRatio="none" className="block h-8 w-full">
        {bars.map((b, i) => {
          const h = (n: number) => (n === 0 ? 0 : Math.max(2, (n / top) * 32));
          const bad = h(b.problem);
          const ok = Math.min(32 - bad, h(b.ok));
          return (
            <g key={i}>
              {ok > 0 && <rect x={i * 4} width={3} y={32 - ok} height={ok} fill="var(--c-accent)" opacity={0.45} />}
              {bad > 0 && <rect x={i * 4} width={3} y={32 - ok - bad} height={bad} fill="var(--c-bad)" />}
            </g>
          );
        })}
      </svg>
      <div aria-hidden className="flex justify-between text-[0.6875rem] tabular-nums text-fg-muted">
        <span>{clock(new Date(from).toISOString(), false)}</span>
        <span>{clock(new Date(now).toISOString(), false)}</span>
      </div>
    </div>
  );
}
