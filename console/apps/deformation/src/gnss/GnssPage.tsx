/**
 * How has each station moved? North, east and up on one time axis for up to four stations, with the fitted
 * trajectory, outliers and every event; the velocity over the window beside it. All processing (reference frame,
 * trend and offset removal, outlier flags, fits) is the service's; the page chooses and draws.
 */
import { useMemo, useRef, useState } from "react";
import { Flag, SlidersHorizontal } from "lucide-react";
import { displayZone, zoneLabel } from "@openkaldera/app-sdk";
import { Button, buttonClass, EmptyState, ErrorState, FigureButton, Loading, Menu, PanelSection, Table, Td, Th } from "@openkaldera/ui";
import { useEvents, useSolutionsMany, useVelocities } from "../api/client";
import { REMOVABLE, type DeformationEvent, type Removable, type Solutions, type VelocitiesResponse, type Velocity } from "../api/schemas";
import { EventDialog } from "../events/EventDialog";
import { day, dayTime, MAX_COMPARE, plain, pm, radialSigma, signed, STATION_COLORS } from "../shared/format";
import { DfmWorkspace, ExportMenu, RangeControl, ReferenceControl, StationPicker, useDfmPermissions, useDT } from "../shared/frame";
import { downloadCsv } from "../shared/csv";
import { TimePanels, type Panel, type TimeMark } from "../shared/TimePanels";
import { useDfmNetwork } from "../shared/useNetwork";
import { useWorkspace } from "../shared/useWorkspace";

const SHOW = ["sigma", "outliers", "fit"] as const;
type Show = (typeof SHOW)[number];
const SHOW_KEY = { sigma: "showSigma", outliers: "showOutliers", fit: "showFit" } as const;
const PART_KEY = { trend: "removeTrend", seasonal: "removeSeasonal", steps: "removeSteps" } as const;

/** Colours follow stations, not their position in the list: a station keeps its colour while others come and go. */
function useStableColors(selected: string[]) {
  const assigned = useRef(new Map<string, string>());
  const map = assigned.current;
  for (const k of [...map.keys()]) if (!selected.includes(k)) map.delete(k);
  for (const s of selected) {
    if (map.has(s)) continue;
    const free = STATION_COLORS.find((c) => ![...map.values()].includes(c));
    map.set(s, free ?? STATION_COLORS[0]!);
  }
  return (s: string) => map.get(s);
}

export function marksFor(events: DeformationEvent[] | undefined, stations: string[]): TimeMark[] {
  return (events ?? [])
    .filter((e) => e.stations.length === 0 || e.stations.some((s) => stations.includes(s)))
    .map((e) => ({ id: e.id, at: Date.parse(e.at), label: e.stations.length ? `${e.title} (${e.stations.join(", ")})` : e.title, step: e.step }));
}

