import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import { formatNumber, formatRelative, useNotify } from "@openkaldera/app-sdk";
import { Alert, Button, ConfirmDialog, download, EmptyState, ErrorNote, ErrorState, IconButton, Loading, Panel, SegmentedControl, Status, Table, Td, Th, toCsv, useNow } from "@openkaldera/ui";
import { useDeleteStation, useHours, useRecords, useStations, type Hour, type Reading, type Station } from "./api";
import { compare, forecastAir, rainBins, STEP, turnBetween, type Pair } from "./measured";
import { Directions, INK, Lines, RainPairs, type Series } from "./measuredCharts";
import { useWT } from "./messages";
import { compass, HOUR } from "./model";
import { StationDialog } from "./StationDialog";

const RANGES = ["1", "3", "7"] as const;
type Range = (typeof RANGES)[number];
const AIR = ["temperature", "humidity", "pressure"] as const;
type AirKey = (typeof AIR)[number];
const FIELD = { temperature: "temperature_c", humidity: "humidity_pct", pressure: "pressure_hpa" } as const;
const UNIT = { temperature: "°C", humidity: "%", pressure: "hPa" } as const;

const show = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? "—" : formatNumber(v, { maximumFractionDigits: digits }));

export function MeasuredTab({ volcano, canEdit }: { volcano: string; canEdit: boolean }) {
  const t = useWT();
  const notify = useNotify();
  const now = useNow(60_000);
  const q = useStations(volcano);
  const [params, setParams] = useSearchParams();
  const [edit, setEdit] = useState<Station | "new" | null>(null);
  const [gone, setGone] = useState<Station | null>(null);
  const del = useDeleteStation();
  const choose = (id: string) => setParams((p) => { const next = new URLSearchParams(p); next.set("station", id); return next; }, { replace: true });
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loadingStations")} />;
  const { stations, configured, simulated } = q.data;
  const chosen = stations.find((s) => s.id === params.get("station")) ?? stations[0];
  const add = canEdit && <Button size="sm" onClick={() => setEdit("new")}><Plus className="size-4" />{t("addStation")}</Button>;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {!configured && <Alert type="warning" header={t("noDataApi")}>{t("noDataApiBody")}</Alert>}
      {!chosen ? (
        <EmptyState title={t("noStations")} description={canEdit ? t("noStationsBody") : t("noStationsViewer")} action={add || undefined} headingLevel={2} />
      ) : (
        <>
          <Panel title={t("stationsTitle")} actions={add || undefined}>
            <Stations stations={stations} chosen={chosen.id} now={now} onChoose={choose} onEdit={canEdit ? setEdit : undefined} onDelete={canEdit ? setGone : undefined} />
            {simulated && <p className="px-4 py-2 text-xs text-fg-muted">{t("simulatedReadings")}</p>}
          </Panel>
          {chosen.problems.length > 0 && (
            <Alert type="warning" header={t("stationProblem", { name: chosen.display_name })}>
              <ul>{chosen.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </Alert>
          )}
          <StationView key={chosen.id} s={chosen} now={now} />
        </>
      )}
      {edit && <StationDialog volcano={volcano} station={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); choose(id); }} />}
      <ConfirmDialog
        open={gone !== null}
        title={t("deleteStationTitle", { name: gone?.display_name ?? "" })}
        description={t("deleteStationBody")}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => { setGone(null); del.reset(); }}
        onConfirm={() => gone && del.mutate(gone.id, { onSuccess: () => { notify({ type: "success", header: t("stationDeleted") }); setGone(null); } })}
      />
    </div>
  );
}

