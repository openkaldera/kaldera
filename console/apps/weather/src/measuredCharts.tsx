import { useState, type PointerEvent } from "react";
import { formatNumber } from "@openkaldera/app-sdk";
import type { Hour, Reading } from "./api";
import { clock, PAD, TimeLabels, useTimeAxis } from "./charts";
import { axisTicks, forecastAir, measuredAir, type RainBin } from "./measured";
import { useWT } from "./messages";
import { HOUR } from "./model";
import { useWidth } from "./useWidth";

const TOP = 8;
export const INK = { measured: "var(--c-accent)", gust: "color-mix(in srgb, var(--c-accent) 45%, var(--c-surface))", forecast: "var(--c-fg-muted)" };

type Point = { at: number; v: number };
export type Series = { id: string; label: string; colour: string; dashed?: boolean; /** The longest time a line spans without a point. */ gap: number; points: Point[] };

function path(s: Series, x: (ms: number) => number, y: (v: number) => number) {
  return s.points.map((p, i) => `${i === 0 || p.at - s.points[i - 1]!.at > s.gap ? "M" : "L"}${x(p.at).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
}

function nearest(s: Series, ms: number): Point | null {
  const best = s.points.reduce<Point | null>((b, p) => (!b || Math.abs(p.at - ms) < Math.abs(b.at - ms) ? p : b), null);
  return best && Math.abs(best.at - ms) <= s.gap ? best : null;
}

/** Lines on one axis. The legend reads the time under the pointer, or the newest one. */
export function Lines({ series, from, to, unit, digits, zero, label }: { series: Series[]; from: number; to: number; unit: string; digits: number; zero?: boolean; label: string }) {
  const t = useWT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const axis = useTimeAxis(from, to, width);
  const [hover, setHover] = useState<number | null>(null);
  const shown = series.map((s) => ({ ...s, points: s.points.filter((p) => p.at >= from && p.at <= to) })).filter((s) => s.points.length > 0);
  const values = shown.flatMap((s) => s.points.map((p) => p.v));
  if (values.length === 0) return <div ref={ref}><p className="py-3 text-sm text-fg-muted">{t("noReadings")}</p></div>;
  const ticks = axisTicks(zero ? 0 : Math.min(...values), Math.max(...values));
  const low = ticks[0]!;
  const high = ticks.at(-1)!;
  const H = 150;
  const y = (v: number) => TOP + H - ((v - low) / (high - low)) * H;
  const newest = Math.max(...shown.map((s) => s.points.at(-1)!.at).filter((at) => at <= Date.now()), from);
  const at = hover ?? newest;
  const num = (v: number) => formatNumber(v, { maximumFractionDigits: digits });
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const ms = from + ((e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.l) / axis.iw) * (to - from);
    setHover(ms >= from && ms <= to ? ms : null);
  };
  return (
    <div ref={ref} className="min-w-0">
      <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
        <span className="tabular-nums">{clock(at, axis.zone)}</span>
        {shown.map((s) => {
          const p = nearest(s, at);
          return (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <svg aria-hidden width={18} height={8}><line x1={0} x2={18} y1={4} y2={4} stroke={s.colour} strokeWidth={2} strokeDasharray={s.dashed ? "5 3" : undefined} /></svg>
              {s.label}
              <span className="font-semibold tabular-nums text-fg">{p ? `${num(p.v)} ${unit}` : "—"}</span>
            </span>
          );
        })}
      </div>
      <svg width={width} height={TOP + H + 24} role="img" aria-label={label} className="block touch-pan-y" onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={PAD.l + axis.iw} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{formatNumber(v, { useGrouping: false })}</text>
          </g>
        ))}
        {[...shown].reverse().map((s) => <path key={s.id} d={path(s, axis.x, y)} fill="none" stroke={s.colour} strokeWidth={2} strokeDasharray={s.dashed ? "5 3" : undefined} strokeLinejoin="round" strokeLinecap="round" />)}
        {hover !== null && (
          <g>
            <line x1={axis.x(hover)} x2={axis.x(hover)} y1={TOP} y2={TOP + H} stroke="var(--c-fg-muted)" />
            {shown.map((s) => {
              const p = nearest(s, hover);
              return p && <circle key={s.id} cx={axis.x(p.at)} cy={y(p.v)} r={4} fill={s.colour} stroke="var(--c-surface)" strokeWidth={2} />;
            })}
          </g>
        )}
        <TimeLabels axis={axis} y={TOP + H + 18} />
      </svg>
    </div>
  );
}

/** Two rows of arrows, measured over forecast, that point where the wind blows to. */
export function Directions({ records, hours, elevationM, from, to }: { records: Reading[]; hours: Hour[]; elevationM: number | null; from: number; to: number }) {
  const t = useWT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const axis = useTimeAxis(from, to, width);
  const spanH = (to - from) / HOUR;
  const step = [1, 2, 3, 6, 12].find((h) => axis.iw / (spanH / h) >= 22) ?? 24;
  const times = Array.from({ length: Math.floor(spanH / step) + 1 }, (_, i) => from + i * step * HOUR);
  const byTime = new Map(hours.map((h) => [Date.parse(h.at), h]));
  const rows = [
    { id: "measured", label: t("measured"), colour: INK.measured, toward: (ms: number) => measuredAir(records, ms).toward },
    { id: "forecast", label: t("forecast"), colour: INK.forecast, toward: (ms: number) => { const h = byTime.get(ms); return h ? forecastAir(h, elevationM, null).toward : null; } },
  ].map((r) => ({ ...r, arrows: times.flatMap((ms) => { const toward = r.toward(ms); return toward === null ? [] : [{ ms, toward }]; }) })).filter((r) => r.arrows.length > 0);
  if (rows.length === 0) return <div ref={ref} />;
  return (
    <div ref={ref} className="min-w-0">
      <svg width={width} height={rows.length * 24} role="img" aria-label={t("directionsAria")} className="block overflow-visible">
        {rows.map((r, i) => (
          <g key={r.id}>
            {r.arrows.map((a) => (
              <path key={a.ms} d="M0,7V-6M-3.5,-2.5L0,-7L3.5,-2.5" transform={`translate(${axis.x(a.ms).toFixed(1)},${i * 24 + 12}) rotate(${a.toward.toFixed(0)})`} fill="none" stroke={r.colour} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
            ))}
            <text x={PAD.l + axis.iw + 8} y={i * 24 + 16} fontSize={11} fill="var(--c-fg-muted)">{r.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Measured and forecast rain side by side in each step. */
export function RainPairs({ bins, from, to, stepH, label }: { bins: RainBin[]; from: number; to: number; stepH: number; label: string }) {
  const t = useWT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const axis = useTimeAxis(from, to, width);
  const most = Math.max(0, ...bins.flatMap((b) => [b.measured ?? 0, b.forecast ?? 0]));
  const none = bins.every((b) => b.measured === null);
  if (none || most === 0) return <div ref={ref}><p className="py-3 text-sm text-fg-muted">{t(none ? "noReadings" : "rainNeither")}</p></div>;
  const max = [2, 5, 10, 20, 50, 100, 200].find((v) => v >= most) ?? most;
  const H = 110;
  const y = (mm: number) => TOP + H - (mm / max) * H;
  const slot = axis.iw / ((to - from) / (stepH * HOUR));
  const bar = Math.max(1, slot / 2 - 1.5);
  const mm = (v: number | null) => (v === null ? "—" : formatNumber(v, { maximumFractionDigits: 1 }));
  return (
    <div ref={ref} className="min-w-0">
      <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
        {(["measured", "forecast"] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: INK[k] }} />{t(k)}</span>
        ))}
      </div>
      <svg width={width} height={TOP + H + 24} role="img" aria-label={label} className="block">
        {[0, max / 2, max].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={PAD.l + axis.iw} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{formatNumber(v)}</text>
          </g>
        ))}
        {bins.map((b) => (
          <g key={b.from}>
            {(["measured", "forecast"] as const).map((k, i) => {
              const v = b[k];
              return v ? <rect key={k} x={axis.x(b.from) + 1 + i * (bar + 1)} y={y(v)} width={bar} height={y(0) - y(v)} rx={bar > 6 ? 2 : 0} fill={INK[k]} /> : null;
            })}
            <rect x={axis.x(b.from)} y={TOP} width={slot} height={H} fill="transparent">
              <title>{t("rainPair", { time: clock(b.from, axis.zone), measured: mm(b.measured), forecast: mm(b.forecast) })}</title>
            </rect>
          </g>
        ))}
        <TimeLabels axis={axis} y={TOP + H + 18} />
      </svg>
    </div>
  );
}
