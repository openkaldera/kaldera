import type { Traverse } from "../api/schemas";
import { useGT } from "../shared/frame";
import { bearingText, columnColor, niceTicks, num } from "../shared/ui";

/** A traverse drawn from above: the road under the plume coloured by the column measured, the summit and the plume's direction; below, the column along the way. The two share `height`. */
export function TraversePath({ traverse, summit, width, height = 448 }: { traverse: Traverse; summit: { lon: number; lat: number; name: string }; width: number; height?: number }) {
  const t = useGT();
  const pts = traverse.points ?? [];
  const k = Math.cos((summit.lat * Math.PI) / 180);
  const xy = pts.map((p) => ({ x: (p.lon - summit.lon) * 111.32 * k, y: (p.lat - summit.lat) * 110.57, c: p.column_ppmm }));
  const H = Math.max(160, Math.round((height - 12) * 0.5));
  const a = (traverse.plume_direction_deg * Math.PI) / 180;
  const reach = Math.max(1, ...xy.map((p) => Math.hypot(p.x, p.y)));
  const end = { x: Math.sin(a) * reach, y: Math.cos(a) * reach };
  // The map frames the summit, the road and the plume, true to scale.
  const xs = [0, end.x, ...xy.map((p) => p.x)], ys = [0, end.y, ...xy.map((p) => p.y)];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const s = Math.min((width - 120) / Math.max(0.5, x1 - x0), (H - 56) / Math.max(0.5, y1 - y0));
  const sx = (x: number) => width / 2 + (x - (x0 + x1) / 2) * s;
  const sy = (y: number) => H / 2 - (y - (y0 + y1) / 2) * s;
  const bar = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20].find((m) => m * s > 50) ?? 20;
  const peak = Math.max(1, ...xy.map((p) => p.c));
  const dist: number[] = [0];
  for (let i = 1; i < xy.length; i++) dist.push(dist[i - 1]! + Math.hypot(xy[i]!.x - xy[i - 1]!.x, xy[i]!.y - xy[i - 1]!.y));
  const total = dist[dist.length - 1]!;
  const PH = Math.max(130, height - 12 - H);
  const pad = { l: 48, r: 12, t: 26, b: 24 };
  const floor = Math.min(0, ...xy.map((p) => p.c));
  const ticks = niceTicks(0, peak, PH < 180 ? 2 : 4);
  const top = Math.max(peak, ticks[ticks.length - 1] ?? peak);
  const px = (d: number) => pad.l + (d / Math.max(0.01, total)) * (width - pad.l - pad.r);
  const py = (v: number) => pad.t + (1 - (v - floor) / (top - floor)) * (PH - pad.t - pad.b);
  const kms = niceTicks(0, total, width < 500 ? 3 : 6).filter((v) => v <= total);
  return (
    <div className="flex flex-col gap-3">
      <svg viewBox={`0 0 ${width} ${H}`} role="img" className="block w-full rounded-lg bg-surface-2"
        aria-label={t("traverseLabel", { flux: num(traverse.flux_t_d), km: num(traverse.length_km, 1), dir: bearingText(traverse.plume_direction_deg) })}>
        <line x1={sx(0)} y1={sy(0)} x2={sx(end.x)} y2={sy(end.y)} stroke="var(--gs-plume-edge)" strokeWidth={14} opacity={0.25} strokeLinecap="round" />
        <line x1={sx(0)} y1={sy(0)} x2={sx(end.x)} y2={sy(end.y)} stroke="var(--gs-plume-edge)" strokeWidth={2} strokeDasharray="5 4" />
        {xy.slice(1).map((p, i) => (
          <line key={i} x1={sx(xy[i]!.x)} y1={sy(xy[i]!.y)} x2={sx(p.x)} y2={sy(p.y)} stroke={columnColor((p.c + xy[i]!.c) / 2, peak)} strokeWidth={6} strokeLinecap="round" />
        ))}
        <g transform={`translate(${sx(0)},${sy(0)})`}>
          <path d="M-12,7 L-4,-7 L4,-7 L12,7 Z" fill="var(--gs-ground)" stroke="var(--c-fg-muted)" />
          <text y={end.y > 0 ? 22 : -13} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--c-fg)" paintOrder="stroke" stroke="var(--c-surface-2)" strokeWidth={4}>{summit.name}</text>
        </g>
        <g aria-hidden transform={`translate(14,${H - 14})`}>
          <line x1={0} x2={bar * s} y1={0} y2={0} stroke="var(--c-fg-muted)" strokeWidth={2} />
          <text x={bar * s + 6} y={4} fontSize={12} fill="var(--c-fg-muted)">{t("km", { v: num(bar, 1) })}</text>
        </g>
        <g aria-hidden transform={`translate(${width - 20},24)`}>
          <path d="M0,-12 L5,4 L0,0 L-5,4 Z" fill="var(--c-fg-muted)" />
          <text y={17} textAnchor="middle" fontSize={12} fill="var(--c-fg-muted)">N</text>
        </g>
      </svg>
      <svg viewBox={`0 0 ${width} ${PH}`} role="img" className="block w-full" aria-label={t("traverseProfile", { peak: num(peak) })}>
        <text x={pad.l} y={14} fontSize={12} fontWeight={600} fill="var(--c-fg)">{t("traverseProfileTitle")}</text>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={py(v)} y2={py(v)} stroke="var(--c-line)" />
            <text x={pad.l - 6} y={py(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-subtle)">{num(v)}</text>
          </g>
        ))}
        <path d={xy.map((p, i) => `${i ? "L" : "M"}${px(dist[i]!)},${py(p.c)}`).join(" ")} fill="none" stroke="var(--gs-so2)" strokeWidth={2} />
        {kms.map((v) => (
          <text key={v} x={px(v)} y={PH - 6} textAnchor="middle" fontSize={12} fill="var(--c-fg-subtle)">{t("km", { v: num(v, 1) })}</text>
        ))}
      </svg>
    </div>
  );
}