function Stations({ stations, chosen, now, onChoose, onEdit, onDelete }: {
  stations: Station[]; chosen: string; now: number; onChoose: (id: string) => void; onEdit?: (s: Station) => void; onDelete?: (s: Station) => void;
}) {
  const t = useWT();
  return (
    <Table label={t("stationsTitle")}>
      <thead>
        <tr>
          <Th>{t("stationName")}</Th>
          <Th>{t("lastReading")}</Th>
          <Th align="right">{t("wind")}, m/s</Th>
          <Th align="right">{t("gust")}, m/s</Th>
          <Th align="right">{t("rain1h")}</Th>
          <Th align="right">{t("rain24h")}</Th>
          <Th align="right">{t("tempCol")}</Th>
          <Th align="right">{t("humidityCol")}</Th>
          <Th align="right">{t("pressureCol")}</Th>
          {onEdit && <Th><span className="sr-only">{t("actions")}</span></Th>}
        </tr>
      </thead>
      <tbody>
        {stations.map((s) => {
          const l = s.latest;
          const age = s.last_at ? formatRelative(s.last_at, now) : t("state_none");
          return (
            <tr key={s.id} className={s.id === chosen ? "bg-accent-soft" : undefined}>
              <Td>
                <button type="button" aria-pressed={s.id === chosen} onClick={() => onChoose(s.id)} className="text-start font-semibold text-link hover:underline">{s.display_name}</button>
                <span className="block text-xs text-fg-muted">{s.station}{s.elevation_m !== null && ` · ${show(s.elevation_m, 0)} m`}</span>
              </Td>
              <Td>{!s.active ? <Status tone="neutral">{t("state_off")}</Status> : <Status tone={s.state === "ok" ? "ok" : s.state === "late" ? "warn" : "neutral"}>{s.state === "late" ? t("state_late", { age }) : age}</Status>}</Td>
              <Td align="right">{show(l?.speed_ms)}{l && l.direction_deg !== null && <span className="block text-xs text-fg-muted">{t("toward", { dir: t(`dir_${compass(l.direction_deg + 180)}`) })}</span>}</Td>
              <Td align="right">{show(l?.gust_ms)}</Td>
              <Td align="right">{show(l?.rain_1h_mm)}</Td>
              <Td align="right">{show(l?.rain_24h_mm)}</Td>
              <Td align="right">{show(l?.temperature_c)}</Td>
              <Td align="right">{show(l?.humidity_pct, 0)}</Td>
              <Td align="right">{show(l?.pressure_hpa)}</Td>
              {onEdit && onDelete && (
                <Td align="right">
                  <span className="inline-flex">
                    <IconButton icon={Pencil} label={t("editNamed", { name: s.display_name })} onClick={() => onEdit(s)} />
                    <IconButton icon={Trash2} label={t("deleteNamed", { name: s.display_name })} onClick={() => onDelete(s)} />
                  </span>
                </Td>
              )}
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

const pointsOf = (records: Reading[], key: Exclude<keyof Reading, "at">) => records.flatMap((r) => (r[key] === null ? [] : [{ at: Date.parse(r.at) + STEP / 2, v: r[key] }]));

function csvOf(records: Reading[]) {
  const columns = ["at", "speed_ms", "gust_ms", "direction_deg", "temperature_c", "humidity_pct", "pressure_hpa", "rain_mm"] as const;
  return toCsv([[...columns], ...records.map((r) => columns.map((c) => r[c] ?? ""))]);
}

const NO_RECORDS: Reading[] = [];
const NO_HOURS: Hour[] = [];

function StationView({ s, now }: { s: Station; now: number }) {
  const t = useWT();
  const [range, setRange] = useState<Range>("1");
  const measures = AIR.filter((k) => s.channels[k]);
  const [picked, setPicked] = useState<AirKey>("temperature");
  const air = measures.includes(picked) ? picked : measures[0];
  const to = Math.ceil(now / HOUR) * HOUR;
  const from = to - Number(range) * 24 * HOUR;
  const iso = (ms: number) => new Date(ms).toISOString();
  const q = useRecords(s.id, iso(from), iso(to));
  const f = useHours(s.volcano, iso(from), iso(to + 1000));
  const records = q.data?.records ?? NO_RECORDS;
  const hours = f.data?.hours ?? NO_HOURS;
  const past = useMemo(() => hours.filter((h) => Date.parse(h.at) <= now), [hours, now]);
  const volcanoM = f.data?.forecast.elevation_m ?? null;
  const comparison = useMemo(() => compare(records, past, s.elevation_m, volcanoM), [records, past, s.elevation_m, volcanoM]);
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loadingStations")} />;
  const forecast = (key: "speed" | "temperature") => past.flatMap((h) => { const v = forecastAir(h, s.elevation_m, volcanoM)[key]; return v === null ? [] : [{ at: Date.parse(h.at), v }]; });
  const line = (id: string, label: string, colour: string, points: Series["points"]): Series => ({ id, label, colour, points, gap: 3 * STEP });
  const model = (key: "speed" | "temperature"): Series => ({ id: "forecast", label: t("forecast"), colour: INK.forecast, dashed: true, points: forecast(key), gap: 1.5 * HOUR });
  const hasWind = Boolean(s.channels.wind_speed || s.channels.wind_gust || s.channels.wind_direction);
  const stepH = range === "7" ? 3 : 1;
  return (
    <section aria-label={s.display_name} className="flex flex-col gap-[var(--d-gap)]">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="me-auto text-base font-semibold text-fg">{s.display_name}</h2>
        <SegmentedControl label={t("range")} value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: t(`range${r}`) }))} />
        <Button size="sm" disabled={records.length === 0} onClick={() => download(`${s.station}-${iso(from).slice(0, 10)}-${iso(to).slice(0, 10)}.csv`, csvOf(records))}><Download className="size-4" />{t("downloadCsv")}</Button>
      </div>
      {f.error && <ErrorNote error={f.error} />}
      <div className="grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          {hasWind && (
            <Panel title={`${t("wind")}, m/s`}>
              <div className="flex flex-col gap-2 px-4 pb-4">
                <Lines series={[line("measured", t("measured"), INK.measured, pointsOf(records, "speed_ms")), line("gust", t("gust"), INK.gust, pointsOf(records, "gust_ms")), model("speed")]} from={from} to={to} unit="m/s" digits={1} zero label={t("windChartAria", { name: s.display_name })} />
                <Directions records={records} hours={past} elevationM={s.elevation_m} from={from} to={to} />
              </div>
            </Panel>
          )}
          {s.channels.rain && (
            <Panel title={`${stepH === 1 ? t("rainTitle") : t("rainPer3h")}, ${t("mm")}`}>
              <div className="px-4 pb-4"><RainPairs bins={rainBins(records, past, from, to, stepH)} from={from} to={to} stepH={stepH} label={t("rainChartAria", { name: s.display_name })} /></div>
            </Panel>
          )}
          {air && (
            <Panel
              title={`${t(`q_${air}`)}, ${UNIT[air]}`}
              actions={measures.length > 1 ? <SegmentedControl size="xs" label={t("quantity")} value={air} onChange={setPicked} options={measures.map((k) => ({ value: k, label: t(`q_${k}`) }))} /> : undefined}
            >
              <div className="px-4 pb-4">
                <Lines key={air} series={[line("measured", t("measured"), INK.measured, pointsOf(records, FIELD[air])), ...(air === "temperature" ? [model("temperature")] : [])]} from={from} to={to} unit={UNIT[air]} digits={1} label={t("airChartAria", { quantity: t(`q_${air}`), name: s.display_name })} />
              </div>
            </Panel>
          )}
        </div>
        <Panel title={t("compareTitle")} className="self-start"><Compared c={comparison} known={s.elevation_m !== null} /></Panel>
      </div>
    </section>
  );
}

