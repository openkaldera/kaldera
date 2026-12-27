import { useState } from "react";
import { Link } from "react-router";
import { HazardFailed, HazardLegend, HazardToggle, useHazardMaps } from "@openkaldera/registry";
import { Button, EmptyState, ErrorState, FigureStrip, Loading, useNow } from "@openkaldera/ui";
import { CatchmentMap, MapLegend, type MapData } from "../shared/CatchmentMap";
import { LaharPage, useLaharPermissions, useLT } from "../shared/frame";
import { riverLengthKm, SchematicKey } from "../shared/RiverSchematic";
import { mm } from "../shared/ui";
import { alarmOf, riversBySeverity, useLaharData, type LaharData } from "../shared/useLaharData";
import { RiverFacts } from "./RiverFacts";
import { RiverRow } from "./RiverRow";

/** Rows shown at first; every river on alert is shown whatever their number. */
const ROWS = 8;

export function OverviewPage() {
  const t = useLT();
  const q = useLaharData();
  const now = useNow(30_000);
  const body = (() => {
    if (q.noVolcano) return <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />;
    if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
    if (q.pending || !q.data) return <Loading label={t("loading")} />;
    if (q.data.rivers.length === 0) return <NoRivers />;
    return (
      <div className="flex flex-col gap-[var(--d-gap)]">
        <Rivers d={q.data} now={now} />
        <Network d={q.data} />
        <Catchments d={q.data} now={now} />
      </div>
    );
  })();
  return <LaharPage title={t("overviewTitle")}>{body}</LaharPage>;
}

function NoRivers() {
  const t = useLT();
  const perms = useLaharPermissions();
  return (
    <EmptyState
      title={t("noRivers")}
      description={t("noRiversBody")}
      headingLevel={2}
      action={perms.can("lahar.settings.update") ? <Link to="/lahar/settings" className="text-link hover:underline">{t("openSettings")}</Link> : undefined}
    />
  );
}

function Rivers({ d, now }: { d: LaharData; now: number }) {
  const t = useLT();
  const [all, setAll] = useState(false);
  const rivers = riversBySeverity(d);
  const active = rivers.filter((r) => (alarmOf(d, r.id)?.state ?? "normal") !== "normal").length;
  const first = Math.max(active, ROWS);
  const shown = all ? rivers : rivers.slice(0, first);
  const scaleKm = Math.max(...rivers.map((r) => riverLengthKm(d.points.filter((p) => p.river_id === r.id), d.detectors.filter((x) => x.river_id === r.id))));
  return (
    <section aria-labelledby="lh-rivers" className="@container overflow-hidden rounded-xl bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5">
        <div>
          <h2 id="lh-rivers" className="type-heading text-fg">{active > 0 ? t("activeAlerts", { n: active, total: rivers.length }) : t("allNormal")}</h2>
          {active === 0 && <p className="text-xs text-fg-muted">{t("allNormalBody", { n: rivers.length })}</p>}
        </div>
        <SchematicKey kinds={new Set(d.points.map((p) => p.kind))} states={new Set(d.overview.detectors.map((x) => x.state))} />
      </header>
      <ul className="divide-y divide-line">
        {shown.map((r) => <RiverRow key={r.id} d={d} river={r} scaleKm={scaleKm} now={now} />)}
      </ul>
      {rivers.length > first && (
        <div className="border-t border-line px-4 py-2">
          <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("showFewer") : t("showAllRivers", { n: rivers.length })}</Button>
        </div>
      )}
    </section>
  );
}

/** Whether the instruments behind the states above can be trusted, and what waits for a reviewer. */
function Network({ d }: { d: LaharData }) {
  const t = useLT();
  const g = d.overview.gauges;
  const wettest = [...g].sort((a, b) => b.intensity_mm_h - a.intensity_mm_h)[0];
  const gauge = wettest && d.gauges.find((x) => x.id === wettest.gauge_id);
  const silent = g.filter((x) => x.state !== "reporting").length;
  const dets = d.overview.detectors;
  const offline = dets.filter((x) => x.state === "offline").length;
  const pending = d.events.filter((e) => e.status === "pending");
  return (
    <FigureStrip
      label={t("tilesLabel")}
      items={[
        { label: t("tileRainNow"), value: mm(wettest?.intensity_mm_h), unit: t("unitMmH"), hint: gauge ? t("tileRainNowHint", { gauge: gauge.display_name }) : undefined, tone: wettest && wettest.intensity_mm_h >= 20 ? "warn" : "neutral" },
        { label: t("tilePending"), value: pending.length, hint: pending.length ? t("tilePendingHint") : t("tilePendingNone"), tone: pending.length ? "bad" : "neutral", href: pending[0] ? `/lahar/flow?river=${pending[0].river_id}` : undefined },
        { label: t("tileGauges"), value: `${g.length - silent}/${g.length}`, hint: t("tileGaugesHint", { n: silent }), tone: silent ? "warn" : "neutral" },
        { label: t("tileDetectors"), value: `${dets.length - offline}/${dets.length}`, hint: t("tileDetectorsHint", { n: offline }), tone: offline ? "warn" : "neutral" },
      ]}
    />
  );
}

function Catchments({ d, now }: { d: LaharData; now: number }) {
  const t = useLT();
  const [chosen, setChosen] = useState<string | null>(null);
  const hazards = useHazardMaps([d.volcano.id]);
  const [zones, setZones] = useState(true);
  const shown = zones ? hazards.maps : [];
  const river = d.rivers.find((r) => r.id === chosen) ?? riversBySeverity(d)[0]!;
  const data: MapData = { volcano: d.volcano, rivers: d.rivers, alarms: d.overview.alarms, points: d.points, gauges: d.gauges, gaugeStatus: d.overview.gauges, detectors: d.detectors, detectorStatus: d.overview.detectors, events: d.events };
  return (
    <div className="grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <section aria-labelledby="lh-map" className="min-w-0 rounded-xl bg-surface p-4">
        <header className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
          <h2 id="lh-map" className="type-heading text-fg">{t("mapSection")}</h2>
          {hazards.maps.length > 0 && <HazardToggle on={zones} onChange={setZones} />}
        </header>
        <CatchmentMap hazards={shown} now={now} selected={river.id} onSelect={setChosen} data={data} />
        <div className="mt-3 flex flex-col gap-2">
          <MapLegend data={data} now={now} />
          {hazards.failed && <HazardFailed />}
          {hazards.maps.length > 0 && <HazardLegend maps={shown} compact />}
        </div>
      </section>
      <RiverFacts d={d} river={river} onRiver={setChosen} />
    </div>
  );
}
