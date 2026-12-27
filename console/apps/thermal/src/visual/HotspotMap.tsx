import type { Hotspot } from "../api/schemas";
import { useTT } from "../shared/frame";
import { mw, num, niceTicks, useWidth, when } from "../shared/ui";

const kmOf = (lon0: number, lat0: number, lon: number, lat: number) => ({
  x: (lon - lon0) * 111.32 * Math.cos((lat0 * Math.PI) / 180),
  y: (lat - lat0) * 110.57,
});

/** How far from the summit the map reaches: the hotspots when they crowd near it, otherwise the whole radius. */
function reachKm(radiusKm: number, hotspots: Hotspot[]) {
  const far = Math.max(0, ...hotspots.map((h) => h.distance_km));
  return far > 0 && far * 1.4 < radiusKm ? Math.max(1, far * 1.4) : Math.max(radiusKm * 1.25, far * 1.1);
}

/**
 * Satellite hotspots seen from above around the summit, true to scale: each pixel sized by its radiative power and
 * coloured by age (red within a day, amber older and fading), and the circle that counts as the volcano where it fits.
 */
export function HotspotMap({ volcano, radiusKm, hotspots, now, selected, height = 360 }: {
  volcano: { name: string; lon: number; lat: number };
  radiusKm: number;
  hotspots: Hotspot[];
  now: number;
  selected?: string | null;
  height?: number;
}) {
  const t = useTT();
  const [ref, cw] = useWidth<HTMLDivElement>();
  const W = Math.max(260, cw || 480);
  const H = Math.min(height, W);
  const placed = hotspots.map((h) => ({ h, ...kmOf(volcano.lon, volcano.lat, h.lon, h.lat) }));
  const far = reachKm(radiusKm, hotspots);
  const scale = (Math.min(W, H) / 2 - 18) / far;
  const cx = W / 2, cy = H / 2;
  const sx = (km: number) => cx + km * scale;
  const sy = (km: number) => cy - km * scale;
  const rings = niceTicks(0, far, 3).filter((r) => r > 0 && r < far);
  const maxFrp = Math.max(1, ...hotspots.map((h) => h.frp_mw ?? 0));
  const r = (frp: number | null) => 3 + 9 * Math.sqrt(Math.max(0, frp ?? 0) / maxFrp);
  // Each ring is named at the first bearing where no hotspot, the summit or another name lies under the text.
  const names: { k: number; x: number; y: number }[] = [];
  for (const k of rings) {
    const free = [45, 135, 225, 315, 90, 270].map((deg) => ({ k, x: cx + k * scale * Math.sin((deg * Math.PI) / 180), y: cy - k * scale * Math.cos((deg * Math.PI) / 180) })).find((p) =>
      Math.hypot(p.x - cx, p.y - cy) > 32 &&
      placed.every(({ h, x, y }) => Math.abs(sx(x) - p.x) > r(h.frp_mw) + 24 || Math.abs(sy(y) - p.y) > r(h.frp_mw) + 9) &&
      names.every((o) => Math.abs(o.x - p.x) > 48 || Math.abs(o.y - p.y) > 16));
    if (free) names.push(free);
  }
  const age = (h: Hotspot) => (now - Date.parse(h.acquired_at)) / 3_600_000;
  const inside = hotspots.filter((h) => h.distance_km <= radiusKm).length;
  const newest = hotspots.length ? hotspots.reduce((a, b) => (a.acquired_at > b.acquired_at ? a : b)) : null;
  const label = hotspots.length
    ? t("mapLabel", { volcano: volcano.name, n: hotspots.length, inside, radius: num(radiusKm, 1), peak: mw(Math.max(...hotspots.map((h) => h.frp_mw ?? 0))), last: newest ? when(newest.acquired_at) : "—" })
    : t("mapEmpty", { volcano: volcano.name, radius: num(radiusKm, 1) });
  const bar = niceTicks(0, far / 2, 1)[1] ?? 1;
  const order = [...placed].sort((a, b) => age(b.h) - age(a.h));
  return (
    <div ref={ref} className="min-w-0">
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} width="100%" height={H}>
        <rect x={0} y={0} width={W} height={H} fill="var(--c-surface-2)" rx={8} />
        {rings.map((k) => (
          <circle key={k} cx={cx} cy={cy} r={k * scale} fill="none" stroke="var(--c-line)" />
        ))}
        {names.map((p) => (
          <text key={p.k} x={p.x} y={p.y + 4} textAnchor="middle" fontSize={12} fill="var(--c-fg-muted)" stroke="var(--c-surface-2)" strokeWidth={4} paintOrder="stroke">{num(p.k, 1)} km</text>
        ))}
        {radiusKm < far && <circle cx={cx} cy={cy} r={radiusKm * scale} fill="var(--th-radius)" stroke="var(--th-roi)" strokeWidth={1.5} strokeDasharray="6 4" />}
        <path d={`M${cx},${cy - 9} L${cx + 8},${cy + 6} L${cx - 8},${cy + 6} Z`} fill="var(--c-fg)" />
        {order.map(({ h, x, y }) => {
          const a = age(h);
          const fresh = a <= 24;
          const on = selected === h.id;
          return (
            <circle key={h.id} cx={sx(x)} cy={sy(y)} r={r(h.frp_mw)} fill={fresh ? "var(--th-hot-new)" : "var(--th-hot-old)"} fillOpacity={fresh ? 0.85 : Math.max(0.25, 0.75 - a / 24 / 40)}
              stroke={on ? "var(--c-fg)" : "var(--c-surface)"} strokeWidth={on ? 2.5 : 1}>
              <title>{t("hotspotTitle", { when: when(h.acquired_at), sat: h.satellite, frp: mw(h.frp_mw), km: num(h.distance_km, 1) })}</title>
            </circle>
          );
        })}
        <g transform={`translate(${W - 26}, 26)`} aria-hidden>
          <path d="M0,-12 L5,4 L0,0 L-5,4 Z" fill="var(--c-fg-muted)" />
          <text y={16} textAnchor="middle" fontSize={12} fill="var(--c-fg-muted)">N</text>
        </g>
        <g transform={`translate(12, ${H - 14})`} aria-hidden>
          <line x1={0} x2={bar * scale} y1={0} y2={0} stroke="var(--c-fg-muted)" strokeWidth={2} />
          <text x={bar * scale + 6} y={4} fontSize={12} fill="var(--c-fg-muted)">{num(bar, 1)} km</text>
        </g>
      </svg>
    </div>
  );
}

/** The marks on the map, only those drawn. */
export function MapKey({ volcano, radiusKm, hotspots, now }: { volcano: { name: string }; radiusKm: number; hotspots: Hotspot[]; now: number }) {
  const t = useTT();
  const fresh = hotspots.filter((h) => now - Date.parse(h.acquired_at) <= 24 * 3_600_000).length;
  return (
    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
      <span className="inline-flex items-center gap-1.5"><svg aria-hidden width="12" height="10"><path d="M6,0 L12,10 L0,10 Z" fill="var(--c-fg)" /></svg>{volcano.name}</span>
      {fresh > 0 && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full bg-[var(--th-hot-new)]" />{t("keyNew")}</span>}
      {fresh < hotspots.length && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full bg-[var(--th-hot-old)] opacity-60" />{t("keyOld")}</span>}
      {radiusKm < reachKm(radiusKm, hotspots) && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-full border border-dashed border-[var(--th-roi)]" />{t("keyRadius")}</span>}
      {hotspots.length > 0 && <span>{t("keySize")}</span>}
    </p>
  );
}
