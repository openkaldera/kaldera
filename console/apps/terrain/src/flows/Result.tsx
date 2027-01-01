import { useState } from "react";
import { Download } from "lucide-react";
import { useDisplayZone } from "@openkaldera/app-sdk";
import { ChanceCell } from "@openkaldera/registry";
import { Alert, Button, download, EmptyState, ErrorState, FigureStrip, Loading, Panel, SegmentedControl, toCsv } from "@openkaldera/ui";
import { unfinished, useRun, type FullRun, type Run, type RunMap, type Scenario, type Summary, type Volcano } from "../api";
import { useTT } from "../messages";
import { byChance } from "../model";
import { groundText, kmSpan, kmText, minutesText, one, startText, validationText, volumesText, when, whole } from "../texts";
import { FlowMap } from "./FlowMap";

type Props = { s: Scenario; v: Volcano; names: ReadonlyMap<string, string>; onMaps: () => void };
export type Layer = "flow" | "surge";

export function Result({ run, ...p }: Props & { run: Run | null }) {
  const t = useTT();
  if (!run) return <EmptyState title={t("noRun")} description={t("noRunBody")} headingLevel={2} />;
  if (unfinished(run)) return <Loading label={t(run.status === "queued" ? "queued" : "running")} />;
  if (run.status === "failed") return <Alert type="error" header={t("failedTitle")} action={<Button size="sm" onClick={p.onMaps}>{t("openMaps")}</Button>}>{run.error || t("failedBody")}</Alert>;
  return <Loaded id={run.id} {...p} />;
}

function Loaded({ id, ...p }: Props & { id: string }) {
  const t = useTT();
  const q = useRun(id);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data?.result || !q.data.summary) return <Loading label={t("loading")} />;
  return <Done run={q.data} map={q.data.result} sum={q.data.summary} {...p} />;
}

function Done({ run, map, sum, s, v, names }: Props & { run: FullRun; map: RunMap; sum: Summary }) {
  const t = useTT();
  const zone = useDisplayZone();
  const [layer, setLayer] = useState<Layer>("flow");
  const [low, mid, high] = sum.runout_m;
  const lines = [
    `${s.title} · ${t(`kind_${run.flow.kind}`)}, ${volumesText(t, run.flow.volume_m3)}, ${startText(t, run.flow, names)}`,
    `${t("guidance")}. ${validationText(t, v, zone)}`,
    groundText(t, sum.ground),
  ];
  const surge = map.surge !== null;
  return (
    <>
      {sum.left_percent > 0 && <Alert type="warning" header={t("leftTitle")}>{t("leftBody", { percent: sum.left_percent, km: one(sum.ground.half_km) })}</Alert>}
      <FigureStrip
        label={t("figures")}
        items={[
          { label: t("runout"), value: kmText(mid), hint: t("runoutHint", { low: kmText(low), high: kmText(high) }) },
          { label: t("placesReached"), value: t("ofMany", { n: sum.places.filter((p) => p.chance >= 5).length, all: sum.places.length }), hint: t("fromFive") },
          { label: t("valleysReached"), value: t("ofMany", { n: sum.rivers.filter((r) => r.chance >= 5).length, all: sum.rivers.length }), hint: t("fromFive") },
        ]}
      />
      <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title={t(layer === "flow" ? "mapFlow" : "mapSurge")}
          actions={surge && <SegmentedControl size="xs" label={t("layer")} value={layer} onChange={setLayer} options={[{ value: "flow", label: t("layerFlow") }, { value: "surge", label: t("layerSurge") }]} />}
        >
          <div className="flex flex-col gap-2 px-4 pb-4 pt-2">
            <FlowMap run={run} map={map} sum={sum} layer={layer} v={v} />
            {lines.map((l) => <p key={l} className="text-xs text-fg-muted">{l}</p>)}
          </div>
        </Panel>
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          <Panel title={t("valleysTitle")}>{sum.rivers.length === 0 ? <p className="px-4 pb-4 pt-1 text-sm text-fg-muted">{t("noValleys")}</p> : <Valleys sum={sum} />}</Panel>
          <Panel title={t("placesTitle")} actions={sum.places.length > 0 && <Button size="sm" variant="ghost" onClick={() => save(run, sum, v, lines, t)}><Download aria-hidden className="size-4" />{t("csv")}</Button>}>
            {sum.places.length === 0 ? <p className="px-4 pb-4 pt-1 text-sm text-fg-muted">{t("noPlaces")}</p> : <Places sum={sum} surge={surge} />}
            <p className="px-4 pb-4 pt-2 text-xs text-fg-muted">{t("arrivalHint")}</p>
          </Panel>
        </div>
      </div>
      <p className="text-xs text-fg-muted">{t("made", { model: run.model_version, members: sum.members, time: when(run.created_at, zone) })}</p>
    </>
  );
}

