import { useState } from "react";
import { clsx } from "clsx";
import { Link } from "react-router";
import { formatDateTime, formatNumber, zoneTicks } from "@openkaldera/app-sdk";
import { BarList, ErrorState, FigureStrip, Loading, Pager, SegmentedControl, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { useAnalytics } from "../api/client";
import { SEVERITIES, type Analytics, type Severity } from "../api/schemas";
import { AlarmsFrame, useAT } from "../shared/frame";
import { dayHhmm, hhmm, SEV, SeverityBadge, sourceLabel, subjectText } from "../shared/ui";

type Days = "1" | "7" | "30";
const HOUR = 3_600_000;
const ROWS = 10;

export function AnalyticsPage() {
  const t = useAT();
  const [days, setDays] = useState<Days>("7");
  const q = useAnalytics(Number(days));
  return (
    <AlarmsFrame
      title={t("analyticsTitle")}
      description={t("analyticsDescription")}
      actions={<SegmentedControl label={t("periodLabel")} value={days} onChange={setDays} options={[{ value: "1", label: t("period1") }, { value: "7", label: t("period7") }, { value: "30", label: t("period30") }]} />}
    >
      {q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <Loading label={t("loading")} /> : <Report a={q.data} />}
    </AlarmsFrame>
  );
}

function Report({ a }: { a: Analytics }) {
  const t = useAT();
  const manageable = a.benchmarks.manageable_per_hour ?? 6;
  const pctAck = a.acknowledged ? Math.round((a.acknowledged_within_10m / a.acknowledged) * 100) : null;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <FigureStrip
        label={t("kpiLabel")}
        items={[
          { label: t("kpiPerHour"), value: formatNumber(a.per_hour, { maximumFractionDigits: 2 }), hint: t("kpiPerHourHint", { n: manageable, total: a.total }), tone: a.per_hour > manageable ? "bad" : "neutral", lead: true },
          { label: t("kpiPeak"), value: formatNumber(a.peak_hour), hint: t("kpiPeakHint", { n: a.flood_hours }), tone: a.flood_hours ? "warn" : "neutral" },
          {
            label: t("kpiMtta"),
            value: a.mean_minutes_to_acknowledge === null ? "—" : t("minutesShort", { n: formatNumber(a.mean_minutes_to_acknowledge, { maximumFractionDigits: 1 }) }),
            hint: pctAck === null ? t("kpiNoAcks") : t("kpiAckWithin", { n: pctAck }),
          },
          { label: t("kpiStanding"), value: formatNumber(a.standing.length), hint: t("kpiStandingHint", { n: a.benchmarks.standing_hours ?? 24 }), tone: a.standing.length ? "warn" : "neutral" },
        ]}
      />
      <HourBars a={a} manageable={manageable} flood={a.benchmarks.flood_per_hour ?? 10} />
      {a.total > 0 && (
        <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Chattering a={a} />
          <section aria-labelledby="an-src" className="min-w-0 rounded-xl bg-surface p-[var(--d-pad)]">
            <h2 id="an-src" className="type-heading mb-3 text-fg">{t("bySourceTitle")}</h2>
            <BarList label={t("bySourceTitle")} max={13} items={Object.entries(a.by_source).sort((x, y) => y[1] - x[1]).map(([k, n]) => ({ key: k, label: sourceLabel(t, k), count: n }))} />
          </section>
        </div>
      )}
      {a.standing.length > 0 && <Standing a={a} />}
    </div>
  );
}

/** A round step that gives about four gridlines up to the value. */
function countStep(max: number): number {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  return Math.max(1, ([1, 2, 5, 10].find((m) => m * p >= raw) ?? 10) * p);
}

