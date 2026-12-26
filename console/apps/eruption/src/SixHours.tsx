import type { CSSProperties, ReactNode } from "react";
import { formatNumber } from "@openkaldera/app-sdk";
import type { Series } from "@openkaldera/sdk";
import { Panel } from "@openkaldera/ui";
import type { PartState, Seismicity } from "./api";
import { HOUR, trend, type Plume } from "./model";
import { useET, type Clock } from "./shared";

const W = 1000;
/** The names of what happened stand in rows above the lanes; two closer than this share of the width take two rows. */
const CLOSE = 0.3;
/** The least the earthquake lane reaches up to, so one or two in an hour do not fill it. */
const QUIET_HOUR = 10;
const ROW = 20;
const LABEL = "w-32 shrink-0 lg:w-44";
export type Mark = { at: number; label: string; tone: "bad" | "warn"; dashed: boolean };

export function SixHours({ from, to, marks, rsam, quakes, plume, clock }: {
  from: number;
  to: number;
  marks: Mark[];
  rsam: { station: string | null; series: Series | null | undefined; state: PartState };
  quakes: { data: Seismicity | undefined; state: PartState };
  plume: { points: Plume[]; state: PartState };
  clock: Clock;
}) {
  const t = useET();
  const x = (ms: number) => ((ms - from) / (to - from)) * W;
  const shown = marks.filter((m) => m.at >= from && m.at <= to);
  const num = (v: number) => formatNumber(v, { maximumFractionDigits: 0 });

  const rs = (rsam.series?.points ?? []).map((p) => ({ t: Date.parse(p.t), v: (p.min + p.max) / 2 })).filter((p) => p.t >= from && p.t <= to);
  const rsMax = Math.max(1, ...rs.map((p) => p.v));
  const gap = Math.max(5 * 60_000, rs.length > 1 ? 3 * ((rs.at(-1)!.t - rs[0]!.t) / (rs.length - 1)) : 0);
  const rsPath = rs.map((p, i) => `${i && p.t - rs[i - 1]!.t <= gap ? "L" : "M"}${x(p.t).toFixed(1)},${(84 - (p.v / rsMax) * 78).toFixed(1)}`).join("");
  const rsWord = { rising: "rsamRising", falling: "rsamFalling", steady: "rsamSteady" } as const;

  const bars = (quakes.data?.bins ?? []).map((b, i) => ({ t: Date.parse(b), n: quakes.data?.total.counts[i] ?? 0 })).filter((b) => b.t + HOUR > from && b.t <= to);
  const qMax = Math.max(QUIET_HOUR, ...bars.map((b) => b.n));
  const pts = plume.points.filter((p) => Date.parse(p.at) >= from);
  const pMax = Math.max(1, ...pts.map((p) => p.height));
  const lastPlume = pts.at(-1);

  const at = (ms: number) => (ms - from) / (to - from);
  const ends: number[] = [];
  const named = [...shown].sort((a, b) => a.at - b.at).map((m) => {
    const p = at(m.at);
    const left = p > 0.6;
    const [a, z] = left ? [p - CLOSE, p] : [p, p + CLOSE];
    let row = ends.findIndex((e) => e <= a);
    if (row < 0) row = ends.length;
    ends[row] = z;
    return { ...m, p, left, row };
  });
  const hours: number[] = [];
  for (let h = Math.ceil(from / HOUR) * HOUR; h <= to; h += HOUR) hours.push(h);

  const lane = (title: string, value: string, label: string, h: number, state: PartState, drawn: boolean, children: ReactNode) => (
    <div style={{ flexGrow: h }} className="flex basis-0 items-center gap-3 px-4 py-1.5 max-lg:basis-auto">
      <div className={LABEL}>
        <p className="text-sm text-fg-muted">{title}</p>
        {value && <p className="text-base font-semibold leading-tight tabular-nums text-fg">{value}</p>}
        {drawn && state === "down" && <p className="text-sm text-warn">{t("laneDown")}</p>}
      </div>
      <div className="relative min-w-0 flex-1 self-stretch border-b border-line max-lg:min-h-[var(--lane)]" style={{ "--lane": `${h}px` } as CSSProperties}>
        {drawn ? (
          <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
            {children}
          </svg>
        ) : (
          <p className="absolute inset-0 flex items-center text-sm text-fg-muted">
            {t(state === "loading" ? "loading" : state === "down" ? "laneDown" : state === "forbidden" ? "laneForbidden" : "laneNone")}
          </p>
        )}
      </div>
    </div>
  );
  return (
    <Panel title={t("sixHours")} className="flex flex-col lg:flex-[3_1_0px]">
      <div className="relative flex flex-col lg:flex-1" style={{ paddingTop: ends.length * ROW }}>
        <div className="pointer-events-none absolute inset-y-0 end-4 start-[9.75rem] lg:start-[12.75rem]">
          <svg aria-hidden className="absolute inset-0 size-full">
            {hours.map((h) => <line key={h} x1={`${at(h) * 100}%`} x2={`${at(h) * 100}%`} y1={ends.length * ROW} y2="100%" stroke="var(--c-line)" />)}
            {named.map((m) => <line key={m.label} x1={`${m.p * 100}%`} x2={`${m.p * 100}%`} y1={m.row * ROW} y2="100%" stroke={`var(--c-${m.tone})`} strokeWidth={2} strokeDasharray={m.dashed ? "4 3" : undefined} />)}
          </svg>
          <ul>
            {named.map((m) => (
              <li key={m.label} className={`absolute whitespace-nowrap px-1.5 text-xs font-semibold leading-5 ${m.tone === "bad" ? "text-bad" : "text-warn"}`} style={{ top: m.row * ROW, ...(m.left ? { right: `${(1 - m.p) * 100}%` } : { left: `${m.p * 100}%` }) }}>
                {m.label}
              </li>
            ))}
          </ul>
        </div>
        {lane(
          rsam.station ? t("rsam", { station: rsam.station }) : t("rsamPlain"),
          rs.length ? t(rsWord[trend(rs)], { value: num(rs.at(-1)!.v) }) : "",
          rs.length ? t("laneRsamLabel", { station: rsam.station ?? "", first: num(rs[0]!.v), last: num(rs.at(-1)!.v), max: num(rsMax) }) : "",
          88, rsam.state, rs.length > 0,
          <path d={rsPath} fill="none" stroke="var(--c-accent)" strokeWidth={1.75} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />,
        )}
        {lane(
          t("earthquakes"),
          bars.length ? t("quakesNow", { count: bars.at(-1)!.n, time: clock(bars.at(-1)!.t) }) : "",
          t("laneQuakesLabel", { values: bars.map((b) => `${clock(b.t)} ${b.n}`).join(", ") }),
          56, quakes.state, bars.length > 0,
          bars.map((b) => {
            const a = Math.max(0, x(b.t)) + 2;
            const z = Math.min(W, x(b.t + HOUR)) - 2;
            const h = (b.n / qMax) * 50;
            return <rect key={b.t} x={a} y={56 - h} width={Math.max(1, z - a)} height={h} fill="var(--c-accent)" fillOpacity={b.t + HOUR > to ? 0.4 : 0.8} />;
          }),
        )}
        {lane(
          t("plume"),
          lastPlume ? t("plumeValue", { height: num(lastPlume.height) }) : plume.state === "ok" ? t("plumeNone") : "",
          t("lanePlumeLabel", { values: pts.map((p) => `${clock(p.at)} ${num(p.height)}`).join(", ") }),
          56, plume.state, pts.length > 0,
          pts.map((p, i) => {
            const h = (p.height / pMax) * 50;
            return <rect key={`${p.at}-${i}`} x={Math.min(W - 8, Math.max(0, x(Date.parse(p.at)) - 4))} y={56 - h} width={8} height={h} fill="var(--c-accent)" fillOpacity={0.8} />;
          }),
        )}
      </div>
      <div aria-hidden className="flex shrink-0 gap-3 px-4 pb-2">
        <span className={LABEL} />
        <span className="relative h-5 min-w-0 flex-1 text-xs tabular-nums text-fg-muted">
          {hours.filter((h) => at(h) > 0.04 && at(h) < 0.96 && (h / HOUR) % 2 === 0).map((h) => (
            <span key={h} className="absolute top-1 -translate-x-1/2" style={{ left: `${at(h) * 100}%` }}>{clock(h)}</span>
          ))}
        </span>
      </div>
    </Panel>
  );
}