export function GnssPage() {
  const t = useDT();
  const ws = useWorkspace();
  const net = useDfmNetwork();
  const perms = useDfmPermissions();
  const events = useEvents();
  const [marking, setMarking] = useState(false);

  const all = net.data?.monitoring.map((s) => s.code) ?? [];
  const fromUrl = (ws.params.get("stations") ?? "").split(",").filter((s) => all.includes(s));
  const selected = fromUrl.length ? fromUrl.slice(0, MAX_COMPARE) : all.slice(0, 1);
  const remove = (ws.params.get("remove") ?? "").split(",").filter((r): r is Removable => (REMOVABLE as readonly string[]).includes(r));
  const hidden = new Set((ws.params.get("hide") ?? "").split(",").filter(Boolean));
  const show = (s: Show) => !hidden.has(s);
  const colorOf = useStableColors(selected);

  const sols = useSolutionsMany(selected, ws.win, ws.reference, remove);
  const vel = useVelocities(ws.win, ws.reference, remove.includes("seasonal"));
  const data = sols.map((q) => q.data).filter((d): d is Solutions => !!d);
  const pending = sols.some((q) => q.isPending);
  const failed = sols.find((q) => q.isError);
  const start = Date.parse(ws.range.from);
  const end = Date.parse(ws.range.to);

  const panels: Panel[] = useMemo(() => {
    const comp = (k: "n" | "e" | "u", label: string): Panel => ({
      id: k,
      label,
      unit: t("unitMm"),
      series: data.map((d) => ({
        id: d.station,
        label: d.station,
        color: colorOf(d.station) ?? STATION_COLORS[0]!,
        t: d.t.map(Date.parse),
        y: d[k],
        sigma: d[`s${k}` as "sn" | "se" | "su"],
        outlier: d.outlier,
        provisional: d.product.map((p) => p === "rapid"),
        fitted: show("fit") && d[`fitted_${k}` as "fitted_n"].length ? d[`fitted_${k}` as "fitted_n"] : undefined,
      })),
    });
    return [comp("n", t("north")), comp("e", t("east")), comp("u", t("up"))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.map((d) => `${d.station}${d.t.length}${d.removed.join()}${d.reference}`).join("|"), hidden.size, ws.params.get("hide")]);

  const marks = marksFor(events.data, [...selected, ws.reference]);
  const toggleList = (key: string, list: string[], item: string) => ws.set({ [key]: (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]).join(",") });

  const part = (r: Removable) => t(PART_KEY[r]).toLowerCase();
  const controls = (
    <>
      <RangeControl />
      {net.data && <ReferenceControl stations={net.data.stations} />}
      <StationPicker label={t("stations")} stations={all} selected={selected} onChange={(s) => ws.set({ stations: s.join(",") })} max={MAX_COMPARE} colorOf={colorOf} />
      <Menu
        label={t("display")}
        className={buttonClass("ghost", "sm")}
        items={[
          ...SHOW.map((s) => ({ key: s, label: t(SHOW_KEY[s]), checked: show(s), toggle: true, onSelect: () => toggleList("hide", [...hidden], s) })),
          ...REMOVABLE.map((r, i) => ({ key: r, label: t("removePart", { part: part(r) }), checked: remove.includes(r), toggle: true, rule: i === 0, onSelect: () => toggleList("remove", remove, r) })),
        ]}
      >
        <SlidersHorizontal aria-hidden className="size-4" />
        {t("display")}
      </Menu>
    </>
  );
  const actions = (
    <>
      {perms.can("deformation.annotations.update") && (
        <Button size="sm" variant="secondary" onClick={() => setMarking(true)}>
          <Flag aria-hidden className="size-4" />
          {t("markEvent")}
        </Button>
      )}
      <ExportMenu
        items={[
          { label: t("exportSeriesCsv"), disabled: data.length === 0, run: () => downloadCsv(`gnss-${selected.join("-")}-${ws.reference}.csv`, seriesRows(data)) },
          { label: t("exportVelocitiesCsv"), disabled: !vel.data, run: () => vel.data && downloadCsv(`velocities-${ws.reference}.csv`, [["station", "ve_mm_yr", "vn_mm_yr", "vu_mm_yr", "se", "sn", "su", "radial", "from", "to", "reference"], ...vel.data.velocities.map((v) => [v.station, v.ve, v.vn, v.vu, v.se, v.sn, v.su, v.radial, vel.data!.from, vel.data!.to, vel.data!.reference])]) },
        ]}
      />
    </>
  );
  const velocities = vel.data?.velocities ?? [];
  const busy = sols.some((q) => q.isFetching) || vel.isFetching;
  const chartTitle = t("gnssChartTitle", { stations: selected.join(", "), reference: ws.reference });

  return (
    <DfmWorkspace title={t("navGnss")} about={{ question: t("gnssQuestion"), body: t("gnssDescription") }} actions={actions} controls={controls} busy={busy}>
      {net.isPending ? (
        <Loading label={t("loading")} />
      ) : net.error ? (
        <ErrorState error={net.error} onRetry={() => net.refetch()} />
      ) : (
        <div className="grid gap-[var(--d-gap)] lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-0">
          <section aria-label={chartTitle} className="min-w-0 rounded-xl bg-surface p-[min(1rem,var(--d-pad))] lg:flex lg:min-h-0 lg:flex-col lg:rounded-none">
            <header className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="text-sm font-semibold text-fg">{chartTitle}</h2>
              {remove.length > 0 && <p className="text-xs text-fg-muted">{t("gnssRemoved", { parts: remove.map(part).join(", ") })}</p>}
              <div data-figure-actions className="ms-auto">
                <FigureButton title={chartTitle} />
              </div>
            </header>
            <div className="min-w-0 lg:min-h-0 lg:flex-1">
              {failed ? (
                <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
              ) : pending && data.length === 0 ? (
                <Loading label={t("loading")} />
              ) : data.every((d) => d.t.length === 0) ? (
                <EmptyState title={t("noSolutions")} description={t("noSolutionsHint")} />
              ) : (
                <TimePanels title={chartTitle} panels={panels} marks={marks} start={start} end={end} onZoom={ws.setSpan} panelHeight={190} showSigma={show("sigma")} showOutliers={show("outliers")} fill />
              )}
            </div>
          </section>
          <aside aria-label={t("velocitiesTitle")} className="min-w-0 rounded-xl bg-surface lg:min-h-0 lg:overflow-y-auto lg:rounded-none lg:border-s lg:border-line">
            {vel.isError ? (
              <div className="p-[min(1rem,var(--d-pad))]"><ErrorState error={vel.error} onRetry={() => vel.refetch()} /></div>
            ) : !vel.data ? (
              <Loading label={t("loading")} />
            ) : (
              <>
                <VelocityTable stations={selected} vel={vel.data} colorOf={colorOf} />
                {data.some((d) => d.processing.simulated) && <p className="px-[var(--d-pad)] pb-2 text-xs font-medium text-warn">{t("simulatedNote")}</p>}
                {selected.map((s) => {
                  const v = velocities.find((x) => x.station === s) ?? null;
                  const sol = data.find((d) => d.station === s) ?? null;
                  return (
                    <PanelSection key={`${s}-${selected.length === 1}`} title={t("detailsOf", { station: s })} defaultOpen={selected.length === 1}>
                      {v && <VelocityDetails v={v} events={events.data ?? []} />}
                      {sol && sol.t.length > 0 && <Quality sol={sol} />}
                      {!v && !sol?.t.length && <p className="text-xs text-fg-muted">{t("noData")}</p>}
                    </PanelSection>
                  );
                })}
              </>
            )}
          </aside>
        </div>
      )}
      {marking && net.data && <EventDialog open onClose={() => setMarking(false)} initial={{ stations: selected }} stations={net.data.stations.map((s) => s.code)} />}
    </DfmWorkspace>
  );
}

