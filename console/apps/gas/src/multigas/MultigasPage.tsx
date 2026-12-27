import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { formatDateTime, formatRelative, useNotify } from "@openkaldera/app-sdk";
import { ChartStack, EmptyState, ErrorState, Field, Loading, Pager, Select, Table, Td, Textarea, Th, useNow, usePaged } from "@openkaldera/ui";
import { useInstruments, useOverview, useReadings, useReviewReading } from "../api/client";
import { QUALITIES, type Alarm, type Instrument, type Overview, type Quality, type Reading } from "../api/schemas";
import { FormDialog } from "../shared/FormDialog";
import { GasWorkspace, useGasPermissions, useGT, useVolcano, type Volcano } from "../shared/frame";
import { allSample, niceTicks, num, ratio, SampleBadge, spread, useWidth } from "../shared/ui";
import { bearingKm, inPlume, PlumeLegend, PlumeMap } from "../visual/PlumeMap";
import { AlarmStrip } from "../overview/OverviewPage";

const RATIOS = [
  { key: "co2_so2", label: "CO₂/SO₂", color: "var(--gs-co2)", digits: 2 },
  { key: "h2s_so2", label: "H₂S/SO₂", color: "var(--gs-h2s)", digits: 2 },
  { key: "h2o_so2", label: "H₂O/SO₂", color: "var(--gs-h2o)", digits: 0 },
] as const;
type RatioKey = (typeof RATIOS)[number]["key"];
const HOURS = 72;
const stamp = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

export function MultigasPage() {
  const t = useGT();
  const { volcano } = useVolcano();
  const now = useNow(60_000);
  const from = useMemo(() => new Date(Math.floor(now / 600_000) * 600_000 - HOURS * 3600_000).toISOString(), [now]);
  const ins = useInstruments(volcano?.id ?? null);
  const o = useOverview(volcano?.id ?? null);
  const rs = useReadings(volcano?.id ?? null, from);
  const [params, setParams] = useSearchParams();
  const [enlarged, setEnlarged] = useState<string | null>(null);
  const stations = (ins.data ?? []).filter((i) => i.kind === "multigas");
  const focus = stations.find((s) => s.id === params.get("instrument"))?.id ?? null;
  const title = t("multigasTitle");
  const error = ins.error ?? rs.error ?? o.error;
  if (error) return <GasWorkspace title={title}><ErrorState error={error} onRetry={() => { void ins.refetch(); void rs.refetch(); void o.refetch(); }} /></GasWorkspace>;
  if (!ins.data || !rs.data || !o.data || !volcano) return <GasWorkspace title={title}><Loading label={t("loading")} /></GasWorkspace>;
  if (stations.length === 0) return <GasWorkspace title={title}><EmptyState title={t("noStations")} description={t("noStationsBody")} headingLevel={2} /></GasWorkspace>;
  const overview = o.data;
  const start = Date.parse(from);
  const readings = rs.data.filter((x) => (!focus || x.instrument_id === focus) && Date.parse(x.at) >= start);
  const shown = focus ? stations.filter((s) => s.id === focus) : stations;
  const ratioAlarms = overview.alarms.filter((a) => a.kind !== "so2_flux");
  const newest = overview.instruments.filter((s) => shown.some((x) => x.id === s.instrument_id)).flatMap((s) => (s.last_at ? [s.last_at] : [])).sort().pop();
  const pick = (id: string) => {
    const p = new URLSearchParams(params);
    if (id) p.set("instrument", id);
    else p.delete("instrument");
    setParams(p, { replace: true });
  };
  const charts = RATIOS.filter((r) => readings.some((x) => x[r.key] !== null));
  const last = charts[charts.length - 1];
  return (
    <GasWorkspace
      title={title}
      about={{ question: t("multigasQuestion"), body: t("rimKey") }}
      controls={<Select aria-label={t("station")} width="auto" value={focus ?? ""} onChange={(e) => pick(e.target.value)} options={[{ value: "", label: t("allStations") }, ...stations.map((s) => ({ value: s.id, label: s.display_name }))]} />}
      actions={allSample(stations) ? <SampleBadge /> : undefined}
      side={{
        label: t("rimTitle"),
        storageKey: "gas.multigas.stations",
        children: <Stations stations={stations} readings={rs.data} overview={overview} volcano={volcano} focus={focus} now={now} />,
      }}
      bottom={{ label: t("latestReadings"), storageKey: "gas.multigas.readings", defaultOpen: false, children: <ReadingsTable readings={readings} stations={stations} /> }}
    >
      {ratioAlarms.length > 0 && <div className="shrink-0 lg:border-b lg:border-line lg:p-3"><AlarmStrip alarms={ratioAlarms} now={now} /></div>}
      {!last ? (
        <EmptyState title={t("noReadings3d")} description={newest ? t("newestReading", { when: formatRelative(newest, now) }) : t("noReadingsYet")} headingLevel={2}
          action={newest ? <Link to="/gas/trends" className="text-sm text-link hover:underline">{t("openTrends")}</Link> : undefined} />
      ) : (
        <ChartStack
          enlarged={enlarged}
          onEnlarge={setEnlarged}
          charts={charts.map((r, i) => ({
            id: r.key,
            title: r.label,
            weight: i === 0 ? 2 : 1,
            minHeight: i === 0 ? 220 : 120,
            fallback: i === 0 ? 280 : 150,
            footer: r === last || enlarged ? <RatioKeyLine stations={shown} readings={readings} /> : undefined,
            render: (h: number) => (
              <RatioChart height={h} k={r.key} label={r.label} color={r.color} digits={r.digits} readings={readings} stations={stations} from={start} to={now}
                alarm={ratioAlarms.find((a) => a.kind === r.key)} margin={ratioAlarms.length > 0} axis={r === last || !!enlarged} />
            ),
          }))}
        />
      )}
    </GasWorkspace>
  );
}

