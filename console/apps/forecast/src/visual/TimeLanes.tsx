import type { ReactNode } from "react";
import { digitsFor, niceTicks, num, tickLabel, timeTicks, useWidth } from "../shared/frame";

export type Lane = {
  id: string;
  /** The quantity with its unit. */
  title: ReactNode;
  /** Beside the title: the series drawn, when there is more than one. */
  legend?: ReactNode;
  height: number;
  /** Draws the lane: x maps seconds since the epoch to pixels, w and h are the plot's size. */
  draw: (x: (t: number) => number, w: number, h: number) => ReactNode;
  aria: string;
};

/** Left of every plot, for the values of its axis. */
const GUTTER = 48;
/** A lane's title line. */
const HEAD = 24;
const AXIS = 20;
/** Lanes this low hold one line of text or one band and keep their height. */
const LOW_LANE = 44;

/** What the titles of n lanes and the time axis take besides the lanes themselves. */
export const lanesFrame = (n: number) => n * HEAD + AXIS;

/** The same lanes sharing `height` in proportion to their own heights, titles and time axis included. */
export function fitLanes(lanes: Lane[], height: number): Lane[] {
  const fixed = lanes.filter((l) => l.height <= LOW_LANE).reduce((a, l) => a + l.height, 0);
  const rest = lanes.reduce((a, l) => a + l.height, 0) - fixed;
  const k = rest > 0 ? (height - lanesFrame(lanes.length) - fixed) / rest : 1;
  return lanes.map((l) => (l.height <= LOW_LANE ? l : { ...l, height: Math.max(LOW_LANE, Math.floor(l.height * k)) }));
}

/** Lanes that share one time axis (in `zone`, else the display zone), stacked, each under its title. `right` keeps
 * room for labels at the end of a line. */
export function TimeLanes({ t0, t1, lanes, right = 8, zone }: { zone?: string; t0: number; t1: number; lanes: Lane[]; right?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = Math.max(160, width - GUTTER - right);
  const x = (t: number) => ((t - t0) / Math.max(t1 - t0, 1)) * w;
  const ticks = timeTicks(t0, t1, Math.max(2, Math.floor(w / 110)), zone);
  return (
    <div ref={ref} className="flex min-w-0 flex-col overflow-x-clip">
      {lanes.map((l) => (
        <div key={l.id}>
          <div style={{ minHeight: HEAD }} className="flex flex-wrap items-center gap-x-[var(--d-gap)] text-xs text-fg-muted">
            <span className="min-w-0 font-medium text-fg">{l.title}</span>
            {l.legend}
          </div>
          <svg width={GUTTER + w + right} height={l.height} role="img" aria-label={l.aria} className="block overflow-visible">
            <g transform={`translate(${GUTTER},0)`}>
              {ticks.map((v) => (
                <line key={v} x1={x(v)} x2={x(v)} y1={0} y2={l.height} stroke="var(--c-line)" strokeWidth={0.5} />
              ))}
              {l.draw(x, w, l.height)}
            </g>
          </svg>
        </div>
      ))}
      <svg width={GUTTER + w + right} height={AXIS} aria-hidden className="block overflow-visible">
        {ticks.map((v) => (
          <text key={v} x={GUTTER + Math.max(0, Math.min(w - 16, x(v)))} y={15} fontSize={12} textAnchor="middle" fill="var(--c-fg-muted)">
            {tickLabel(v, t1 - t0, zone)}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** Coloured names of the series in a lane. */
export function LaneLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </span>
  );
}

/** A y scale over [lo, hi] with round ticks, leaving pad pixels at the top and bottom. */
export function yScale(values: (number | null | undefined)[], h: number, opts: { pad?: number; zero?: boolean } = {}) {
  const pad = opts.pad ?? 8;
  const fin = values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  let lo = fin.length ? Math.min(...fin) : 0;
  let hi = fin.length ? Math.max(...fin) : 1;
  if (opts.zero) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  if (!(hi > lo)) {
    hi = lo + (Math.abs(lo) || 1);
    lo = lo - (opts.zero ? 0 : Math.abs(lo) * 0.1);
  }
  let ticks = niceTicks(lo, hi, h > 80 ? 3 : 2);
  // Labels need 16 px each.
  while (ticks.length > 3 && (h - 2 * pad) / (ticks.length - 1) < 16) ticks = ticks.filter((_, i) => (ticks.length - 1 - i) % 2 === 0);
  const y0 = Math.min(ticks[0] ?? lo, lo);
  const y1 = Math.max(ticks.at(-1) ?? hi, hi);
  const y = (v: number) => pad + (1 - (v - y0) / (y1 - y0 || 1)) * (h - 2 * pad);
  return { y, ticks: ticks.filter((v) => v >= y0 && v <= y1), y0, y1 };
}

/** Horizontal grid lines with their values left of the plot. */
export function YTicks({ ticks, y, w }: { ticks: number[]; y: (v: number) => number; w: number }) {
  const d = digitsFor(ticks);
  return (
    <g aria-hidden>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={0} x2={w} y1={y(v)} y2={y(v)} stroke="var(--c-line)" strokeWidth={0.5} />
          <text x={-6} y={y(v) + 4} fontSize={12} textAnchor="end" fill="var(--c-fg-muted)">
            {num(v, d)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** A polyline over (t, v), broken where a value is missing. */
export function linePath(ts: number[], vs: (number | null | undefined)[], x: (t: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  for (let i = 0; i < ts.length; i++) {
    const v = vs[i];
    if (v === null || v === undefined || !Number.isFinite(v)) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${x(ts[i]!).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  }
  return d;
}

/** A band between lo and hi over t. */
export function bandPath(ts: number[], lo: number[], hi: number[], x: (t: number) => number, y: (v: number) => number): string {
  if (ts.length < 2) return "";
  let top = "";
  let bot = "";
  for (let i = 0; i < ts.length; i++) top += `${i ? "L" : "M"}${x(ts[i]!).toFixed(1)},${y(hi[i]!).toFixed(1)}`;
  for (let i = ts.length - 1; i >= 0; i--) bot += `L${x(ts[i]!).toFixed(1)},${y(lo[i]!).toFixed(1)}`;
  return `${top}${bot}Z`;
}