const FACTS = "grid grid-cols-[auto_minmax(0,1fr)] gap-x-[var(--d-gap)] gap-y-1.5 text-xs [&_dd]:text-end [&_dd]:tabular-nums [&_dt]:text-fg-muted";

function VelocityTable({ stations, vel, colorOf }: { stations: string[]; vel: VelocitiesResponse; colorOf: (s: string) => string | undefined }) {
  const t = useDT();
  return (
    <div className="py-[min(1rem,var(--d-pad))]">
      <h2 className="px-[var(--d-pad)] pb-1 text-sm font-semibold text-fg">{t("velocityHeading")}</h2>
      <Table label={t("velocityHeading")}>
        <thead>
          <tr>
            <Th>{t("colStation")}</Th>
            <Th align="right">{t("north")}</Th>
            <Th align="right">{t("east")}</Th>
            <Th align="right">{t("up")}</Th>
          </tr>
        </thead>
        <tbody>
          {stations.map((s) => {
            const v = vel.velocities.find((x) => x.station === s);
            const why = vel.skipped.find((x) => x.station === s)?.reason;
            return (
              <tr key={s}>
                <Td>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: colorOf(s) }} />
                    {s}
                  </span>
                </Td>
                {v ? (
                  <>
                    <Rate v={v.vn} sigma={v.sn} />
                    <Rate v={v.ve} sigma={v.se} />
                    <Rate v={v.vu} sigma={v.su} />
                  </>
                ) : (
                  <Td colSpan={3} align="right"><span className="text-xs text-fg-muted">{t(why === "reference_station" ? "skippedReference" : why === "too_few_epochs" ? "skippedFew" : "noData")}</span></Td>
                )}
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}

function Rate({ v, sigma }: { v: number; sigma: number }) {
  return (
    <Td align="right">
      <span className="font-semibold">{signed(v)}</span>
      <span className="block text-xs text-fg-muted">{`± ${plain(sigma)}`}</span>
    </Td>
  );
}

function VelocityDetails({ v, events }: { v: Velocity; events: DeformationEvent[] }) {
  const t = useDT();
  const az = ((Math.atan2(v.ve, v.vn) * 180) / Math.PI + 360) % 360;
  return (
    <>
      <dl className={FACTS}>
        <dt>{t("horizontal")}</dt>
        <dd>{t("speedAz", { speed: plain(Math.hypot(v.ve, v.vn)), az: Math.round(az) })}</dd>
        <dt>{t("colRadial")}</dt>
        <dd>{pm(v.radial, radialSigma(v))}</dd>
        <dt>{t("wrmsNeu")}</dt>
        <dd>{t("wrmsValue", { e: plain(v.wrms_e), n: plain(v.wrms_n), u: plain(v.wrms_u) })}</dd>
        <dt>{t("colCoverage")}</dt>
        <dd>{t("coverageDays", { value: Math.round(v.coverage * 100), count: v.n_epochs })}</dd>
      </dl>
      {v.steps.length > 0 && (
        <>
          <h4 className="mt-[var(--d-gap)] text-xs font-medium text-fg">{t("stepsEstimated")}</h4>
          <ul className="mt-1 space-y-1 text-xs">
            {v.steps.map((s) => (
              <li key={s.at}>
                <span className="text-fg">{events.find((e) => e.id === s.event_id)?.title ?? day(s.at)}</span>
                <span className="block tabular-nums text-fg-muted">{t("stepValue", { e: signed(s.e), n: signed(s.n), u: signed(s.u) })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Quality({ sol }: { sol: Solutions }) {
  const t = useDT();
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
  const p = sol.processing;
  return (
    <>
      <h4 className="mt-[var(--d-gap)] text-xs font-medium text-fg">{t("qualityTitle")}</h4>
      <dl className={`mt-1.5 ${FACTS}`}>
        <dt>{t("fixRate")}</dt>
        <dd>{t("percent", { value: Math.round(median(sol.fix_rate) * 100) })}</dd>
        <dt>{t("phaseRms")}</dt>
        <dd>{t("mmValue", { value: plain(median(sol.rms_mm)) })}</dd>
        <dt>{t("satellites")}</dt>
        <dd>{median(sol.satellites)}</dd>
      </dl>
      <p className="mt-[var(--d-gap)] text-xs text-fg-muted">{t("provenance", { engine: p.engine, version: p.engine_version, hours: p.session_hours, frame: p.reference_frame, orbits: p.products.orbits, at: dayTime(p.processed_at), zone: zoneLabel(displayZone(), Date.parse(p.processed_at)) })}</p>
    </>
  );
}

function seriesRows(data: Solutions[]): unknown[][] {
  const head = ["date", "station", "reference", "east_mm", "north_mm", "up_mm", "sigma_east_mm", "sigma_north_mm", "sigma_up_mm", "outlier", "product", "fix_rate", "rms_mm", "satellites", "fitted_east_mm", "fitted_north_mm", "fitted_up_mm", "removed", "engine"];
  return [head, ...data.flatMap((d) => d.t.map((tm, i) => [tm.slice(0, 10), d.station, d.reference, d.e[i], d.n[i], d.u[i], d.se[i], d.sn[i], d.su[i], d.outlier[i] ? 1 : 0, d.product[i], d.fix_rate[i], d.rms_mm[i], d.satellites[i], d.fitted_e[i] ?? "", d.fitted_n[i] ?? "", d.fitted_u[i] ?? "", d.removed.join(" "), `${d.processing.engine} ${d.processing.engine_version}`]))];
}
