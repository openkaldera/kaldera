/**
 * Where the period's located events were: an epicentre map and a west–east depth section, dots coloured by
 * type. Kilometres from the summit, or from the events' centre when the volcano has no summit configured;
 * depth below sea level, negative above it.
 */
import { useId } from "react";
import { formatNumber, useT } from "@openkaldera/app-sdk";
import type { Hypocentre } from "../../api/schemas";
import { assessmentMessages } from "../../messages";
import { useWidth } from "../../shared/chart";
import { formatKm } from "../../shared/format";

type Ref = { lat: number; lon: number; elevationKm: number };

export function toKm(h: { latitude: number; longitude: number }, r: Ref): { x: number; y: number } {
  return { x: (h.longitude - r.lon) * 111.32 * Math.cos((r.lat * Math.PI) / 180), y: (h.latitude - r.lat) * 110.57 };
}

export function HypoPlot({ rows, summit, color }: { rows: Hypocentre[]; summit: { lat?: number | null; lon?: number | null; elevation_m?: number | null } | null; color: (code: string) => string }) {
  const t = useT(assessmentMessages);
  if (!rows.length) return <p className="text-sm text-fg-muted">{t("hypoNone")}</p>;
  const hasSummit = summit?.lat != null && summit.lon != null;
  const ref: Ref =
    summit?.lat != null && summit.lon != null
      ? { lat: summit.lat, lon: summit.lon, elevationKm: (summit.elevation_m ?? 0) / 1000 }
      : { lat: rows.reduce((s, r) => s + r.latitude, 0) / rows.length, lon: rows.reduce((s, r) => s + r.longitude, 0) / rows.length, elevationKm: 0 };
  const pts = rows.map((r) => ({ ...r, ...toKm(r, ref) }));
  const half = Math.max(2, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)) + 0.5));
  const top = Math.min(-ref.elevationKm, ...pts.map((p) => p.depth_km)) - 0.3;
  const bottom = Math.max(2, ...pts.map((p) => p.depth_km)) + 0.3;
  const lanes = { points: pts, half, top, bottom, color };
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <figure className="min-w-0">
        <figcaption className="mb-2 text-xs text-fg-muted">{t(hasSummit ? "hypoMapCaption" : "hypoMapCaptionCentre")}{pts.some((p) => p.semi_major_km != null) && ` ${t("hypoMapUncertainty")}`}</figcaption>
        <Epicentres {...lanes} hasSummit={hasSummit} label={t(hasSummit ? "hypoMapLabel" : "hypoMapLabelCentre", { count: rows.length })} />
      </figure>
      <figure className="min-w-0">
        <figcaption className="mb-2 text-xs text-fg-muted">{t("hypoSectionCaption")}{pts.some((p) => p.depth_uncertainty_km != null) && ` ${t("hypoSectionUncertainty")}`}</figcaption>
        <Section {...lanes} summitKm={ref.elevationKm} label={t("hypoSectionLabel")} />
      </figure>
    </div>
  );
}

type Point = Hypocentre & { x: number; y: number };
type PlotProps = { points: Point[]; half: number; top: number; bottom: number; color: (code: string) => string; label: string };

const H = 260;
const M = { l: 28, r: 8, t: 8, b: 20 };

/** Whole kilometres inside the range, about five of them; adding 0 turns -0 into 0. */
function kmTicks(lo: number, hi: number): number[] {
  const step = Math.max(1, Math.ceil((hi - lo) / 5));
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v + 0);
  return out;
}

function Dot({ p, cx, cy, color }: { p: Point; cx: number; cy: number; color: string }) {
  return (
    <circle cx={cx} cy={cy} r={3.5} fill={color} fillOpacity={0.85} className="stroke-surface" strokeWidth={0.75}>
      <title>{`${p.type} · ${formatKm(p.depth_km)}${p.depth_uncertainty_km != null ? ` ± ${formatKm(p.depth_uncertainty_km)}` : ""}`}</title>
    </circle>
  );
}