function RatioKeyLine({ stations, readings }: { stations: Instrument[]; readings: Reading[] }) {
  const t = useGT();
  const marks = stations.length > 1 && stations.length <= 3;
  const poor = readings.some((r) => r.quality === "poor");
  if (!marks && !poor) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {marks && stations.map((s, i) => <li key={s.id}>{`${["●", "■", "◆"][i]} ${s.display_name}`}</li>)}
      {poor && <li>{t("ratiosKey")}</li>}
    </ul>
  );
}

/** Each station's latest ratios in columns to compare, whether it stands in the plume, and the plume from above. */
function Stations({ stations, readings, overview, volcano, focus, now }: { stations: Instrument[]; readings: Reading[]; overview: Overview; volcano: Volcano; focus: string | null; now: number }) {
  const t = useGT();
  const plume = overview.plume;
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-sm font-semibold text-fg">{t("rimTitle")}</h2>
      <div className="-mx-1 overflow-x-auto">
        <table aria-label={t("rimTitle")} className="w-full text-sm">
          <thead className="text-xs text-fg-muted">
            <tr>
              <th scope="col" className="px-1 pb-1 text-start font-semibold">{t("station")}</th>
              {RATIOS.map((r) => <th key={r.key} scope="col" className="px-1 pb-1 text-end font-semibold">{r.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {stations.map((s) => {
              const latest = readings.find((r) => r.instrument_id === s.id) ?? overview.instruments.find((x) => x.instrument_id === s.id)?.reading;
              const facts = [
                latest ? formatRelative(latest.at, now) : t("noReadingsYet"),
                plume ? (inPlume(bearingKm(volcano.lon, volcano.lat, s.lon, s.lat).deg, plume.direction_deg) ? t("inPlume") : t("outsidePlume")) : "",
                latest && latest.quality !== "good" ? t(`q_${latest.quality}`) : "",
                ...(latest?.flags ?? []).map((f) => t(`flag_${f}` as "flag_wind")),
              ].filter(Boolean);
              return (
                <tr key={s.id} className={`border-t border-line align-top ${focus === s.id ? "bg-accent-soft" : ""}`}>
                  <th scope="row" className="px-1 py-2 text-start font-medium text-fg">
                    {s.display_name}
                    <span className="block text-xs font-normal text-fg-muted">{facts.join(" · ")}</span>
                  </th>
                  {RATIOS.map((r) => <td key={r.key} className="px-1 py-2 text-end tabular-nums text-fg">{ratio(latest?.[r.key], r.digits)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PlumeMap volcano={volcano} instruments={stations} overview={overview} selected={focus} />
      <PlumeLegend instruments={stations} overview={overview} />
    </div>
  );
}

/** One ratio over the last three days: each station's readings as points, solid when usable and hollow when poor. */
function RatioChart({ height: H, k, label, color, digits, readings, stations, from, to, alarm, margin, axis }: {
  height: number; k: RatioKey; label: string; color: string; digits: number; readings: Reading[]; stations: Instrument[]; from: number; to: number; alarm?: Alarm;
  /** Room at the end for threshold names, the same in every chart so that they line up. */
  margin: boolean; axis: boolean;
}) {
  const t = useGT();
  const [ref, w] = useWidth<HTMLDivElement>();
  const W = Math.max(300, w || 640);
  const pad = { l: 48, r: margin ? 88 : 12, t: 8, b: axis ? 24 : 8 };
  const pts = readings.filter((r) => r[k] !== null);
  const usable = pts.filter((r) => r.quality !== "poor").map((r) => r[k]!);
  const hi = Math.max(...(usable.length ? usable : pts.map((r) => r[k]!)), alarm?.threshold ?? 0) || 1;
  const ticks = niceTicks(0, hi, H < 150 ? 2 : 4);
  const top = ticks[ticks.length - 1] ?? hi;
  const x = (ms: number) => pad.l + ((ms - from) / (to - from)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - Math.min(v, top) / top) * (H - pad.t - pad.b);
  const shapes = ["circle", "square", "diamond"] as const;
  const latest = pts[0];
  const lines = alarm
    ? [{ v: alarm.threshold, name: t(`level_${alarm.level}`), color: alarm.level === "warning" ? "var(--c-bad)" : "var(--c-warn)" }, ...(alarm.baseline === null ? [] : [{ v: alarm.baseline, name: t("baseline"), color: "var(--c-fg-muted)" }])]
    : [];
  const at = spread(lines.map((l) => y(l.v)), 15, H - pad.b - 4);
  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" className="block w-full" aria-label={t("ratioChartLabel", { ratio: label, n: pts.length, latest: latest ? num(latest[k]!, digits) : "—" })}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
            <text x={pad.l - 6} y={y(v) + 4} fontSize={12} textAnchor="end" fill="var(--c-fg-subtle)">{num(v, 2)}</text>
          </g>
        ))}
        {lines.map((l, i) => (
          <g key={l.name}>
            <line x1={pad.l} x2={W - pad.r} y1={y(l.v)} y2={y(l.v)} stroke={l.color} strokeDasharray={i ? "2 3" : undefined} />
            <text x={W - pad.r + 6} y={at[i]! + 4} fontSize={12} fill={l.color}>{l.name}</text>
          </g>
        ))}
        {pts.map((r) => {
          const si = stations.length > 3 ? 0 : Math.max(0, stations.findIndex((s) => s.id === r.instrument_id));
          const cx = x(Date.parse(r.at));
          const cy = y(r[k]!);
          const fill = r.quality === "poor" ? "none" : color;
          return shapes[si] === "circle" ? <circle key={r.id} cx={cx} cy={cy} r={3} fill={fill} stroke={color} />
            : shapes[si] === "square" ? <rect key={r.id} x={cx - 3} y={cy - 3} width={6} height={6} fill={fill} stroke={color} />
            : <path key={r.id} d={`M${cx},${cy - 4} L${cx + 4},${cy} L${cx},${cy + 4} L${cx - 4},${cy} Z`} fill={fill} stroke={color} />;
        })}
        {axis && [0, 1, 2, 3].map((d) => (
          <text key={d} x={x(from + d * 24 * 3600_000)} y={H - 6} fontSize={12} textAnchor={d === 0 ? "start" : d === 3 ? "end" : "middle"} fill="var(--c-fg-subtle)">
            {formatDateTime(from + d * 24 * 3600_000, stamp)}
          </text>
        ))}
      </svg>
    </div>
  );
}

function ReadingsTable({ readings, stations }: { readings: Reading[]; stations: Instrument[] }) {
  const t = useGT();
  const canReview = useGasPermissions().can("gas.data.review");
  const [target, setTarget] = useState<Reading | null>(null);
  const paged = usePaged(readings, stations.map((s) => s.id).join());
  if (readings.length === 0) return <p className="text-sm text-fg-muted">{t("noReadings3d")}</p>;
  return (
    <>
      <Table label={t("latestReadings")}>
        <thead>
          <tr>
            <Th>{t("time")}</Th><Th>{t("station")}</Th>
            {RATIOS.map((r) => <Th key={r.key} align="right">{r.label}</Th>)}
            <Th align="right">{t("so2Ppm")}</Th><Th align="right">r²</Th><Th>{t("quality")}</Th><Th>{t("flags")}</Th>
          </tr>
        </thead>
        <tbody>
          {paged.rows.map((r) => {
            const at = formatDateTime(r.at, stamp);
            return (
              <tr key={r.id}>
                <Td className="whitespace-nowrap">{at}</Td>
                <Td>{stations.find((s) => s.id === r.instrument_id)?.display_name ?? r.instrument_id}</Td>
                <Td align="right">{ratio(r.co2_so2)}</Td>
                <Td align="right">{ratio(r.h2s_so2, 3)}</Td>
                <Td align="right">{ratio(r.h2o_so2, 0)}</Td>
                <Td align="right">{num(r.so2_peak_ppm, 1)}</Td>
                <Td align="right">{ratio(r.r2_co2)}</Td>
                <Td>{canReview ? <button type="button" className="text-link hover:underline" aria-label={t("reviewReading", { time: at, quality: t(`q_${r.quality}`) })} onClick={() => setTarget(r)}>{t(`q_${r.quality}`)}</button> : t(`q_${r.quality}`)}</Td>
                <Td>{r.flags.map((f) => t(`flag_${f}` as "flag_wind")).join(", ") || "—"}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {readings.length > 25 && <Pager {...paged.pager} noun={t("readingsNoun")} />}
      {target && <ReviewReading r={target} onClose={() => setTarget(null)} />}
    </>
  );
}

function ReviewReading({ r, onClose }: { r: Reading; onClose: () => void }) {
  const t = useGT();
  const notify = useNotify();
  const m = useReviewReading();
  const [q, setQ] = useState<Quality>(r.quality);
  const [note, setNote] = useState("");
  return (
    <FormDialog open title={t("reviewQuality")} description={t("reviewReadingBody")} submitLabel={t("save")} pending={m.isPending} error={m.error} onClose={onClose}
      onSubmit={() => m.mutate({ id: r.id, quality: q, note }, { onSuccess: () => { notify({ type: "success", header: t("reviewSaved") }); onClose(); } })}>
      <Field label={t("quality")}><Select value={q} onChange={(e) => setQ(e.target.value as Quality)} options={QUALITIES.map((x) => ({ value: x, label: t(`q_${x}`) }))} /></Field>
      <Field label={t("note")}><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} /></Field>
    </FormDialog>
  );
}