function Compared({ c, known }: { c: ReturnType<typeof compare>; known: boolean }) {
  const t = useWT();
  const signed = (v: number, digits: number) => formatNumber(v, { maximumFractionDigits: digits, signDisplay: "exceptZero" });
  const dir = (deg: number) => t("dirDeg", { dir: t(`dir_${compass(deg)}`), deg: show(deg, 0) });
  const numbers = (p: Pair) => ({ measured: show(p.measured), forecast: show(p.forecast), diff: signed(p.forecast - p.measured, 1), hours: p.hours });
  const rows = [
    c.speed && { id: "speed", label: `${t("wind")}, m/s`, ...numbers(c.speed) },
    c.toward && { id: "toward", label: t("blowsTo"), measured: dir(c.toward.measured), forecast: dir(c.toward.forecast), diff: `${signed(turnBetween(c.toward.measured, c.toward.forecast), 0)}°`, hours: c.toward.hours },
    c.temperature && { id: "temperature", label: t("tempCol"), ...numbers(c.temperature) },
    c.rain && { id: "rain", label: t("rainTotalRow"), ...numbers(c.rain) },
  ].filter((r) => r !== null);
  if (rows.length === 0) return <p className="px-4 pb-4 text-sm text-fg-muted">{t("compareNone")}</p>;
  return (
    <>
      <Table label={t("compareTitle")}>
        <thead><tr><Th>{t("meanOf")}</Th><Th align="right">{t("measured")}</Th><Th align="right">{t("forecast")}</Th><Th align="right">{t("difference")}</Th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap">{r.label}<span className="block text-xs text-fg-muted">{t("hoursCompared", { n: r.hours })}</span></Td>
              <Td align="right">{r.measured}</Td>
              <Td align="right">{r.forecast}</Td>
              <Td align="right" className="font-semibold">{r.diff}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="px-4 py-3 text-xs text-fg-muted">{known ? t("compareNote") : t("compareNoteGround")}</p>
    </>
  );
}
