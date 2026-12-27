/** Is the volcano inflating, deflating or stable? The verdict with the other instruments beside it, the velocities on the map, and what changed. */
import { useState } from "react";
import { Link } from "react-router";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useCurrentApp } from "@openkaldera/app-sdk";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, FigureStrip, KeyValuePairs, ListFilter, Loading, Pager, Table, Td, textMatches, Th, usePaged } from "@openkaldera/ui";
import { useEvents, useModels, useSummary, useVelocities } from "../api/client";
import type { Change, DeformationState, ModelRun, Summary } from "../api/schemas";
import { day, DOWN, plain, pm, radialSigma, signed, UP, volume } from "../shared/format";
import { DfmPage, ExportMenu, RangeControl, ReferenceControl, useDT } from "../shared/frame";
import { downloadCsv } from "../shared/csv";
import { useDfmNetwork } from "../shared/useNetwork";
import { useWorkspace } from "../shared/useWorkspace";
import { VectorMap } from "../shared/VectorMap";

const STATE_KEY: Record<DeformationState, "stateInflating" | "stateDeflating" | "stateStable" | "stateUnknown"> = { inflating: "stateInflating", deflating: "stateDeflating", stable: "stateStable", unknown: "stateUnknown" };
const CHANGES_SHOWN = 6;

