import { useId, type ReactNode } from "react";
import { formatNumber } from "@openkaldera/app-sdk";
import { compactNumber, tickText, useWidth } from "../chartKit";
import { timeTicks } from "../spectral";
import { extent, gradient, logTicks, median, niceTicks, sequential, surfaceLimits } from "./model";

export type Line = { id: string; label: string; color: string; t: number[]; v: (number | null)[]; lo?: number[]; hi?: number[]; width?: number; dots?: boolean };

const PAD = { l: 44, t: 8 };
/** The room at the right for a threshold's label; the same on every chart, so their time axes line up. */
const LABEL_W = 76;

/**
 * Lines on a time axis (seconds), linear or log, with an optional threshold and a marker at the selected time.
 * Clicking picks the nearest time. The caller gives the summary that names what the chart shows; without data it is
 * all there is. Only the last chart of a stack draws the times.
 */
export function TimeLines({
  label,
  summary,
  lines,
  start,
  end,
  height = 120,
  log = false,
  threshold,
  marker,
  onPick,
  axis = true,
}: {
  label: string;
  summary: string;
  lines: Line[];
  start: number;
  end: number;
  height?: number;
  log?: boolean;
  threshold?: { value: number; label: string } | null;
  marker?: number | null;
  onPick?: (sec: number) => void;
  axis?: boolean;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const width = w || 600;
  const narrow = width < 480;
  const right = width - (narrow ? 8 : LABEL_W);
  const bottom = height - (axis ? 20 : 4);
  const tr = (v: number) => (log ? Math.log10(v) : v);
  const usable = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v) && (!log || v > 0);
  const vals = lines.flatMap((l) => [...l.v, ...(l.lo ?? []), ...(l.hi ?? [])].filter(usable).map(tr));
  if (!vals.length)
    return (
      <figure ref={ref} className="m-0 min-w-0 text-sm text-fg-muted">
        {summary}
      </figure>
    );
  const limit = threshold && usable(threshold.value) ? threshold : null;
  if (limit) vals.push(tr(limit.value));
  let { lo, hi } = extent(vals)!;
  if (!log) lo = Math.min(lo, 0);
  if (hi - lo < 1e-9) hi = lo + 1;
  const pad = (hi - lo) * 0.08;
  hi += pad;
  if (log) lo -= pad;
  const x = (t: number) => PAD.l + ((t - start) / Math.max(1, end - start)) * (right - PAD.l);
  const y = (v: number) => PAD.t + (1 - (tr(v) - lo) / (hi - lo)) * (bottom - PAD.t);
  const { step, ticks } = timeTicks(start, end, Math.max(2, Math.floor(width / 110)));
  const yTicks = log ? logTicks(lo, hi) : niceTicks(lo, hi, 3);
  const path = (l: Line) => {
    // A window that was not located has no row, so a long step is a gap in the track.
    const gap = l.dots ? 3 * (median(l.t.slice(1).map((t, i) => t - l.t[i]!)) ?? Infinity) : Infinity;
    let d = "";
    let last: number | null = null;
    l.t.forEach((t, i) => {
      const v = l.v[i];
      if (!usable(v)) return void (last = null);
      d += `${last !== null && t - last <= gap ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`;
      last = t;
    });
    return d;
  };
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onPick) return;
    const sec = start + ((e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.l) / Math.max(1, right - PAD.l)) * (end - start);
    if (sec >= start && sec <= end) onPick(sec);
  };
  return (
    <figure ref={ref} className="m-0 min-w-0">
      <svg role="img" aria-label={`${label}. ${summary}`} width={width} height={height} className="block max-w-full" onClick={pick} style={onPick ? { cursor: "crosshair" } : undefined}>
        {ticks.map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={PAD.t} y2={bottom} stroke="var(--c-line)" />
        ))}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={right} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
            <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">
              {Math.abs(v) >= 10_000 ? compactNumber(v) : formatNumber(v, { maximumSignificantDigits: 3 })}
            </text>
          </g>
        ))}
        {axis &&
          ticks.map((t) => (
            <text key={t} x={x(t)} y={height - 4} textAnchor="middle" fontSize={12} fill="var(--c-fg-muted)">
              {tickText(t, step, end - start)}
            </text>
          ))}
        {limit && (
          <g>
            <line x1={PAD.l} x2={right} y1={y(limit.value)} y2={y(limit.value)} stroke="var(--c-bad)" strokeDasharray="5 3" />
            <text x={narrow ? right : right + 6} y={y(limit.value) + (narrow ? -4 : 4)} textAnchor={narrow ? "end" : "start"} fontSize={12} fill="var(--c-bad)">
              {limit.label}
            </text>
          </g>
        )}
        {lines.map((l) => (
          <g key={l.id}>
            {l.lo &&
              l.hi &&
              l.t.map((t, i) => {
                const a = l.lo![i];
                const b = l.hi![i];
                return usable(a) && usable(b) ? <line key={i} x1={x(t)} x2={x(t)} y1={y(a)} y2={y(b)} stroke="var(--c-fg-subtle)" strokeOpacity={0.4} /> : null;
              })}
            <path d={path(l)} fill="none" stroke={l.color} strokeWidth={l.width ?? 1.5} strokeLinejoin="round" />
            {l.dots &&
              l.t.map((t, i) => {
                const v = l.v[i];
                return usable(v) ? <circle key={i} cx={x(t)} cy={y(v)} r={2} fill={sequential((t - start) / Math.max(1, end - start))} /> : null;
              })}
          </g>
        ))}
        {marker !== null && marker !== undefined && marker >= start && marker <= end && <line x1={x(marker)} x2={x(marker)} y1={PAD.t} y2={bottom} stroke="var(--c-fg)" strokeWidth={1} strokeDasharray="2 2" />}
      </svg>
    </figure>
  );
}

