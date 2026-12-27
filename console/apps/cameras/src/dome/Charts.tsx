import type { ReactNode } from "react";
import { formatDateTime, formatNumber } from "@openkaldera/i18n";
import { useT, zoneTicks } from "@openkaldera/app-sdk";
import type { CameraDetection, Counts, Profile, Roi } from "./api";
import { domeMessages } from "./messages";
import { ticks, volumeScale } from "./model";
import { useWidth } from "./useWidth";

const M = { l: 92, r: 10, t: 6, b: 6 };
const LANE = 20;
const KIND_CLASS = { rockfall: "text-warn", incandescence: "text-bad" } as const;
const sum = (a: number[] | null) => (a ?? []).reduce((s, v) => s + v, 0);

type Span = { from: number; to: number };

function timeTicks({ from, to }: Span, pw: number) {
  const hours = (to - from) / 3_600_000;
  const step = hours <= 24 ? 4 * 3_600_000 : hours <= 24 * 7 ? 24 * 3_600_000 : 5 * 24 * 3_600_000;
  const out = zoneTicks(from, to, step);
  const every = Math.max(1, Math.ceil((out.length * 72) / pw));
  const fmt = (ms: number) => formatDateTime(ms, hours > 24 ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit" });
  return out.filter((_, i) => i % every === 0).map((v) => ({ v, label: fmt(v) }));
}

const xOf = ({ from, to }: Span, pw: number) => (ms: number) => M.l + ((ms - from) / Math.max(1, to - from)) * pw;

/** One panel of the stack: every panel has the same edges and the same time lines, so they are read down the page. */
function Panel({ title, label, span, height, legend, children }: { title: string; label: string; span: Span; height: number; legend?: ReactNode; children: (p: { x: (ms: number) => number; pw: number }) => ReactNode }) {
  const [ref, w] = useWidth<HTMLDivElement>(560);
  const pw = Math.max(10, w - M.l - M.r);
  const x = xOf(span, pw);
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-xs font-medium text-fg">{title}</h3>
        {legend}
      </div>
      <div ref={ref} className="w-full">
        {w > 0 && (
          <svg width={w} height={height} role="img" aria-label={label} className="block">
            {timeTicks(span, pw).map(({ v }) => <line key={v} x1={x(v)} x2={x(v)} y1={M.t} y2={height - M.b} className="stroke-line" strokeOpacity={0.6} />)}
            {children({ x, pw })}
          </svg>
        )}
      </div>
    </section>
  );
}

function YAxis({ values, y, pw, format }: { values: number[]; y: (v: number) => number; pw: number; format: (v: number) => string }) {
  return (
    <>
      {values.map((v) => (
        <g key={v}>
          <line x1={M.l} x2={M.l + pw} y1={y(v)} y2={y(v)} className={v === 0 ? "stroke-fg-subtle" : "stroke-line"} />
          <text x={M.l - 6} y={y(v) + 4} textAnchor="end" fontSize={12} className="fill-fg-muted">
            {format(v)}
          </text>
        </g>
      ))}
    </>
  );
}

const extent = (vals: number[], zero: boolean) => {
  const lo = Math.min(...vals, zero ? 0 : Infinity);
  const hi = Math.max(...vals, zero ? 0 : -Infinity);
  if (!Number.isFinite(lo)) return [0, 1] as const;
  return hi - lo < 1e-9 ? ([lo - 1, hi + 1] as const) : ([lo, hi] as const);
};

/** One measure of the profiles over time; faint points are poor profiles. */
function ProfileChart({ profiles, span, height, title, label, valueOf, zero, digits }: { profiles: Profile[]; span: Span; height: number; title: string; label: (lo: string, hi: string) => string; valueOf: (p: Profile) => number; zero: boolean; digits: number }) {
  const pts = profiles.map((p) => ({ t: Date.parse(p.time), v: valueOf(p), q: p.quality }));
  const [lo, hi] = extent(pts.map((p) => p.v), zero);
  const y = (v: number) => M.t + 6 + (1 - (v - lo) / (hi - lo)) * (height - M.t - M.b - 12);
  const num = (v: number) => formatNumber(v, { maximumFractionDigits: digits });
  return (
    <Panel title={title} label={label(num(lo), num(hi))} span={span} height={height}>
      {({ x, pw }) => (
        <>
          <YAxis values={ticks(lo, hi, 3)} y={y} pw={pw} format={num} />
          <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("")} fill="none" className="stroke-accent" strokeWidth={2} strokeLinejoin="round" />
          {pts.map((p, i) => (
            <circle key={i} cx={x(p.t)} cy={y(p.v)} r={2.5} className="fill-accent" fillOpacity={0.25 + 0.75 * p.q} />
          ))}
        </>
      )}
    </Panel>
  );
}

export function VolumeChart({ profiles, span }: { profiles: Profile[]; span: Span }) {
  const t = useT(domeMessages);
  const scale = volumeScale(profiles.map((p) => p.volume_change_m3));
  return <ProfileChart profiles={profiles} span={span} height={200} title={t("volumeTitle", { unit: scale.unit })} label={(lo, hi) => t("chartVolume", { n: profiles.length, lo, hi, unit: scale.unit })} valueOf={(p) => p.volume_change_m3 / scale.by} zero digits={scale.by > 1 ? 2 : 0} />;
}