export function OverviewPage() {
  const t = useDT();
  const ws = useWorkspace();
  const base = useCurrentApp()?.basePath ?? "/deformation";
  const net = useDfmNetwork();
  const sum = useSummary(ws.win, ws.reference);
  const vel = useVelocities(ws.win, ws.reference);
  const models = useModels();
  const events = useEvents();
  const [query, setQuery] = useState("");
  const velocities = vel.data?.velocities ?? [];
  const { rows: shown, pager } = usePaged(velocities.filter((v) => textMatches(query, v.station)), query);
  const preferred = models.data?.find((m) => m.preferred) ?? null;
  const linkTo = (path: string, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...Object.fromEntries(ws.params), ...extra }).toString();
    return `${base}/${path}${q ? `?${q}` : ""}`;
  };

  const controls = (
    <>
      <RangeControl />
      {net.data && <ReferenceControl stations={net.data.stations} />}
    </>
  );
  const actions = (
    <ExportMenu
      items={[
        { label: t("exportVelocitiesCsv"), disabled: !vel.data, run: () => vel.data && downloadCsv(`velocities-${ws.reference}.csv`, [["station", "ve_mm_yr", "vn_mm_yr", "vu_mm_yr", "se", "sn", "su", "corr_en", "epochs", "from", "to", "reference"], ...vel.data.velocities.map((v) => [v.station, v.ve, v.vn, v.vu, v.se, v.sn, v.su, v.corr_en, v.n_epochs, vel.data!.from, vel.data!.to, vel.data!.reference])]) },
      ]}
    />
  );

  return (
    <DfmPage title={t("overviewTitle")} meta={sum.data && <Freshness s={sum.data} simulated={vel.data?.processing.simulated ?? false} />} controls={controls} actions={actions}>
      {sum.isPending || net.isPending ? (
        <Loading label={t("loading")} />
      ) : sum.isError ? (
        <ErrorState error={sum.error} onRetry={() => sum.refetch()} />
      ) : net.error || !net.data ? (
        <ErrorState error={net.error} onRetry={() => net.refetch()} />
      ) : (
        <div className="flex flex-col gap-[var(--d-gap-l)]">
          <StateStrip s={sum.data} linkTo={linkTo} />

          <div className="grid gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader title={t("mapTitle")} />
              <div className="px-[min(1rem,var(--d-pad))] pb-[min(1rem,var(--d-pad))]">
                {vel.data && vel.data.velocities.length > 0 ? (
                  <VectorMap
                    label={t("mapTitle")}
                    volcano={net.data.volcano}
                    stations={net.data.stations}
                    vectors={vel.data.velocities.map((v) => ({ ...v, corr: v.corr_en }))}
                    source={preferred ? { lon: preferred.source.lon, lat: preferred.source.lat, depth_km: preferred.source.depth_km, label: t("sourceLabel", { depth: plain(preferred.source.depth_km, 1) }) } : null}
                  />
                ) : vel.isPending ? (
                  <Loading label={t("loading")} />
                ) : (
                  <EmptyState title={t("noVelocities")} description={t("noVelocitiesHint")} />
                )}
              </div>
            </Card>
            <div className="flex min-w-0 flex-col gap-[var(--d-gap-l)]">
              <Changes s={sum.data} eventsLink={linkTo("events")} events={events.data?.length ?? 0} />
              <PreferredModel m={preferred} to={linkTo("model", preferred ? { run: preferred.id } : {})} />
            </div>
          </div>

          {vel.data && vel.data.velocities.length > 0 && (
            <Card>
              <CardHeader title={t("velocitiesTitle")} actions={<ListFilter count={velocities.length} value={query} onChange={setQuery} />} />
              <Table label={t("velocitiesTitle")}>
                <thead>
                  <tr>
                    <Th>{t("colStation")}</Th>
                    <Th align="right">{t("colRadial")}</Th>
                    <Th align="right">{t("colUp")}</Th>
                    <Th align="right">{t("colEast")}</Th>
                    <Th align="right">{t("colNorth")}</Th>
                    <Th align="right">{t("colCoverage")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((v) => (
                    <tr key={v.station}>
                      <Td>
                        <Link className="font-medium text-link hover:underline" to={linkTo("gnss", { stations: v.station })}>{v.station}</Link>
                      </Td>
                      <Td align="right">{pm(v.radial, radialSigma(v))}</Td>
                      <Td align="right">{pm(v.vu, v.su)}</Td>
                      <Td align="right">{pm(v.ve, v.se)}</Td>
                      <Td align="right">{pm(v.vn, v.sn)}</Td>
                      <Td align="right"><span className="text-fg-muted">{t("percent", { value: Math.round(v.coverage * 100) })}</span></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              {velocities.length > 25 && <Pager {...pager} noun={t("stationsNoun")} />}
              <p className="px-[min(1rem,var(--d-pad))] py-2.5 text-xs text-fg-muted">{t("unitsNote", { reference: vel.data.reference, engine: vel.data.processing.engine })}</p>
            </Card>
          )}
        </div>
      )}
    </DfmPage>
  );
}

/** How far to trust the page: the age of the newest solution, stations missing from it, and whether it is simulated. */
function Freshness({ s, simulated }: { s: Summary; simulated: boolean }) {
  const t = useDT();
  const { total, reporting, late, stopped } = s.stations;
  return (
    <>
      <span>{s.latest_epoch ? t("latestSolution", { date: day(s.latest_epoch) }) : t("noData")}</span>
      {late + stopped > 0 ? (
        <Badge tone={stopped > 0 ? "bad" : "warn"}>{t("stationsMissing", { n: reporting, total, late, stopped })}</Badge>
      ) : (
        <span>{t("stationsReporting", { n: reporting, total })}</span>
      )}
      {simulated && <Badge tone="warn">{t("simulatedNote")}</Badge>}
    </>
  );
}

function StateStrip({ s, linkTo }: { s: Summary; linkTo: (path: string, extra?: Record<string, string>) => string }) {
  const t = useDT();
  const Icon = s.state === "inflating" ? TrendingUp : s.state === "deflating" ? TrendingDown : Minus;
  const color = s.state === "inflating" ? UP : s.state === "deflating" ? DOWN : "var(--c-fg-muted)";
  const before = s.previous_state === "unknown" ? null : s.previous_state === s.state ? t("stateSame") : t("stateWas", { state: t(STATE_KEY[s.previous_state]).toLowerCase() });
  const measured = s.radial_rate !== null && s.radial_sigma !== null;
  return (
    <div role="status" aria-label={t("stateLabel")}>
      <FigureStrip
        items={[
          {
            lead: true,
            label: t("stateLabel"),
            value: <span className="inline-flex items-center gap-2"><Icon aria-hidden className="size-7 shrink-0" style={{ color }} /><span>{t(STATE_KEY[s.state])}</span></span>,
            unit: measured ? t("stateRate", { rate: pm(s.radial_rate!, s.radial_sigma!) }) : undefined,
            hint: [measured ? null : t("stateNoData"), before].filter(Boolean).join(" ") || undefined,
          },
          s.extension
            ? { label: t("tileBaseline"), value: pm(s.extension.rate, s.extension.sigma), unit: t("unitMmYrShort"), hint: `${s.extension.a} – ${s.extension.b}`, href: linkTo("baselines", { pair: s.extension.baseline }) }
            : { label: t("tileBaseline"), value: "—", hint: t("noData") },
          s.tilt
            ? { label: t("tileTilt"), value: pm(s.tilt.rate, s.tilt.sigma, 3), unit: t("unitUradDay"), hint: s.tilt.station, href: linkTo("tilt", { station: s.tilt.station }) }
            : { label: t("tileTilt"), value: "—", hint: t("noData") },
          s.edm
            ? { label: t("tileEdm"), value: signed(s.edm.rate_mm_per_day, 2), unit: t("unitMmDay"), hint: t("tileEdmHint", { line: s.edm.line }), href: linkTo("surveys", { line: s.edm.line }) }
            : { label: t("tileEdm"), value: "—", hint: t("noData") },
        ]}
      />
    </div>
  );
}

function Changes({ s, eventsLink, events }: { s: Summary; eventsLink: string; events: number }) {
  const t = useDT();
  const [all, setAll] = useState(false);
  const more = s.changes.length - CHANGES_SHOWN;
  return (
    <Card className="flex flex-1 flex-col">
      <CardHeader title={t("changesTitle")} />
      {s.changes.length === 0 ? (
        <p className="px-[min(1rem,var(--d-pad))] text-sm text-fg-muted">{t("changesNone")}</p>
      ) : (
        <ul className="flex flex-col gap-2 px-[min(1rem,var(--d-pad))]">
          {(all ? s.changes : s.changes.slice(0, CHANGES_SHOWN)).map((c, i) => (
            <ChangeItem key={i} c={c} s={s} />
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 px-[min(1rem,var(--d-pad))] py-[min(0.75rem,var(--d-pad))] text-sm">
        <Link className="text-link hover:underline" to={eventsLink}>{t("allEvents", { count: events })}</Link>
        {more > 0 && <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("changesFewer") : t("changesMore", { count: more })}</Button>}
      </div>
    </Card>
  );
}

function PreferredModel({ m, to }: { m: ModelRun | null; to: string }) {
  const t = useDT();
  return (
    <Card>
      <CardHeader title={t("preferredTitle")} description={m ? m.title : t("preferredNone")} />
      <div className="px-[min(1rem,var(--d-pad))] pb-[min(0.75rem,var(--d-pad))] text-sm">
        {m && (
          <KeyValuePairs
            columns={2}
            items={[
              { label: t("depth"), value: t("kmValue", { value: pm(m.source.depth_km, m.source.sigma.depth_km, 2).replace("+", "") }) },
              { label: t("volumeRate"), value: t("volumeValue", { value: `${volume(m.source.dv_m3_per_yr)} ± ${plain(m.source.sigma.dv_m3_per_yr / 1e6, 2)}` }) },
            ]}
          />
        )}
        <Link className="mt-[var(--d-gap-s)] inline-block text-link hover:underline" to={to}>{t("openModel")}</Link>
      </div>
    </Card>
  );
}

function ChangeItem({ c, s }: { c: Change; s: Summary }) {
  const t = useDT();
  const text =
    c.kind === "state_changed"
      ? t("changeState", { state: t(STATE_KEY[s.state]).toLowerCase(), previous: t(STATE_KEY[s.previous_state]).toLowerCase() })
      : c.kind === "rate_up"
        ? t("changeRateUp", { value: signed(c.value ?? 0), previous: signed(c.previous ?? 0) })
        : c.kind === "rate_down"
          ? t("changeRateDown", { value: signed(c.value ?? 0), previous: signed(c.previous ?? 0) })
          : c.kind === "station_stopped"
            ? t("changeStopped", { station: c.station ?? "", date: c.at ? day(c.at) : "—" })
            : c.kind === "station_late"
              ? t("changeLate", { station: c.station ?? "", date: c.at ? day(c.at) : "—" })
              : c.kind === "model_preferred"
                ? t("changeModel", { title: c.title ?? "", volume: volume(c.value ?? 0) })
                : t("changeEvent", { title: c.title ?? "", date: c.at ? day(c.at) : "—" });
  const tone = c.kind === "station_stopped" ? "bg-bad" : c.kind === "station_late" ? "bg-warn" : c.kind === "event" ? "bg-fg-subtle" : "bg-accent";
  return (
    <li className="flex items-start gap-2 text-sm text-fg">
      <span aria-hidden className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${tone}`} />
      <span className="min-w-0 break-words">{text}</span>
    </li>
  );
}
