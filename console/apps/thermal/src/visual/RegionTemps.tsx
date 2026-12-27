import { FRAME_ROI, type Camera, type Roi } from "../api/schemas";
import { useTT, type TT } from "../shared/frame";
import { clock, degC, metricOf, niceTicks, roiName, spread, timeTicks, useWidth } from "../shared/ui";

const DAY = 86_400_000;
const NAMED = 5;
const LINE = 30;

type Line = { key: string; name: string; roi: Roi; pts: [number, number][]; now: number; color: string };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The hottest regions first, in colour; a camera's name is added where several cameras are drawn. */
function linesOf(t: TT, cameras: Camera[], from: number, to: number): Line[] {
  const all = cameras.flatMap((c) => c.rois.map((roi) => ({ c, roi })));
  const regions = all.filter((x) => x.roi.id !== FRAME_ROI);
  return (regions.length ? regions : all)
    .map(({ c, roi }) => {
      const pts = roi.spark.map(([iso, v]): [number, number] => [Date.parse(iso), v]).filter(([ms]) => ms >= from && ms <= to);
      return { key: `${c.sid}-${roi.id}`, name: cameras.length > 1 ? `${roiName(t, roi)}, ${c.label}` : roiName(t, roi), roi, pts, now: roi.latest ? metricOf(roi.latest, roi.metric) : (pts[pts.length - 1]?.[1] ?? 0) };
    })
    .filter((l) => l.pts.length > 0)
    .sort((a, b) => b.now - a.now)
    .map((l, i) => ({ ...l, color: i < NAMED ? `var(--th-series-${i + 1})` : "var(--c-fg-subtle)" }));
}

/** Every region's temperature over the last day on one axis, named with its latest value at the end of its line. */
export function RegionTemps({ cameras, now, height = 320 }: { cameras: Camera[]; now: number; height?: number }) {
  const t = useTT();
  const [ref, cw] = useWidth<HTMLDivElement>();
  const from = now - DAY;
  const lines = linesOf(t, cameras, from, now);
  if (lines.length === 0) return <div ref={ref}><p className="text-sm text-fg-muted">{t("noReadings24h")}</p></div>;
  const named = lines.slice(0, NAMED);
  const W = Math.max(280, cw || 640);
  const H = height;
  const wide = W >= 520;
  const chars = wide ? 24 : 10;
  const limits = [...new Set(named.flatMap((l) => (l.roi.threshold_c === null ? [] : [l.roi.threshold_c])))];
  const labels = [
    ...named.map((l) => ({ key: l.key, v: l.pts[l.pts.length - 1]![1], color: l.color, name: clip(l.name, chars), value: degC(l.now), rule: false })),
    ...limits.map((v) => ({ key: `limit-${v}`, v, color: "var(--c-bad)", name: t("keyThreshold"), value: degC(v), rule: true })),
  ];
  const L = 44, T = 10, B = 24;
  const R = 16 + Math.max(...labels.map((l) => Math.max(l.name.length, l.value.length))) * 6.8;
  const vals = [...lines.flatMap((l) => l.pts.map((p) => p[1])), ...limits];
  const lo0 = Math.min(...vals), hi0 = Math.max(...vals);
  const pad = Math.max(2, (hi0 - lo0) * 0.06);
  const lo = lo0 - pad, hi = hi0 + pad;
  const x = (ms: number) => L + ((ms - from) / DAY) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = (pts: [number, number][]) => {
    const steps = pts.slice(1).map((p, i) => p[0] - pts[i]![0]).sort((a, b) => a - b);
    const gap = (steps[Math.floor(steps.length / 2)] ?? 0) * 3;
    return pts.map((p, i) => `${i === 0 || p[0] - pts[i - 1]![0] > gap ? "M" : "L"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  };
  const at = spread(labels.map((l) => y(l.v)), LINE, H - B - 14);
  return (
    <div ref={ref} className="min-w-0">
      <svg role="img" aria-label={t("temps24hLabel", { list: lines.map((l) => `${l.name} ${degC(l.now)}`).join(", ") })} viewBox={`0 0 ${W} ${H}`} width="100%" height={H}>
        {niceTicks(lo, hi, 5).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{v}</text>
          </g>
        ))}
        {timeTicks(from, now, wide ? 8 : 4).map((ms) => (
          <text key={ms} x={x(ms)} y={H - 6} textAnchor="middle" fontSize={12} fill="var(--c-fg-muted)">{clock(new Date(ms).toISOString())}</text>
        ))}
        {limits.map((v) => <line key={v} x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--c-bad)" />)}
        {[...lines].reverse().map((l) => (
          <path key={l.key} d={path(l.pts)} fill="none" stroke={l.color} strokeWidth={lines.indexOf(l) < NAMED ? 2 : 1} strokeLinejoin="round" strokeLinecap="round"><title>{l.name}</title></path>
        ))}
        {labels.map((l, i) => (
          <g key={l.key}>
            <line x1={W - R + 1} x2={W - R + 7} y1={y(l.v)} y2={at[i]!} stroke={l.color} strokeWidth={l.rule ? 1 : 2} />
            <text x={W - R + 11} y={at[i]! + 4} fontSize={12} fill={l.rule ? "var(--c-bad)" : "var(--c-fg)"}>{l.name}</text>
            <text x={W - R + 11} y={at[i]! + 17} fontSize={12} fontWeight={l.rule ? 400 : 600} fill={l.rule ? "var(--c-fg-muted)" : "var(--c-fg)"}>{l.value}</text>
          </g>
        ))}
      </svg>
      {lines.length > NAMED && <p className="mt-1 text-xs text-fg-muted">{t("otherRegions", { n: lines.length - NAMED })}</p>}
    </div>
  );
}