export function HeightChart({ profiles, span }: { profiles: Profile[]; span: Span }) {
  const t = useT(domeMessages);
  return <ProfileChart profiles={profiles} span={span} height={130} title={t("heightTitle")} label={(lo, hi) => t("chartHeight", { n: profiles.length, lo, hi })} valueOf={(p) => p.height_m} zero={false} digits={1} />;
}

/** Hourly pairs: stills with rockfall (the part matched to an event darker) beside the catalogue's rockfall events. */
export function CountsChart({ counts, span }: { counts: Counts; span: Span }) {
  const t = useT(domeMessages);
  const height = 130;
  const seis = counts.seismic;
  const max = Math.max(1, ...counts.rockfall, ...(seis ?? []));
  const bin = counts.bin_s * 1000;
  const y = (v: number) => M.t + (1 - v / max) * (height - M.t - M.b);
  return (
    <Panel title={t("countsTitle")} label={t("countsSummary", { camera: sum(counts.rockfall), seismic: seis ? sum(seis) : "—", hours: counts.t.length })} span={span} height={height} legend={<CountsLegend seismic={seis !== null} />}>
      {({ x, pw }) => {
        const bw = Math.max(1, Math.min(10, ((bin / Math.max(1, span.to - span.from)) * pw - 2) / 2));
        return (
          <>
            <YAxis values={ticks(0, max, 3).filter(Number.isInteger)} y={y} pw={pw} format={formatNumber} />
            {counts.t.map((ms, i) => {
              const cx = x(ms + bin / 2);
              const c = counts.rockfall[i] ?? 0;
              const l = counts.linked[i] ?? 0;
              const s = seis?.[i] ?? 0;
              if (cx < M.l || cx > M.l + pw) return null;
              return (
                <g key={ms}>
                  {c > 0 && <rect x={cx - bw} y={y(c)} width={bw} height={y(0) - y(c)} className="fill-warn" fillOpacity={0.45} />}
                  {l > 0 && <rect x={cx - bw} y={y(l)} width={bw} height={y(0) - y(l)} className="fill-warn" />}
                  {s > 0 && <rect x={cx} y={y(s)} width={bw} height={y(0) - y(s)} className="fill-accent" />}
                </g>
              );
            })}
          </>
        );
      }}
    </Panel>
  );
}

function CountsLegend({ seismic }: { seismic: boolean }) {
  const t = useT(domeMessages);
  const sw = "inline-block size-3 rounded-sm";
  return (
    <ul className="flex flex-wrap gap-x-[var(--d-gap)] gap-y-1 text-xs text-fg-muted">
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden className={`${sw} bg-warn/45`} />
        {t("countsCamera")}
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden className={`${sw} bg-warn`} />
        {t("countsLinked")}
      </li>
      {seismic && (
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className={`${sw} bg-accent`} />
          {t("countsSeismic")}
        </li>
      )}
    </ul>
  );
}

/** Each region a lane with a tick per detection, thicker when it was linked to a seismic event. */
export function DetectionLanes({ detections, rois, span, selected }: { detections: CameraDetection[]; rois: Roi[]; span: Span; selected: string | null }) {
  const t = useT(domeMessages);
  const ids = [...new Set([...rois.map((r) => r.id), ...detections.map((d) => d.roi_id)])];
  if (ids.length === 0) return null;
  const name = (id: string) => rois.find((r) => r.id === id)?.name || id;
  const kind = (id: string) => rois.find((r) => r.id === id)?.kind ?? detections.find((d) => d.roi_id === id)?.kind ?? "rockfall";
  return (
    <Panel title={t("detLanesTitle")} label={t("detLanesAria", { n: detections.length, regions: ids.length })} span={span} height={M.t + ids.length * LANE + M.b}>
      {({ x, pw }) =>
        ids.map((id, i) => {
          const y = M.t + i * LANE;
          return (
            <g key={id} className={KIND_CLASS[kind(id)]} opacity={selected && selected !== id ? 0.35 : 1}>
              <text x={M.l - 6} y={y + 14} textAnchor="end" fontSize={12} className="fill-fg-muted">
                <title>{name(id)}</title>
                {name(id).length > 13 ? `${name(id).slice(0, 12)}…` : name(id)}
              </text>
              <line x1={M.l} x2={M.l + pw} y1={y + LANE / 2} y2={y + LANE / 2} className="stroke-line" />
              {detections.filter((d) => d.roi_id === id).map((d) => {
                const cx = x(Date.parse(d.time));
                return <line key={d.id} x1={cx} x2={cx} y1={y + 3} y2={y + LANE - 3} stroke="currentColor" strokeWidth={d.event_id ? 2.5 : 1.5} strokeOpacity={d.event_id ? 1 : 0.55} />;
              })}
            </g>
          );
        })
      }
    </Panel>
  );
}

export function TimeAxis({ span }: { span: Span }) {
  const [ref, w] = useWidth<HTMLDivElement>(560);
  const pw = Math.max(10, w - M.l - M.r);
  const x = xOf(span, pw);
  return (
    <div ref={ref} aria-hidden className="w-full">
      {w > 0 && (
        <svg width={w} height={16} className="block">
          {timeTicks(span, pw).map(({ v, label }) => (
            <text key={v} x={x(v)} y={12} textAnchor="middle" fontSize={12} className="fill-fg-muted">
              {label}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}