export function Legend({ items }: { items: { label: string; swatch: ReactNode }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-[var(--d-gap-l)] gap-y-1 text-xs text-fg-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.swatch}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export const lineSwatch = (color: string, width = 2, dash?: string) => (
  <svg aria-hidden width={18} height={8}>
    <line x1={1} x2={17} y1={4} y2={4} stroke={color} strokeWidth={width} strokeDasharray={dash} />
  </svg>
);

export const rampSwatch = (from: string, to: string) => (
  <span className="flex items-center gap-1">
    {from}
    <span aria-hidden className="inline-block h-2.5 w-16 rounded-sm" style={{ background: gradient() }} />
    {to}
  </span>
);

/**
 * The misfit at every node of the grid, lowest (best) brightest, with the stations and the best node; drawn as a
 * square in the grid's own east-north frame.
 */
export function SurfaceMap({
  label,
  summary,
  side,
  misfit,
  best,
  stations,
  halfWidth,
  size,
}: {
  label: string;
  summary: string;
  side: number;
  misfit: (number | null)[];
  best: number | null;
  stations: { code: string; e_m: number; n_m: number }[];
  halfWidth: number;
  size: number;
}) {
  const clip = useId();
  const lim = surfaceLimits(misfit);
  const cell = size / side;
  const px = (e: number) => ((e + halfWidth) / (2 * halfWidth)) * size;
  const py = (n: number) => size - ((n + halfWidth) / (2 * halfWidth)) * size;
  const cells: ReactNode[] = [];
  if (lim)
    for (let r = 0; r < side; r++)
      for (let c = 0; c < side; c++) {
        const v = misfit[r * side + c];
        if (v === null || v === undefined) continue;
        cells.push(<rect key={r * side + c} x={c * cell} y={size - (r + 1) * cell} width={cell + 0.5} height={cell + 0.5} fill={sequential(1 - (v - lim.lo) / (lim.hi - lim.lo))} />);
      }
  const b = best !== null ? { c: best % side, r: Math.floor(best / side) } : null;
  return (
    <svg role="img" aria-label={`${label}. ${summary}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block h-auto max-w-full rounded-md bg-surface-2">
      <defs>
        <clipPath id={clip}>
          <rect width={size} height={size} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        {cells}
        {stations.map((s) => (
          <g key={s.code}>
            <path d={`M${px(s.e_m)},${py(s.n_m) - 6} l5,9 h-10 z`} fill="var(--c-surface)" stroke="var(--c-fg)" strokeWidth={1.25} />
          </g>
        ))}
        <path d={`M${size / 2 - 5},${size / 2} h10 M${size / 2},${size / 2 - 5} v10`} stroke="var(--c-fg)" strokeWidth={1.5} />
        {b && <circle cx={(b.c + 0.5) * cell} cy={size - (b.r + 0.5) * cell} r={6} fill="none" stroke="var(--c-fg)" strokeWidth={2} />}
      </g>
    </svg>
  );
}
