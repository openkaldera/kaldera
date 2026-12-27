import type { ReactNode } from "react";
import { clsx } from "clsx";
import { formatNumber } from "@openkaldera/app-sdk";
import type { PartStatus, VolcanoState } from "./api";
import { LEVEL_COLOR, levelText, partText, SERIES_COLORS } from "./words";
import { useTT } from "../shared/condition";
import { DayAxis } from "../shared/DayAxis";

const VW = 1000;
const OTHERS = "var(--c-line)";
const GRID = "grid grid-cols-[9rem_minmax(0,1fr)_2.5rem] items-center gap-x-2 max-sm:grid-cols-[minmax(0,1fr)_2.5rem]";

const peak = (vals: (number | null)[]) => vals.reduce<number>((m, v) => (v !== null && Math.abs(v) > m ? Math.abs(v) : m), -1);

/** One colour per station in every lane: the strongest in tremor and in uplift take them in turn, the rest are grey. */
function stationColors(...lists: { station: string; vals: (number | null)[] }[][]): Map<string, string> {
  const orders = lists.map((l) => [...l].sort((a, b) => peak(b.vals) - peak(a.vals)).map((r) => r.station));
  const names = new Set<string>();
  for (let i = 0; i < Math.max(0, ...orders.map((o) => o.length)); i++) for (const o of orders) if (o[i]) names.add(o[i]!);
  return new Map([...names].map((s, i) => [s, SERIES_COLORS[i] ?? OTHERS]));
}

/** The strongest take the colours and the rest are drawn in grey under them, so that many stations stay readable. */
function ranked<T>(rows: T[], valuesOf: (r: T) => (number | null)[]): { row: T; color: string }[] {
  const n = SERIES_COLORS.length;
  const order = rows.length > n ? [...rows].sort((a, b) => peak(valuesOf(b)) - peak(valuesOf(a))) : rows;
  return order.map((row, i) => ({ row, color: i < n ? SERIES_COLORS[i]! : OTHERS })).reverse();
}

/**
 * Every measure of the volcano on one time axis, one lane each, with the time shown marked across all of them. A
 * lane whose source the reader may not read, or which comes later, says so instead of drawing.
 */
