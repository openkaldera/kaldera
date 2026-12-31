import { Download } from "lucide-react";
import { formatRelative, useDisplayZone } from "@openkaldera/app-sdk";
import { Alert, Button, download, EmptyState, ErrorState, FigureStrip, Loading, Panel, SegmentedControl, toCsv } from "@openkaldera/ui";
import { unfinished, useRun, type FullRun, type Grid, type PlaceForecast, type Volcano } from "./api";
import { ChanceMap, FILL, INK } from "./ChanceMap";
import { useAT } from "./messages";
import { chanceClass, chanceText } from "./model";
import { arrivalText, awayText, basis, columnText, durationText, levelText, loadText, massText, validationText, when } from "./texts";

export type LevelChoice = { level: number; onLevel: (i: number) => void };

export function LevelPicker({ levels, level, onLevel }: LevelChoice & { levels: number[] }) {
  const t = useAT();
  return <SegmentedControl size="xs" label={t("levelLabel")} value={String(level)} onChange={(v) => onLevel(Number(v))} options={levels.map((l, i) => ({ value: String(i), label: levelText(t, l) }))} />;
}

/** A chance on its class's colour. */
export function ChanceCell({ percent, className = "" }: { percent: number; className?: string }) {
  const k = chanceClass(percent);
  return (
    <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${k < 0 ? "text-fg-muted" : "font-semibold"} ${className}`} style={k < 0 ? undefined : { background: FILL[k], color: INK[k] }}>
      {chanceText(percent)}
    </td>
  );
}

export function Result({ id, v, level, onLevel, now }: LevelChoice & { id: string; v: Volcano; now: number }) {
  const t = useAT();
  const q = useRun(id);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const run = q.data;
  if (run.volcano !== v.id) return <EmptyState title={t("otherVolcano")} description={t("otherVolcanoBody")} headingLevel={2} />;
  if (unfinished(run)) return <Loading label={t(run.status === "queued" ? "queued" : "running")} />;
  if (run.status === "failed" || !run.result) return <Alert type="error" header={t("failedTitle")}>{run.error || t("failedBody")}</Alert>;
  return <Done run={run} grid={run.result} v={v} level={Math.min(level, run.levels.length - 1)} onLevel={onLevel} now={now} />;
}

function Done({ run, grid, v, level, onLevel, now }: LevelChoice & { run: FullRun; grid: Grid; v: Volcano; now: number }) {
  const t = useAT();
  const zone = useDisplayZone();
  const mass: [number, number] = [grid.mass_kg.low, grid.mass_kg.high];
  const lines = basis(t, run, v, zone, mass);
  const e = run.eruption;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {run.wind.state === "stale" && <Alert type="warning" header={t("ranOnOldWind")}>{t("ranOnOldWindBody")}</Alert>}
      <FigureStrip
        label={t("figures")}
        items={[
          { label: t("column"), value: columnText(e.column_m), hint: t("aboveSea") },
          { label: t("duration"), value: durationText(t, e.duration_h) },
          { label: t("mass"), value: massText(t, mass), hint: grid.mass_kg.estimated ? t("massEstimated") : t("massGiven") },
          { label: t("wind"), value: run.wind.fetched_at ? formatRelative(run.wind.fetched_at, now) : "—", hint: run.wind.source === "simulated" ? t("simulatedWind") : t("windHint"), tone: run.wind.state === "stale" ? "warn" : undefined },
        ]}
      />
      <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-2">
        <Panel title={t("mapTitle")} actions={<LevelPicker levels={run.levels} level={level} onLevel={onLevel} />}>
          <div className="flex flex-col gap-2 px-4 pb-4 pt-2">
            <ChanceMap key={run.id} run={run} grid={grid} level={level} name={v.display_name} />
            {lines.map((l) => <p key={l} className="text-xs text-fg-muted">{l}</p>)}
            {run.ground === "none" && <p className="text-xs text-fg-muted">{t("noGround")}</p>}
          </div>
        </Panel>
        <Panel title={t("placesTitle")} actions={run.places.length > 0 && <Button size="sm" variant="ghost" onClick={() => save(run, v, lines, t)}><Download aria-hidden className="size-4" />{t("csv")}</Button>}>
          {run.places.length === 0 ? <p className="px-4 pb-4 pt-1 text-sm text-fg-muted">{t("noPlaces")}</p> : <Places run={run} level={level} />}
          <p className="px-4 pb-4 pt-2 text-xs text-fg-muted">{t("arrivalHint")}</p>
        </Panel>
      </div>
      <p className="text-xs text-fg-muted">
        {t("made", { model: run.model_version, members: run.members, time: when(run.created_at, zone) })}
        {run.wind.attribution && <> · <a href={run.wind.attribution_url} target="_blank" rel="noreferrer" className="text-link hover:underline">{run.wind.attribution}</a></>}
      </p>
    </div>
  );
}

const byChance = (level: number) => (a: PlaceForecast, b: PlaceForecast) => (b.chance[level] ?? 0) - (a.chance[level] ?? 0) || b.load_p50 - a.load_p50 || a.distance_km - b.distance_km;

function Places({ run, level }: { run: FullRun; level: number }) {
  const t = useAT();
  const head = "whitespace-nowrap px-2 py-1.5 font-medium first:ps-4 last:pe-4";
  const cell = "px-2 py-1.5 tabular-nums first:ps-4 last:pe-4";
  return (
    <div role="region" aria-label={t("placesTitle")} tabIndex={0} className="max-h-[36rem] overflow-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{t("placesTitle")}</caption>
        <thead className="sticky top-0 bg-surface text-xs text-fg-muted">
          <tr>
            <th scope="col" className={`${head} text-left`}>{t("place")}</th>
            {run.levels.map((l) => <th key={l} scope="col" className={`${head} text-right`}>{levelText(t, l)}</th>)}
            <th scope="col" className={`${head} text-right`}>{t("likelyLoad")}</th>
            <th scope="col" className={`${head} text-right`}>{t("arrival")}</th>
          </tr>
        </thead>
        <tbody>
          {[...run.places].sort(byChance(level)).map((p) => (
            <tr key={p.id} className="border-t border-line">
              <th scope="row" className={`${cell} min-w-28 text-left font-medium`}>
                {p.name}
                <span className="block text-xs font-normal text-fg-muted">{awayText(t, p.distance_km, p.direction_deg)}</span>
              </th>
              {run.levels.map((l, i) => <ChanceCell key={l} percent={p.chance[i] ?? 0} />)}
              <td className={`${cell} whitespace-nowrap text-right`}>
                {loadText(p.load_p50)}
                {p.load_p90 >= 0.1 && <span className="block text-xs text-fg-muted">{t("loadRange", { low: loadText(p.load_p10), high: loadText(p.load_p90) })}</span>}
              </td>
              <td className={`${cell} whitespace-nowrap text-right`}>{p.arrival_min === null ? "—" : arrivalText(p.arrival_min)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function save(run: FullRun, v: Volcano, lines: string[], t: ReturnType<typeof useAT>) {
  const rows: (string | number)[][] = [
    [v.display_name],
    ...lines.map((l) => [l]),
    ["place", "lat", "lon", "distance_km", "direction_deg", ...run.levels.map((l) => `chance_percent_${l}_kg_m2`), "load_p10_kg_m2", "load_p50_kg_m2", "load_p90_kg_m2", "first_arrival_min"],
    ...[...run.places].sort(byChance(0)).map((p) => [p.name, p.lat, p.lon, p.distance_km, p.direction_deg, ...p.chance, p.load_p10, p.load_p50, p.load_p90, p.arrival_min ?? ""]),
  ];
  download(`${t("fileName")}-${v.id}-${run.start.slice(0, 16).replace(/[-:]/g, "")}Z.csv`, toCsv(rows));
}

export function Guidance({ v }: { v: Volcano }) {
  const t = useAT();
  const zone = useDisplayZone();
  return <Alert type={v.validation.validated ? "info" : "warning"} header={t("guidance")}>{`${validationText(t, v, zone)} ${t("guidanceBody")}`}</Alert>;
}
