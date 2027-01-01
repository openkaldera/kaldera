import { formatDateTime, formatNumber, useDisplayZone } from "@openkaldera/app-sdk";
import type { GrowthPoint } from "../api";
import { useTT } from "../messages";
import { MILLION } from "../model";
import { day, volumeText, withError } from "../texts";
import { known } from "./Growth";

const W = 640, H = 300, L = 56, R = 16, T = 14, B = 30;

function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((k) => k * p >= raw) ?? 10) * p;
  const first = Math.floor(lo / step + 1e-9);
  return Array.from({ length: Math.ceil(hi / step - 1e-9) - first + 1 }, (_, i) => (first + i) * step);
}

/** The dome's volume at every survey with its error, counted from the reference. */
export function VolumeChart({ points, reference, chosen, onChoose }: { points: GrowthPoint[]; reference: string | null; chosen: string; onChoose: (id: string) => void }) {
  const t = useTT();
  const zone = useDisplayZone();
  const marks = points.flatMap((p) => {
    const c = known(p.since_reference);
    return p.survey === reference ? [{ p, v: 0, pm: 0 }] : c ? [{ p, v: c.volume_m3, pm: c.plus_minus_m3 }] : [];
  });
  if (marks.length < 2) return <p className="text-sm text-fg-muted">{t("oneSurvey")}</p>;
  const times = marks.map((m) => Date.parse(m.p.at));
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const pad = Math.max(3_600_000, (t1 - t0) * 0.04);
  const yt = ticks(Math.min(0, ...marks.map((m) => m.v - m.pm)), Math.max(1000, ...marks.map((m) => m.v + m.pm)));
  const [lo, hi] = [yt[0]!, yt.at(-1)!];
  const x = (ms: number) => L + ((ms - t0 + pad) / (t1 - t0 + 2 * pad)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const millions = hi >= MILLION / 10;
  const years = new Date(t0).getUTCFullYear() !== new Date(t1).getUTCFullYear();
  const xt = [0, 1, 2, 3, 4].map((i) => t0 + ((t1 - t0) * i) / 4);
  const at = marks.map((m, i) => ({ ...m, cx: x(times[i]!), cy: y(m.v) }));
  const end = at.at(-1)!;
  return (
    <div>
      <p className="mb-1 text-xs text-fg-muted">{t(millions ? "axisMillion" : "axisThousand")}</p>
      <svg role="group" aria-label={t("volumeAria", { n: marks.length, from: day(marks[0]!.p.at, zone), to: day(end.p.at, zone), volume: volumeText(t, end.v) })} viewBox={`0 0 ${W} ${H}`} width="100%">
        {yt.map((v) => (
          <g key={v} aria-hidden>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--c-fg-subtle)" : "var(--c-line)"} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{formatNumber(Number((v / (millions ? MILLION : 1000)).toPrecision(6)))}</text>
          </g>
        ))}
        {xt.map((ms, i) => (
          <text key={ms} aria-hidden x={x(ms)} y={H - 8} textAnchor={i === 4 ? "end" : i === 0 ? "start" : "middle"} fontSize={12} fill="var(--c-fg-muted)">
            {formatDateTime(ms, { day: "numeric", month: "short", ...(years ? { year: "2-digit" } : {}), timeZone: zone })}
          </text>
        ))}
        <path aria-hidden d={`M${at.map((m) => `${m.cx.toFixed(1)},${m.cy.toFixed(1)}`).join("L")}`} fill="none" stroke="var(--c-accent)" strokeWidth={2} />
        {at.map((m) => {
          const label = `${day(m.p.at, zone)}: ${m.pm ? withError(t, m.v, m.pm) : t("countedFrom")}`;
          const on = m.p.survey === chosen;
          return (
            <g
              key={m.p.survey} role="button" tabIndex={0} aria-pressed={on} aria-label={label} className="cursor-pointer" onClick={() => onChoose(m.p.survey)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onChoose(m.p.survey); } }}
            >
              <title>{label}</title>
              <circle cx={m.cx} cy={m.cy} r={16} fill="transparent" />
              {m.pm > 0 && <path d={`M${m.cx},${y(m.v - m.pm)}V${y(m.v + m.pm)}M${m.cx - 4},${y(m.v - m.pm)}h8M${m.cx - 4},${y(m.v + m.pm)}h8`} stroke="var(--c-accent)" strokeWidth={1.5} />}
              <circle cx={m.cx} cy={m.cy} r={on ? 7 : 5} fill={on ? "var(--c-accent)" : "var(--c-surface)"} stroke="var(--c-accent)" strokeWidth={2} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