/** Alarms raised per hour, stacked by priority, against the manageable rate and the flood line. */
function HourBars({ a, manageable, flood }: { a: Analytics; manageable: number; flood: number }) {
  const t = useAT();
  const raw = Math.max(flood + 2, ...a.hours.map((h) => h.count));
  const step = countStep(raw);
  const max = Math.ceil(raw / step) * step;
  const y = (v: number) => 100 - (v / max) * 100;
  const n = Math.max(1, a.hours.length);
  const present = SEVERITIES.filter((s) => a.hours.some((h) => h.by_severity[s]));
  const from = a.hours[0] ? Date.parse(a.hours[0].hour) : 0;
  const span = n * HOUR;
  const all = a.total === 0 ? [] : zoneTicks(from, from + span, a.days === 1 ? 3 * HOUR : 24 * HOUR);
  const ticks = all.filter((_, i) => i % Math.ceil(all.length / 8) === 0);
  const lines = [
    { at: manageable, label: t("lineManageable", { n: manageable }), stroke: "var(--c-fg-muted)", place: "text-fg-muted" },
    { at: flood, label: t("lineFlood", { n: flood }), stroke: "var(--c-bad)", place: "-translate-y-full text-bad" },
  ];
  return (
    <section aria-labelledby="an-hours" className="rounded-xl bg-surface p-[var(--d-pad)]">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="an-hours" className="type-heading text-fg">{t("hoursTitle")}</h2>
        {present.length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
            {present.map((s) => (
              <li key={s} className="inline-flex items-center gap-1"><span aria-hidden className="size-3 rounded-sm" style={{ background: SEV[s].stroke }} />{t(SEV[s].key)}</li>
            ))}
          </ul>
        )}
      </div>
      {a.total === 0 ? (
        <p className="text-sm text-fg-muted">{t("noAlarmsPeriod")}</p>
      ) : (
        <div className="grid grid-cols-[2rem_minmax(0,1fr)_6rem] text-xs text-fg-muted">
          <div aria-hidden className="relative h-72 tabular-nums">
            {Array.from({ length: max / step + 1 }, (_, i) => i * step).map((v) => (
              <span key={v} className="absolute end-2 -translate-y-1/2" style={{ top: `${y(v)}%` }}>{formatNumber(v)}</span>
            ))}
          </div>
          <svg role="img" aria-label={t("hoursLabel", { total: a.total, peak: a.peak_hour, floods: a.flood_hours })} viewBox={`0 0 ${n} 100`} className="h-72 w-full overflow-visible" preserveAspectRatio="none">
            {Array.from({ length: max / step + 1 }, (_, i) => i * step).map((v) => (
              <line key={v} x1={0} x2={n} y1={y(v)} y2={y(v)} stroke="var(--c-line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {lines.map((l) => <line key={l.label} x1={0} x2={n} y1={y(l.at)} y2={y(l.at)} stroke={l.stroke} strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />)}
            {a.hours.map((h, i) => {
              let acc = 0;
              return SEVERITIES.map((s) => {
                const c = h.by_severity[s] ?? 0;
                if (!c) return null;
                const y0 = y(acc);
                acc += c;
                return (
                  <rect key={`${h.hour}-${s}`} x={i + 0.1} width={0.8} y={y(acc)} height={y0 - y(acc)} fill={SEV[s].stroke}>
                    <title>{`${formatDateTime(h.hour, dayHhmm)} · ${t(SEV[s].key)}: ${c}`}</title>
                  </rect>
                );
              });
            })}
          </svg>
          <div aria-hidden className="relative h-72">
            {lines.map((l) => <span key={l.label} className={`absolute start-2 ${l.place}`} style={{ top: `${y(l.at)}%` }}>{l.label}</span>)}
          </div>
          <div aria-hidden className="relative col-start-2 mt-2 h-4 tabular-nums">
            {ticks.map((ms, i) => (
              <span key={ms} className={clsx("absolute -translate-x-1/2 whitespace-nowrap", ticks.length > 4 && i % 2 === 1 && "max-sm:hidden")} style={{ left: `${((ms - from) / span) * 100}%` }}>
                {formatDateTime(ms, a.days === 1 ? hhmm : { day: "numeric", month: "short" })}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function Chattering({ a }: { a: Analytics }) {
  const t = useAT();
  const { rows, pager } = usePaged(a.chattering, String(a.days), ROWS);
  return (
    <section aria-labelledby="an-chat" className="min-w-0 rounded-xl bg-surface pb-2">
      <div className="p-[var(--d-pad)] pb-2">
        <h2 id="an-chat" className="type-heading text-fg">{t("chatterTitle")}</h2>
        <p className="mt-0.5 text-xs text-fg-muted">{t("chatterBody", { n: a.benchmarks.chatter_raises ?? 3 })}</p>
      </div>
      {a.chattering.length === 0 ? <p className="px-[var(--d-pad)] pb-2 text-sm text-fg-muted">{t("noChatter")}</p> : (
        <Table label={t("chatterTitle")}>
          <thead>
            <tr>
              <Th>{t("alarmTitle")}</Th>
              <Th align="right">{t("colRaises")}</Th>
              <Th align="right">{t("colLast")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.dedup_key}>
                <Td><AlarmCell id={c.alarm_id} severity={c.severity} title={c.title} detail={`${sourceLabel(t, c.source)} · ${subjectText(t, c.subject)}`} /></Td>
                <Td align="right">{formatNumber(c.raises)}</Td>
                <Td align="right"><span className="whitespace-nowrap text-fg-muted">{formatDateTime(c.last, dayHhmm)}</span></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {a.chattering.length > ROWS && <Pager page={pager.page} pageSize={pager.pageSize} total={pager.total} onPage={pager.onPage} noun={t("alarmsNoun")} />}
    </section>
  );
}

function Standing({ a }: { a: Analytics }) {
  const t = useAT();
  const { rows, pager } = usePaged(a.standing, String(a.days), ROWS);
  return (
    <section aria-labelledby="an-stand" className="min-w-0 rounded-xl bg-surface pb-2">
      <h2 id="an-stand" className="type-heading p-[var(--d-pad)] pb-2 text-fg">{t("standingTitle")}</h2>
      <Table label={t("standingTitle")}>
        <thead>
          <tr>
            <Th>{t("alarmTitle")}</Th>
            <Th align="right">{t("colOpenHours")}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.alarm_id}>
              <Td><AlarmCell id={s.alarm_id} severity={s.severity} title={s.title} detail={`${sourceLabel(t, s.source)}${s.shelved ? ` · ${t("stateShelved")}` : ""}`} /></Td>
              <Td align="right">{formatNumber(Math.floor(s.hours))}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {a.standing.length > ROWS && <Pager page={pager.page} pageSize={pager.pageSize} total={pager.total} onPage={pager.onPage} noun={t("alarmsNoun")} />}
    </section>
  );
}

function AlarmCell({ id, severity, title, detail }: { id: string; severity: Severity; title: string; detail: string }) {
  return (
    <span className="flex min-w-56 items-start gap-3">
      <SeverityBadge severity={severity} compact />
      <span className="min-w-0">
        <Link to={`/alarms/a/${encodeURIComponent(id)}`} className="break-words font-medium text-fg hover:underline">{title}</Link>
        <span className="block text-xs text-fg-muted">{detail}</span>
      </span>
    </span>
  );
}