function Epicentres({ points, half, color, label, hasSummit }: PlotProps & { hasSummit: boolean }) {
  const [ref, W] = useWidth(200, 320);
  const clip = useId();
  const plotW = W - M.l - M.r;
  const plotH = H - M.t - M.b;
  // One scale for both directions, so the wider side of the box shows more ground.
  const scale = Math.min(plotW, plotH) / (2 * half);
  const halfX = plotW / 2 / scale;
  const halfY = plotH / 2 / scale;
  const x = (v: number) => M.l + plotW / 2 + v * scale;
  const y = (v: number) => M.t + plotH / 2 - v * scale;
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={W} height={H} className="block max-w-full">
        <rect x={M.l} y={M.t} width={plotW} height={plotH} className="fill-surface-2" />
        <clipPath id={clip}><rect x={M.l} y={M.t} width={plotW} height={plotH} /></clipPath>
        {kmTicks(-halfX, halfX).map((v) => (
          <g key={`x${v}`}>
            <line x1={x(v)} x2={x(v)} y1={M.t} y2={M.t + plotH} className="stroke-line" />
            <text x={x(v)} y={H - 4} textAnchor="middle" className="fill-fg-muted text-xs tabular-nums">{formatNumber(v)}</text>
          </g>
        ))}
        {kmTicks(-halfY, halfY).map((v) => (
          <g key={`y${v}`}>
            <line x1={M.l} x2={M.l + plotW} y1={y(v)} y2={y(v)} className="stroke-line" />
            <text x={M.l - 6} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-fg-muted text-xs tabular-nums">{formatNumber(v)}</text>
          </g>
        ))}
        {hasSummit && <path d={`M ${x(0)} ${y(0) - 7} l 6 10 h -12 z`} className="fill-none stroke-fg" strokeWidth={1.5} />}
        <g clipPath={`url(#${clip})`}>
          {points.map((p) => p.semi_major_km != null && <circle key={`e${p.id}`} cx={x(p.x)} cy={y(p.y)} r={p.semi_major_km * scale} fill="none" stroke={color(p.type)} strokeOpacity={0.4} />)}
        </g>
        {points.map((p) => <Dot key={p.id} p={p} cx={x(p.x)} cy={y(p.y)} color={color(p.type)} />)}
      </svg>
    </div>
  );
}

function Section({ points, half, top, bottom, summitKm, color, label }: PlotProps & { summitKm: number }) {
  const t = useT(assessmentMessages);
  const [ref, W] = useWidth(200, 320);
  const clip = useId();
  const plotW = W - M.l - M.r;
  const plotH = H - M.t - M.b;
  const x = (v: number) => M.l + ((v + half) / (2 * half)) * plotW;
  const y = (d: number) => M.t + ((Math.max(top, Math.min(bottom, d)) - top) / (bottom - top)) * plotH;
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={W} height={H} className="block max-w-full">
        <rect x={M.l} y={M.t} width={plotW} height={plotH} className="fill-surface-2" />
        <clipPath id={clip}><rect x={M.l} y={M.t} width={plotW} height={plotH} /></clipPath>
        {kmTicks(-half, half).map((v) => (
          <g key={`x${v}`}>
            <line x1={x(v)} x2={x(v)} y1={M.t} y2={M.t + plotH} className="stroke-line" />
            <text x={x(v)} y={H - 4} textAnchor="middle" className="fill-fg-muted text-xs tabular-nums">{formatNumber(v)}</text>
          </g>
        ))}
        {kmTicks(top, bottom).map((v) => (
          <g key={`y${v}`}>
            <line x1={M.l} x2={M.l + plotW} y1={y(v)} y2={y(v)} className="stroke-line" />
            <text x={M.l - 6} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-fg-muted text-xs tabular-nums">{formatNumber(v)}</text>
          </g>
        ))}
        {summitKm > 0 && (
          <>
            <line x1={M.l} x2={M.l + plotW} y1={y(-summitKm)} y2={y(-summitKm)} className="stroke-fg-subtle" strokeDasharray="1 3" />
            <text x={M.l + plotW - 4} y={y(-summitKm) + 13} textAnchor="end" className="fill-fg-muted text-xs">{t("hypoSummit")}</text>
          </>
        )}
        <g clipPath={`url(#${clip})`}>
          {points.map((p) => p.depth_uncertainty_km != null && <line key={`e${p.id}`} x1={x(p.x)} x2={x(p.x)} y1={y(p.depth_km - p.depth_uncertainty_km)} y2={y(p.depth_km + p.depth_uncertainty_km)} stroke={color(p.type)} strokeOpacity={0.5} />)}
        </g>
        {points.map((p) => <Dot key={p.id} p={p} cx={x(p.x)} cy={y(p.depth_km)} color={color(p.type)} />)}
      </svg>
    </div>
  );
}