export function FusedLanes({ state, index, onIndex }: { state: VolcanoState; index: number; onIndex: (i: number) => void }) {
  const t = useTT();
  const n = state.times.length;
  const x = (i: number) => (i / Math.max(1, n)) * VW;
  const bw = VW / Math.max(1, n);
  const tx = (time: string) => ((Date.parse(time) - Date.parse(state.from)) / (Date.parse(state.to) - Date.parse(state.from))) * VW;
  const cursor = x(index) + bw / 2;
  const step = state.step === "hour" ? t("vPerHour") : t("vPerDay");

  const line = (vals: (number | null)[], lo: number, hi: number, h: number) => {
    let d = "";
    let pen = false;
    // Readings arrive sparsely (a few buckets an hour), so the line joins them across empty bins.
    vals.forEach((v, i) => {
      if (v === null || v === undefined) return;
      const yy = h - 4 - ((v - lo) / Math.max(1e-9, hi - lo)) * (h - 8);
      d += `${pen ? "L" : "M"}${x(i) + bw / 2},${yy}`;
      pen = true;
    });
    return d;
  };
  const range = (rows: (number | null)[][]) => {
    const all = rows.flat().filter((v): v is number => v !== null && Number.isFinite(v));
    if (all.length === 0) return null;
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    return { lo: lo === hi ? lo - 1 : lo, hi: lo === hi ? hi + 1 : hi };
  };
  const pick = (f: number) => onIndex(Math.min(n - 1, Math.floor(f * n)));
  const num = (v: number, digits: number) => formatNumber(v, { maximumFractionDigits: digits });
  const reading = (vals: (number | null)[] | undefined, digits: number) => {
    const v = latestOf(vals ?? [], index);
    return v === null ? "—" : num(v, digits);
  };
  const span = (r: { lo: number; hi: number } | null, digits: number): [string, string] | undefined => (r ? [num(r.lo, digits), num(r.hi, digits)] : undefined);

  const legendOf = <T,>(rows: { row: T; color: string }[], nameOf: (r: T) => string) => {
    const named = rows.filter((r) => r.color !== OTHERS).reverse().map((r) => ({ label: nameOf(r.row), color: r.color }));
    return rows.length > named.length ? [...named, { label: t("vOthers", { count: rows.length - named.length }), color: OTHERS }] : named;
  };
  const s = state.seismicity;
  const maxCount = Math.max(1, ...s.total);
  const types = s.types.slice(0, SERIES_COLORS.length);
  const typed = types.reduce<number[]>((sum, ty) => sum.map((v, i) => v + (s.counts[ty]?.[i] ?? 0)), s.total.map(() => 0));
  const ups = state.deformation.stations;
  const colors = stationColors(state.rsam.stations.map((r) => ({ station: r.station, vals: r.level })), ups.map((u) => ({ station: u.station, vals: u.up_mm })));
  const colorOf = (station: string) => colors.get(station) ?? OTHERS;
  const coloured = <T extends { station: string }>(rows: T[]) => [...rows].sort((a, b) => Number(colorOf(a.station) !== OTHERS) - Number(colorOf(b.station) !== OTHERS));
  const named = [...colors].filter(([, c]) => c !== OTHERS);
  const rsamRange = range(state.rsam.stations.map((r) => r.level));
  const fiRange = range(state.spectral.stations.map((r) => r.level));
  const rate = state.deformation.radial_rate_mm_yr;
  const rateRange = range([rate, [0]]);
  const upRange = range(ups.map((u) => u.up_mm));
  const bs = state.b_value.series;
  const shownAt = Date.parse(state.from) + ((index + 1) / Math.max(1, n)) * (Date.parse(state.to) - Date.parse(state.from));
  const b = index >= n - 1 ? state.b_value : [...bs].reverse().find((v) => Date.parse(v.t) <= shownAt);
  const level = state.alert.levels[index] ?? (index >= n - 1 ? state.alert.current : null);
  const first = state.rsam.stations[0];
  const strongUp = [...ups].sort((p, q) => peak(q.up_mm) - peak(p.up_mm))[0];
  const rois = state.thermal.cameras.flatMap((c) => c.rois.map((r) => ({ ...r, key: `${c.sid}/${r.id}`, name: `${c.station || c.label} ${r.label || r.id}` })));
  const roiLines = ranked(rois, (r) => r.peak_c);
  const thRange = range([...rois.map((r) => r.peak_c), ...rois.map((r) => (r.threshold_c !== null ? [r.threshold_c] : []))]);
  const hottest = rois.reduce<number | null>((m, r) => {
    const v = latestOf(r.peak_c, index);
    return v !== null && (m === null || v > m) ? v : m;
  }, null);
  const vrp = state.thermal.hotspots.vrp_mw;
  const maxVrp = Math.max(0, ...vrp.filter((v): v is number => v !== null));

  return (
    <div role="group" aria-label={t("vLanesLabel")} className="flex flex-col">
      <Lane title={t("vLaneAlert")} value={level ? levelText(t, level) : t("vLevelNone")} status={state.alert.status} cursor={cursor} onPick={pick} h={22}>
        {state.alert.levels.map((l, i) => (l ? <rect key={i} x={x(i)} y={3} width={bw + 0.5} height={16} fill={LEVEL_COLOR[l] ?? "var(--c-fg-muted)"} opacity={0.85} /> : null))}
      </Lane>
      <Lane title={t("vLaneEvents", { step })} value={formatNumber(s.total[index] ?? 0)} status={s.status} cursor={cursor} onPick={pick} h={56} span={["0", formatNumber(maxCount)]}
        legend={[...types.map((ty, i) => ({ label: ty, color: SERIES_COLORS[i]! })), ...(s.types.length > types.length ? [{ label: t("vOthers", { count: s.types.length - types.length }), color: OTHERS }] : [])]}>
        {s.total.map((total, i) => {
          let y0 = 56;
          return [...types, null].map((ty, j) => {
            const c = ty === null ? Math.max(0, total - typed[i]!) : (s.counts[ty]?.[i] ?? 0);
            if (!c) return null;
            const hh = (c / maxCount) * 50;
            y0 -= hh;
            return <rect key={`${i}-${j}`} x={x(i) + bw * 0.1} y={y0} width={Math.max(0.6, bw * 0.8)} height={hh} fill={ty === null ? OTHERS : SERIES_COLORS[j]} />;
          });
        })}
      </Lane>
      <Lane
        title={t("vLaneB")}
        value={b && b.b !== null ? `${num(b.b, 2)}${b.b_uncertainty !== null ? ` ± ${num(b.b_uncertainty, 2)}` : ""}` : t("vBNone")}
        note={state.b_value.b === null && state.b_value.status === "ok" ? state.b_value.reason : undefined}
        status={state.b_value.status}
        cursor={cursor}
        onPick={pick}
        h={44}
        span={[num(0.4, 1), num(2, 1)]}
        empty={bs.length === 0 && state.b_value.b === null}
      >
        {bs.map((b, i) => {
          const yy = (v: number) => 40 - ((Math.min(2, Math.max(0.4, v)) - 0.4) / 1.6) * 36;
          return (
            <g key={i}>
              <line x1={tx(b.t)} x2={tx(b.t)} y1={yy(b.b - b.b_uncertainty)} y2={yy(b.b + b.b_uncertainty)} stroke="var(--c-accent)" opacity={0.5} vectorEffect="non-scaling-stroke" />
              <circle cx={tx(b.t)} cy={yy(b.b)} r={2.5} fill="var(--c-accent)" />
            </g>
          );
        })}
      </Lane>
      <Lane title={t("vLaneRsam")} value={reading(first?.level, 0)} whose={first?.station} status={state.rsam.status} cursor={cursor} onPick={pick} h={56} span={span(rsamRange, 0)} empty={!rsamRange}>
        {rsamRange && coloured(state.rsam.stations).map((r) => <path key={r.station} d={line(r.level, rsamRange.lo, rsamRange.hi, 56)} fill="none" stroke={colorOf(r.station)} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />)}
      </Lane>
      <Lane title={t("vLaneFi")} value={reading(state.spectral.stations[0]?.level, 2)} whose={state.spectral.stations[0]?.station} status={state.spectral.status} cursor={cursor} onPick={pick} h={44} span={span(fiRange, 2)} empty={!fiRange}>
        {fiRange && coloured(state.spectral.stations).map((r) => <path key={r.station} d={line(r.level, fiRange.lo, fiRange.hi, 44)} fill="none" stroke={colorOf(r.station)} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />)}
      </Lane>
      <Lane title={t("vLaneRadial")} value={reading(rate, 1)} status={state.deformation.status} cursor={cursor} onPick={pick} h={48} span={span(rateRange, 1)} empty={!rateRange || rate.every((v) => v === null)}>
        {rateRange && (
          <>
            <line x1={0} x2={VW} y1={44 - ((0 - rateRange.lo) / (rateRange.hi - rateRange.lo)) * 40} y2={44 - ((0 - rateRange.lo) / (rateRange.hi - rateRange.lo)) * 40} stroke="var(--c-line)" vectorEffect="non-scaling-stroke" />
            <path d={line(rate, rateRange.lo, rateRange.hi, 48)} fill="none" stroke="var(--c-fg)" strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
          </>
        )}
        {state.deformation.models.map((m) => (tx(m.created_at) >= 0 && tx(m.created_at) <= VW ? <line key={m.id} x1={tx(m.created_at)} x2={tx(m.created_at)} y1={0} y2={48} stroke="var(--c-fg-muted)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" /> : null))}
      </Lane>
      <Lane title={t("vLaneUp")} value={reading(strongUp?.up_mm, 1)} whose={strongUp?.station} status={state.deformation.status} cursor={cursor} onPick={pick} h={48} span={span(upRange, 1)} empty={!upRange}>
        {upRange && coloured(ups).map((u) => {
          const pts = u.up_mm.map((v, j) => (v === null ? null : `${x(j) + bw / 2},${44 - ((v - upRange.lo) / (upRange.hi - upRange.lo)) * 40}`)).filter(Boolean);
          return <polyline key={u.station} points={pts.join(" ")} fill="none" stroke={colorOf(u.station)} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />;
        })}
      </Lane>
      <Lane title={t("vLaneGas")} value="" status={state.gas.status} cursor={cursor} h={22} />
      <Lane title={t("vLaneThermal")} value={hottest !== null ? num(hottest, 1) : "—"} status={state.thermal.status} cursor={cursor} onPick={pick} h={56} span={span(thRange, 0)}
        legend={legendOf(roiLines, (r) => r.name)} empty={!thRange || rois.every((r) => r.peak_c.every((v) => v === null))}>
        {thRange && roiLines.map(({ row: r, color }) => {
          const yy = (v: number) => 52 - ((v - thRange.lo) / (thRange.hi - thRange.lo)) * 48;
          return (
            <g key={r.key}>
              {r.threshold_c !== null && <line x1={0} x2={VW} y1={yy(r.threshold_c)} y2={yy(r.threshold_c)} stroke={color} strokeDasharray="4 3" opacity={0.6} vectorEffect="non-scaling-stroke" />}
              <path d={line(r.peak_c, thRange.lo, thRange.hi, 56)} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
              {r.anomalies.map((a, j) => (a > 0 ? <rect key={j} x={x(j)} y={0} width={Math.max(0.8, bw)} height={3} fill="var(--c-bad)" /> : null))}
            </g>
          );
        })}
      </Lane>
      <Lane title={t("vLaneHotspots")} value={reading(vrp, 1)} status={state.thermal.status} cursor={cursor} onPick={pick} h={36} span={["0", num(maxVrp, 0)]} empty={maxVrp <= 0}>
        {vrp.map((v, i) => (v ? <rect key={i} x={x(i) + bw * 0.1} y={34 - (v / maxVrp) * 30} width={Math.max(1, bw * 0.8)} height={(v / maxVrp) * 30} fill="var(--c-warn)" /> : null))}
      </Lane>
      <div className={GRID}>
        <span className="max-sm:hidden" />
        <DayAxis from={Date.parse(state.from)} to={Date.parse(state.to)} />
      </div>
      {named.length > 0 && (
        <ul aria-label={t("vLanesStations")} className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
          {named.map(([station, color]) => (
            <li key={station} className="inline-flex items-center gap-1"><span aria-hidden className="inline-block size-2 rounded-full" style={{ background: color }} />{station}</li>
          ))}
          {colors.size > named.length && <li className="inline-flex items-center gap-1"><span aria-hidden className="inline-block size-2 rounded-full" style={{ background: OTHERS }} />{t("vOthers", { count: colors.size - named.length })}</li>}
        </ul>
      )}
    </div>
  );
}

