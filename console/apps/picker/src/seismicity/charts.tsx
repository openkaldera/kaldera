/** Seismicity charts as SVG: each is one image named by a sentence, its numbers in the table or legend beside it. */
import { useEffect, useRef, useState } from "react";
import { formatNumber } from "@openkaldera/app-sdk";
import { localParts } from "../shared/time";

export function useWidth(min = 280): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((e) => {
      const width = Math.floor(e[0]?.contentRect.width ?? 0);
      if (width > 0) setW(Math.max(min, width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, w];
}

export type BinSeries = { key: string; label: string; color: string; values: number[] };

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Axis labels for bin starts: dates for daily bins, hours (with the date at midnight) for hourly bins. */
export function binLabel(t: number, bin: "day" | "hour", tz: string): string {
  const p = localParts(t, tz);
  if (bin === "day") return `${pad2(p.d)}/${pad2(p.mo)}`;
  return p.h === 0 ? `${pad2(p.d)}/${pad2(p.mo)}` : `${pad2(p.h)}:00`;
}

function labelEvery(n: number, width: number, px = 56): number {
  return Math.max(1, Math.ceil((n * px) / Math.max(1, width)));
}

export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Stacked bars of counts per bin, coloured by type. */
export function StackedBars({ label, bins, series, bin, tz, height = 150 }: { label: string; bins: number[]; series: BinSeries[]; bin: "day" | "hour"; tz: string; height?: number }) {
  const [ref, W] = useWidth();
  const left = 30;
  const bottom = 20;
  const n = Math.max(1, bins.length);
  const totals = bins.map((_, i) => series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const plotW = W - left - 4;
  const bw = plotW / n;
  const h = height - bottom - 6;
  const every = labelEvery(n, plotW);
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={W} height={height} className="block overflow-visible">
        {[0, 0.5, 1].filter((f) => Number.isInteger(max * f)).map((f) => (
          <g key={f}>
            <line x1={left} x2={W - 4} y1={6 + h * (1 - f)} y2={6 + h * (1 - f)} className="stroke-line" strokeWidth={1} />
            <text x={left - 6} y={6 + h * (1 - f)} textAnchor="end" dominantBaseline="middle" className="fill-fg-subtle text-xs tabular-nums">{formatNumber(max * f)}</text>
          </g>
        ))}
        {bins.map((b, i) => {
          let y = 6 + h;
          return (
            <g key={b}>
              {series.map((s) => {
                const v = s.values[i] ?? 0;
                if (!v) return null;
                const bh = (v / max) * h;
                y -= bh;
                return <rect key={s.key} x={left + i * bw + bw * 0.1} y={y} width={Math.max(1, bw * 0.8)} height={bh} fill={s.color}><title>{`${binLabel(b, bin, tz)} · ${s.label}: ${v}`}</title></rect>;
              })}
              {i % every === 0 && (
                <text x={left + i * bw + bw / 2} y={height - 4} textAnchor="middle" className="fill-fg-muted text-xs">{binLabel(b, bin, tz)}</text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const AXIS_H = 18;

/** The room beside every plot of the page, so that a day is at the same place in each. */
const gutters = (width: number) => (width < 480 ? { left: 100, right: 36 } : { left: 128, right: 52 });

/** The time axis under the last of a stack of charts, with the zone the bins are cut in. */
function BinAxis({ bins, bin, tz, zone, width }: { bins: number[]; bin: "day" | "hour"; tz: string; zone: string; width: number }) {
  const { left, right } = gutters(width);
  const plotW = width - left - right;
  const bw = plotW / Math.max(1, bins.length);
  const every = labelEvery(bins.length, plotW);
  return (
    <svg aria-hidden width={width} height={AXIS_H} className="block">
      <text x={0} y={13} className="fill-fg-muted text-xs">{zone}</text>
      {bins.map((b, i) =>
        i % every === 0 ? (
          <text key={b} x={left + i * bw + bw / 2} y={13} textAnchor="middle" className="fill-fg-muted text-xs tabular-nums">{binLabel(b, bin, tz)}</text>
        ) : null,
      )}
    </svg>
  );
}

type Bins = { bins: number[]; bin: "day" | "hour"; tz: string; /** The zone's name, when this chart carries the time axis. */ axis?: string };

/** Counts per type: one row per type, each on its own scale with its maximum as the only tick, and its total at the end. */
export function SmallMultiples({ bins, series, bin, tz, axis, height, minRow, describe, totalLabel }: Bins & { series: BinSeries[]; height: number; minRow: number; describe: (s: BinSeries, total: number, max: number) => string; totalLabel: string }) {
  const [ref, W] = useWidth();
  const { left, right } = gutters(W);
  const bw = (W - left - right) / Math.max(1, bins.length);
  const gap = bw > 4 ? 1 : 0;
  const rowHeight = Math.max(minRow, Math.floor((height - AXIS_H * (axis ? 2 : 1)) / Math.max(1, series.length)));
  const h = rowHeight - 8;
  return (
    <div ref={ref} className="w-full">
      <svg aria-hidden width={W} height={AXIS_H} className="block">
        <text x={W} y={13} textAnchor="end" className="fill-fg-muted text-xs">{totalLabel}</text>
      </svg>
      {series.map((s) => {
        const total = s.values.reduce((a, b) => a + b, 0);
        const max = Math.max(1, ...s.values);
        return (
          <svg key={s.key} role="img" aria-label={describe(s, total, max)} width={W} height={rowHeight} className="block">
            <rect x={0} y={rowHeight / 2 - 5} width={10} height={10} rx={2} fill={s.color} />
            <text x={16} y={rowHeight / 2} dominantBaseline="middle" className="fill-fg text-xs font-semibold">{s.key}<title>{s.label}</title></text>
            <line x1={left} x2={W - right} y1={4} y2={4} className="stroke-line" strokeWidth={1} />
            <line x1={left} x2={W - right} y1={4 + h} y2={4 + h} className="stroke-control" strokeOpacity={0.4} strokeWidth={1} />
            <text x={left - 6} y={9} textAnchor="end" className="fill-fg-muted text-xs tabular-nums">{formatNumber(max)}</text>
            {s.values.map((v, i) =>
              v > 0 ? (
                <rect key={i} x={left + i * bw + gap} y={4 + h * (1 - v / max)} width={Math.max(1, bw - 2 * gap)} height={(h * v) / max} fill={s.color}>
                  <title>{`${binLabel(bins[i]!, bin, tz)} · ${s.key}: ${v}`}</title>
                </rect>
              ) : null,
            )}
            <text x={W} y={rowHeight / 2} dominantBaseline="middle" textAnchor="end" className="fill-fg text-xs font-semibold tabular-nums">{formatNumber(total)}</text>
          </svg>
        );
      })}
      {axis && <BinAxis bins={bins} bin={bin} tz={tz} zone={axis} width={W} />}
    </div>
  );
}

/** One value per bin in MJ, as bars or, for a running total, as a line. */
export function EnergyChart({ label, bins, bin, tz, axis, values, kind, color, unit, height }: Bins & { label: string; values: number[]; kind: "bars" | "line"; color: string; unit: string; height: number }) {
  const [ref, W] = useWidth();
  const { left, right } = gutters(W);
  const top = 8;
  const plotW = W - left - right;
  const bw = plotW / Math.max(1, bins.length);
  const gap = bw > 4 ? 1 : 0;
  const plotH = Math.max(40, height - (axis ? AXIS_H : 0));
  const h = plotH - top - 4;
  const max = niceMax(Math.max(0, ...values));
  const y = (v: number) => top + h * (1 - v / max);
  const path = values.map((v, i) => `${i ? "L" : "M"}${(left + (i + 0.5) * bw).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const text = (v: number, i: number) => `${binLabel(bins[i]!, bin, tz)}: ${formatNumber(v, { maximumFractionDigits: 2 })} ${unit}`;
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={W} height={plotH} className="block">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={left} x2={W - right} y1={y(max * f)} y2={y(max * f)} className="stroke-line" strokeWidth={1} />
            <text x={left - 6} y={y(max * f)} textAnchor="end" dominantBaseline="middle" className="fill-fg-muted text-xs tabular-nums">{formatNumber(max * f, { notation: "compact", maximumFractionDigits: 2 })}</text>
          </g>
        ))}
        {kind === "line" && <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />}
        {values.map((v, i) =>
          kind === "line" ? (
            <rect key={i} x={left + i * bw} y={top} width={bw} height={h} fill="transparent"><title>{text(v, i)}</title></rect>
          ) : v > 0 ? (
            <rect key={i} x={left + i * bw + gap} y={y(v)} width={Math.max(1, bw - 2 * gap)} height={(h * v) / max} fill={color}><title>{text(v, i)}</title></rect>
          ) : null,
        )}
      </svg>
      {axis && <BinAxis bins={bins} bin={bin} tz={tz} zone={axis} width={W} />}
    </div>
  );
}