const head = "whitespace-nowrap px-2 py-1.5 font-medium first:ps-4 last:pe-4";
const cell = "px-2 py-1.5 tabular-nums first:ps-4 last:pe-4";

function Valleys({ sum }: { sum: Summary }) {
  const t = useTT();
  return (
    <table className="mb-2 w-full text-sm">
      <caption className="sr-only">{t("valleysTitle")}</caption>
      <thead className="text-xs text-fg-muted">
        <tr>
          <th scope="col" className={`${head} text-left`}>{t("valley")}</th>
          <th scope="col" className={`${head} text-right`}>{t("chance")}</th>
          <th scope="col" className={`${head} text-right`}>{t("downTo")}</th>
        </tr>
      </thead>
      <tbody>
        {[...sum.rivers].sort((a, b) => b.chance - a.chance || a.name.localeCompare(b.name)).map((r) => (
          <tr key={r.id} className="border-t border-line">
            <th scope="row" className={`${cell} text-left font-medium`}>{r.name}</th>
            <ChanceCell percent={r.chance} />
            <td className={`${cell} whitespace-nowrap text-right`}>{r.furthest_km ? kmSpan(r.furthest_km) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Places({ sum, surge }: { sum: Summary; surge: boolean }) {
  const t = useTT();
  return (
    <div role="region" aria-label={t("placesTitle")} tabIndex={0} className="max-h-[32rem] overflow-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{t("placesTitle")}</caption>
        <thead className="sticky top-0 bg-surface text-xs text-fg-muted">
          <tr>
            <th scope="col" className={`${head} text-left`}>{t("place")}</th>
            <th scope="col" className={`${head} text-right`}>{t("layerFlow")}</th>
            {surge && <th scope="col" className={`${head} text-right`}>{t("layerSurge")}</th>}
            <th scope="col" className={`${head} text-right`}>{t("arrival")}</th>
          </tr>
        </thead>
        <tbody>
          {[...sum.places].sort(byChance).map((p) => (
            <tr key={`${p.kind}:${p.id}`} className="border-t border-line">
              <th scope="row" className={`${cell} min-w-28 text-left font-medium`}>
                {p.name}
                <span className="block text-xs font-normal text-fg-muted">{[p.river, p.population !== null && t("people", { n: whole(p.population) })].filter(Boolean).join(" · ")}</span>
              </th>
              {p.covered ? <ChanceCell percent={p.chance} /> : <td className={`${cell} text-right text-xs text-fg-muted`}>{t("offMap")}</td>}
              {surge && (p.covered && p.surge !== null ? <ChanceCell percent={p.surge} /> : <td className={`${cell} text-right text-fg-muted`}>—</td>)}
              <td className={`${cell} whitespace-nowrap text-right`}>{p.arrival_min ? minutesText(t, p.arrival_min) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function save(run: Run, sum: Summary, v: Volcano, lines: string[], t: ReturnType<typeof useTT>) {
  const rows: (string | number)[][] = [
    [v.display_name],
    ...lines.map((l) => [l]),
    ["place", "lat", "lon", "river", "population", "on_map", "flow_chance_percent", "ash_cloud_chance_percent", "arrival_fastest_min", "arrival_slowest_min"],
    ...[...sum.places].sort(byChance).map((p) => [p.name, p.lat, p.lon, p.river, p.population ?? "", p.covered ? "yes" : "no", p.covered ? p.chance : "", p.covered ? (p.surge ?? "") : "", p.arrival_min?.[0] ?? "", p.arrival_min?.[1] ?? ""]),
  ];
  download(`${t("fileName")}-${v.id}-${run.created_at.slice(0, 16).replace(/[-:]/g, "")}Z.csv`, toCsv(rows));
}