function latestOf(xs: (number | null)[], index: number): number | null {
  for (let i = Math.min(index, xs.length - 1); i >= 0; i--) if (xs[i] !== null && xs[i] !== undefined) return xs[i]!;
  return null;
}

function Lane({ title, value, whose, note, status, cursor, onPick, h, span, legend, empty, children }: {
  title: string;
  value: string;
  /** Whose reading the value is. */
  whose?: string;
  note?: string;
  status: PartStatus;
  cursor: number;
  onPick?: (fraction: number) => void;
  h: number;
  /** The bottom and top of the drawing. */
  span?: [string, string];
  legend?: { label: string; color: string }[];
  empty?: boolean;
  children?: ReactNode;
}) {
  const t = useTT();
  const drawn = status === "ok" && !empty && children;
  return (
    <div className={clsx(GRID, "py-1")}>
      <div className="min-w-0 max-sm:col-span-2">
        <div className="truncate text-xs font-medium text-fg-muted" title={title}>{title}</div>
        {drawn && (
          <div className="truncate text-sm font-semibold tabular-nums text-fg">
            {value}
            {whose && <span className="text-xs font-normal text-fg-muted"> {whose}</span>}
          </div>
        )}
      </div>
      <div className="min-w-0">
        {drawn ? (
          <svg
            viewBox={`0 0 ${VW} ${h}`}
            preserveAspectRatio="none"
            aria-hidden
            className="block w-full cursor-crosshair rounded bg-surface-2/60"
            style={{ height: h }}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onPick?.((e.clientX - r.left) / r.width);
            }}
          >
            {children}
            <line x1={cursor} x2={cursor} y1={0} y2={h} stroke="var(--c-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
        ) : (
          <p className="text-xs text-fg-muted">{status === "ok" ? note || t("vNoData") : partText(t, status)}</p>
        )}
        {drawn && legend && legend.length > 1 && (
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-fg-muted">
            {legend.map((l) => (
              <span key={l.label} className="inline-flex items-center gap-1">
                <span aria-hidden className="inline-block size-2 rounded-full" style={{ background: l.color }} />
                {l.label}
              </span>
            ))}
          </div>
        )}
      </div>
      {drawn && span && (
        <div aria-hidden className="flex flex-col justify-between self-start text-xs leading-none tabular-nums text-fg-muted" style={{ height: h }}>
          <span>{span[1]}</span>
          <span>{span[0]}</span>
        </div>
      )}
    </div>
  );
}
