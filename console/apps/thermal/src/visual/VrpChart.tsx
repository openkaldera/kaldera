import type { Vrp } from "../api/schemas";
import { useTT } from "../shared/frame";
import { mw, niceTicks, useWidth, utcDay } from "../shared/ui";

/** Days with a single overpass need no dots: the bar is that overpass. */
const severalPasses = (vrp: Vrp) => vrp.daily.some((d) => d.overpasses > 1);

/** Volcanic radiative power: the day's strongest overpass as a bar, every overpass as a dot, and the warning level. */
export function VrpChart({ vrp, warning, height = 300 }: { vrp: Vrp; warning?: number | null; height?: number }) {
  const t = useTT();
  const [ref, cw] = useWidth<HTMLDivElement>();
  const days = vrp.daily;
  const withHeat = days.filter((d) => d.vrp_max_mw !== null);
  const strongest = withHeat.reduce<(typeof days)[number] | null>((a, b) => (!a || (b.vrp_max_mw ?? 0) > (a.vrp_max_mw ?? 0) ? b : a), null);
  if (!strongest) return <div ref={ref}><p className="text-sm text-fg-muted">{t("vrpEmpty", { days: days.length })}</p></div>;
  const W = Math.max(260, cw || 520);
  const H = height;
  const L = 44, R = warning ? 96 : 8, T = 10, B = 24;
  const peak = Math.max(1, strongest.vrp_max_mw ?? 0);
  // A warning level far above the data would flatten it: it is named at the top edge instead.
  const near = !!warning && warning <= peak * 2;
  const top = (near ? Math.max(peak, warning) : peak) * 1.08;
  const ticks = niceTicks(0, top, 4);
  const t0 = Date.parse(`${days[0]!.day}T00:00:00Z`);
  const t1 = Date.parse(`${days[days.length - 1]!.day}T00:00:00Z`) + 86_400_000;
  const x = (ms: number) => L + ((ms - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const bw = Math.max(1, (W - L - R) / days.length - 1);
  const energy = days.reduce((s, d) => s + d.energy_j, 0);
  const label = t("vrpLabel", { days: days.length, n: withHeat.length, peak: mw(strongest.vrp_max_mw), day: utcDay(strongest.day), gj: Math.round(energy / 1e9) });
  const step = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor((W - L - R) / 80))));
  const ly = near ? Math.min(y(warning) + 4, H - B - 14) : T + 6;
  return (
    <div ref={ref} className="min-w-0">
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} width="100%" height={H}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{v}</text>
          </g>
        ))}
        {days.map((d, i) => {
          const at = Date.parse(`${d.day}T00:00:00Z`);
          return (
            <g key={d.day}>
              {d.vrp_max_mw !== null && <rect x={x(at) + 0.5} y={y(d.vrp_max_mw)} width={bw} height={Math.max(1, H - B - y(d.vrp_max_mw))} fill="var(--th-ramp-4)" rx={1} />}
              {i % step === 0 && <text x={x(at) + bw / 2} y={H - 6} textAnchor={i === 0 ? "start" : "middle"} fontSize={12} fill="var(--c-fg-muted)">{utcDay(d.day)}</text>}
            </g>
          );
        })}
        {severalPasses(vrp) && vrp.overpasses.map((p) => p.vrp_mw !== null && (
          <circle key={`${p.at}-${p.satellite}`} cx={x(Date.parse(p.at))} cy={y(p.vrp_mw)} r={2.5} fill="var(--th-ramp-2)" stroke="var(--c-surface)" strokeWidth={0.8} />
        ))}
        {warning ? (
          <g>
            {near && <line x1={L} x2={W - R} y1={y(warning)} y2={y(warning)} stroke="var(--c-bad)" />}
            <text x={W - R + 6} y={ly} fontSize={12} fill="var(--c-bad)">{near ? t("level_warning") : `${t("level_warning")} ↑`}</text>
            <text x={W - R + 6} y={ly + 14} fontSize={12} fill="var(--c-fg-muted)">{mw(warning, 0)}</text>
          </g>
        ) : null}
      </svg>
    </div>
  );
}

/** What the bars are, and the dots where a day has several overpasses. */
export function VrpKey({ vrp }: { vrp: Vrp }) {
  const t = useTT();
  if (!vrp.daily.some((d) => d.vrp_max_mw !== null)) return null;
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2 rounded-sm bg-[var(--th-ramp-4)]" />{t("keyDayPeak")}</span>
      {severalPasses(vrp) && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-[var(--th-ramp-2)]" />{t("keyOverpass")}</span>}
    </p>
  );
}
