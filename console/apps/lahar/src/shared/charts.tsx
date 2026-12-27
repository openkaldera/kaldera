import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Table2, LineChart } from "lucide-react";
import { formatDateTime, formatNumber, useDisplayZone, zoneTicks } from "@openkaldera/app-sdk";
import { IconButton } from "@openkaldera/ui";
import type { Gap } from "../api/schemas";
import { useLT } from "./frame";

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof ResizeObserver === "undefined") {
      setW(640);
      return;
    }
    const ro = new ResizeObserver((e) => setW(Math.floor(e[0]?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Round axis steps: 1, 2 or 5 × 10ⁿ, about `n` per axis. */
export function niceTicks(max: number, n = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = (raw / p < 1.5 ? 1 : raw / p < 3.5 ? 2 : raw / p < 7.5 ? 5 : 10) * p;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.01; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

export type Series = { id: string; label: string; values: (number | null)[]; color: string; kind: "bar" | "line" };
export type Threshold = { value: number; label: string; tone: "warn" | "bad" };
export type Marker = { at: number; label: string };

const fmtTime = (ms: number, long: boolean, timeZone: string) => formatDateTime(ms, { ...(long ? { day: "numeric", month: "short" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });

/** The colour of each series, by name. */
export function SeriesKey({ series }: { series: Pick<Series, "id" | "label" | "color">[] }) {
  return (
    <span className="flex flex-wrap gap-x-3 text-xs text-fg-muted">
      {series.map((s) => (
        <span key={s.id} className="inline-flex items-center gap-1">
          <span aria-hidden className="inline-block h-2 w-3 rounded-sm" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </span>
  );
}

export function TableButton({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label?: string }) {
  const t = useLT();
  const text = on ? t("viewChart") : t("viewTable");
  return (
    <IconButton label={label ? `${text}: ${label}` : text} title={text} icon={on ? LineChart : Table2} aria-pressed={on} onClick={() => onChange(!on)} />
  );
}

/**
 * A time chart for one measure: bars or lines on one y axis, threshold lines, grey bands where data is missing and
 * event markers, with a crosshair and readout on hover or arrow keys, and a table view.
 */
export function TimeChart({
  label,
  unit,
  from,
  stepMs,
  series,
  thresholds = [],
  gaps = [],
  markers = [],
  height = 200,
  now,
  timeZone,
  digits = 1,
  table: shownAsTable,
  axis = true,
  labelRoom = false,
  cursorAt,
  onCursor,
  zeroText,
}: {
  label: string;
  unit: string;
  from: number;
  stepMs: number;
  series: Series[];
  thresholds?: Threshold[];
  gaps?: Gap[];
  markers?: Marker[];
  height?: number;
  now?: number;
  /** For values that belong to days of one zone, such as daily totals in UTC. */
  timeZone?: string;
  digits?: number;
  /** Set when a chart panel carries the title, the key and the table switch (see useTableToggle): the chart draws none. */
  table?: boolean;
  /** False when a chart under this one carries the time axis for both. */
  axis?: boolean;
  /** Keeps the room threshold labels take on the right, so that this chart lines up with one that has them. */
  labelRoom?: boolean;
  /** The time read on a set of charts, when they share one crosshair. */
  cursorAt?: number | null;
  onCursor?: (at: number | null) => void;
  /** Said in place of an empty plot when every value is zero. */
  zeroText?: string;
}) {
  const t = useLT();
  const shown = useDisplayZone();
  const zone = timeZone ?? shown;
  const [ref, w] = useWidth<HTMLDivElement>();
  const [ownCursor, setOwnCursor] = useState<number | null>(null);
  const [ownTable, setTable] = useState(false);
  const table = shownAsTable ?? ownTable;
  const descId = useId();
  const n = Math.max(0, ...series.map((s) => s.values.length));
  const to = from + n * stepMs;
  const long = to - from > 36 * 3_600_000;
  const at = onCursor ? (cursorAt ?? null) : ownCursor;
  const read = at === null ? -1 : Math.round((at - from) / stepMs);
  const cursor = read >= 0 && read < n ? read : null;
  const setCursor = (i: number | null) => (onCursor ?? setOwnCursor)(i === null ? null : from + i * stepMs);
  const aside = w >= 480 && (labelRoom || thresholds.length > 0);
  const pad = { l: 44, r: aside ? 100 : 12, t: 10, b: axis ? 24 : 8 };
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const values = series.flatMap((s) => s.values);
  const nothing = values.every((v) => v === null) ? t("noDataWindow") : zeroText && values.every((v) => !v) ? zeroText : null;
  const vmax = Math.max(1, ...values.map((v) => v ?? 0), ...thresholds.map((x) => x.value * 1.08));
  const ticks = niceTicks(vmax);
  // The axis reaches past the largest value, so no line leaves the plot.
  if (ticks.length > 1 && ticks[ticks.length - 1]! < vmax) ticks.push(ticks[ticks.length - 1]! + ticks[1]! - ticks[0]!);
  const ymax = ticks[ticks.length - 1]! || 1;
  const x = (ms: number) => pad.l + ((ms - from) / Math.max(1, to - from)) * iw;
  const y = (v: number) => pad.t + ih - (v / ymax) * ih;
  const bw = Math.max(1, iw / Math.max(1, n) - (iw / n > 4 ? 1 : 0));
  const timeTicks = useMemo(() => {
    const span = to - from;
    const stepH = [1, 2, 3, 6, 12, 24, 48, 168].find((h) => span / (h * 3_600_000) <= Math.max(2, Math.floor(iw / 90))) ?? 336;
    const s = stepH * 3_600_000;
    return zoneTicks(from, to, s, zone);
  }, [from, to, iw, zone]);
  const fmt = (v: number | null) => (v === null ? t("noData") : `${formatNumber(v, { maximumFractionDigits: digits })} ${unit}`);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left - pad.l) / iw) * n);
    setCursor(i >= 0 && i < n ? i : null);
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 6 : 1;
    if (e.key === "ArrowRight") setCursor(Math.min(n - 1, (cursor ?? n - 1) + step));
    else if (e.key === "ArrowLeft") setCursor(Math.max(0, (cursor ?? n - 1) - step));
    else if (e.key === "Home") setCursor(0);
    else if (e.key === "End") setCursor(n - 1);
    else if (e.key === "Escape") setCursor(null);
    else return;
    e.preventDefault();
  };
  const thresholdLabels = [...thresholds]
    .sort((a, b) => b.value - a.value)
    .reduce<{ th: Threshold; y: number }[]>((out, th) => [...out, { th, y: Math.max(y(th.value) + 4, (out[out.length - 1]?.y ?? -Infinity) + 14) }], []);
  const latest = [...(series[0]?.values ?? [])].reverse().find((v) => v !== null) ?? null;
  const readout = cursor !== null ? `${fmtTime(from + cursor * stepMs, true, zone)} · ${series.map((s) => `${series.length > 1 ? `${s.label} ` : ""}${fmt(s.values[cursor] ?? null)}`).join(" · ")}` : null;

  return (
    <figure className="min-w-0">
      {shownAsTable === undefined && <figcaption className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-fg">{label}</span>
        <span className="flex items-center gap-2">
          {series.length > 1 && <SeriesKey series={series} />}
          <TableButton on={table} onChange={setTable} />
        </span>
      </figcaption>}
      <p id={descId} className="sr-only">
        {t("chartSummary", { from: fmtTime(from, true, zone), to: fmtTime(to, true, zone), latest: latest === null ? t("noData") : fmt(latest) })}
      </p>
      {table ? (
        <div style={{ maxHeight: Math.max(height, 160) }} className="overflow-auto rounded-md">
          <table className="w-full text-sm">
            <caption className="sr-only">{label}</caption>
            <thead className="sticky top-0 bg-surface-2 text-left text-xs text-fg-muted">
              <tr>
                <th scope="col" className="px-3 py-1.5 font-medium">{t("time")}</th>
                {series.map((s) => (
                  <th key={s.id} scope="col" className="px-3 py-1.5 text-right font-medium">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: n }, (_, i) => n - 1 - i).map((i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-3 py-1 tabular-nums text-fg-muted">{fmtTime(from + i * stepMs, true, zone)}</td>
                  {series.map((s) => (
                    <td key={s.id} className="px-3 py-1 text-right tabular-nums">{fmt(s.values[i] ?? null)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative">
          {w > 0 && nothing && <p className="flex min-h-16 items-center text-sm text-fg-muted">{nothing}</p>}
          {w > 0 && !nothing && (
            <svg
              width={w}
              height={height}
              role="slider"
              tabIndex={0}
              aria-label={label}
              aria-describedby={descId}
              aria-valuemin={0}
              aria-valuemax={Math.max(0, n - 1)}
              aria-valuenow={cursor ?? Math.max(0, n - 1)}
              aria-valuetext={readout ?? t("chartHint")}
              onPointerMove={move}
              onPointerLeave={() => setCursor(null)}
              onKeyDown={key}
              onBlur={() => setCursor(null)}
              className="block rounded focus-visible:outline-2 focus-visible:outline-accent"
            >
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={pad.l} x2={pad.l + iw} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
                  <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{formatNumber(v)}</text>
                </g>
              ))}
              {axis && timeTicks.map((v) => (
                <text key={v} x={x(v)} y={height - 6} textAnchor="middle" fontSize={12} fill="var(--c-fg-muted)">{fmtTime(v, long, zone)}</text>
              ))}
              {gaps.map((g) => {
                const a = Math.max(from, Date.parse(g.from));
                const b = Math.min(to, Date.parse(g.to));
                return b > a ? <rect key={g.from} x={x(a)} y={pad.t} width={Math.max(2, x(b) - x(a))} height={ih} fill="url(#lh-gap)" stroke="var(--c-fg-muted)" strokeOpacity={0.3} /> : null;
              })}
              <defs>
                <pattern id="lh-gap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="6" height="6" fill="var(--c-surface-2)" />
                  <line x1="0" y1="0" x2="0" y2="6" stroke="var(--c-fg-subtle)" strokeOpacity="0.35" strokeWidth="2" />
                </pattern>
              </defs>
              {series.map((s) =>
                s.kind === "bar" ? (
                  <g key={s.id}>
                    {s.values.map((v, i) => (v === null || v <= 0 ? null : <rect key={i} x={x(from + i * stepMs)} y={y(v)} width={bw} height={Math.max(0.5, y(0) - y(v))} rx={bw > 6 ? 2 : 0} fill={s.color} />))}
                  </g>
                ) : (
                  <path
                    key={s.id}
                    d={s.values.map((v, i) => (v === null ? "" : `${i === 0 || s.values[i - 1] === null ? "M" : "L"}${(x(from + i * stepMs) + bw / 2).toFixed(1)},${y(v).toFixed(1)}`)).join("")}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                  />
                ),
              )}
              {thresholds.map((th) => (
                <g key={th.label}>
                  <line x1={pad.l} x2={pad.l + iw} y1={y(th.value)} y2={y(th.value)} stroke={th.tone === "bad" ? "var(--c-bad)" : "var(--c-warn)"} strokeDasharray="6 4" />
                  {!aside && (
                    <text x={pad.l + iw - 4} y={y(th.value) < pad.t + 12 ? y(th.value) + 14 : y(th.value) - 4} textAnchor="end" fontSize={12} fill={th.tone === "bad" ? "var(--c-bad)" : "var(--c-warn)"} stroke="var(--c-surface)" strokeWidth={3} paintOrder="stroke">
                      {th.label}
                    </text>
                  )}
                </g>
              ))}
              {aside && thresholdLabels.map((l) => (
                <text key={l.th.label} x={pad.l + iw + 8} y={l.y} fontSize={12} fill={l.th.tone === "bad" ? "var(--c-bad)" : "var(--c-warn)"}>{l.th.label}</text>
              ))}
              {markers.map((m) =>
                m.at >= from && m.at <= to ? (
                  <g key={`${m.at}-${m.label}`}>
                    <title>{m.label}</title>
                    <line x1={x(m.at)} x2={x(m.at)} y1={pad.t} y2={pad.t + ih} stroke="var(--c-accent)" strokeWidth={1.5} />
                    <path d={`M${x(m.at) - 5},${pad.t - 8}h10l-5,8z`} fill="var(--c-accent)" />
                  </g>
                ) : null,
              )}
              {now !== undefined && now < to && <rect x={x(now)} y={pad.t} width={Math.max(0, pad.l + iw - x(now))} height={ih} fill="var(--c-surface-2)" opacity={0.5} />}
              {cursor !== null && <line x1={x(from + cursor * stepMs) + bw / 2} x2={x(from + cursor * stepMs) + bw / 2} y1={pad.t} y2={pad.t + ih} stroke="var(--c-fg-muted)" strokeWidth={1} />}
            </svg>
          )}
          {readout && (
            <div aria-hidden className="pointer-events-none absolute end-2 top-1 rounded-md border border-line bg-surface px-2 py-1 text-xs tabular-nums text-fg shadow-float">
              {readout}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
