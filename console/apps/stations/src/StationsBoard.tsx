import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useT } from "@openkaldera/app-sdk";
import { hasGeo, useNetwork } from "@openkaldera/registry";
import { ageSeconds, ageText, BatteryGlyph, Container, ErrorState, type Freshness, FRESHNESS_TEXT, GeoMap, ListFilter, Loading, type MapPoint, PageHeader, Pager, shortDuration, StatusGlyph, StatusLegend, Table, Td, textMatches, Th, usePaged, Verdict } from "@openkaldera/ui";
import { stationsMessages } from "./messages";
import { batteryState, verdict, type StationView } from "./model";
import { ProblemList, stationProblems } from "./flags";
import { useStationViews } from "./stationData";
import { LEGEND } from "./text";

const ORDER: Freshness[] = ["stopped", "late", "unknown", "ok"];
const PAGE = 25;

/** Stations: the answer, then the list with the worst first beside the map. */
export function Stations() {
  const t = useT(stationsMessages);
  const { views, now, pending, error } = useStationViews();
  const net = useNetwork();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const found = views
    .filter((x) => textMatches(query, `${x.code} ${x.site?.display_name ?? ""}`))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.code.localeCompare(b.code));
  const { rows, pager } = usePaged(found, query, PAGE);
  if (pending) return <Loading label={t("loadingStations")} />;
  const v = verdict(views);
  const needs = views.filter((x) => x.state === "stopped").length;
  const late = views.filter((x) => x.state === "late" || x.state === "unknown").length;
  const headline =
    v.status === "unknown" ? t("verdictUnknown") : needs > 0 ? t("verdictStopped", { count: needs }) : late > 0 ? t("verdictLate", { count: late }) : t("verdictOk", { total: v.total });
  const points: MapPoint[] = views
    .filter((x) => x.site && hasGeo(x.site.placement))
    .map((x) => ({
      id: x.code,
      name: x.code,
      kind: "station",
      lon: (x.site!.placement as { lon: number }).lon,
      lat: (x.site!.placement as { lat: number }).lat,
      status: "facility",
      freshness: x.state,
      detail: x.dataAge !== null ? ageText(x.dataAge, x.dataState ?? "ok") : undefined,
    }));
  for (const vol of net.data?.volcanoes ?? []) if (hasGeo(vol.placement)) points.push({ id: vol.id, name: vol.display_name, kind: "volcano", lon: vol.placement.lon, lat: vol.placement.lat, status: "facility" });

  const states = ORDER.filter((state) => views.some((x) => x.state === state));

  return (
    <>
      <PageHeader title={t("stations")} />
      {error && <div className="mb-[var(--d-gap-l)]"><ErrorState error={error} /></div>}
      <Verdict status={v.status} detail={t("verdictDetail", { sending: v.sending, withData: views.filter((x) => x.dataState !== null).length, up: v.agentsUp, agents: v.agents })}>
        {headline}
      </Verdict>
      <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <Container flush title={t("tilesTitle")} actions={<ListFilter count={views.length} value={query} onChange={setQuery} />}>
          {found.length === 0 ? (
            <p role="status" className="px-[var(--d-pad)] pb-[var(--d-pad)] text-sm text-fg-muted">{t(views.length === 0 ? "noStationsRegistered" : "noStationsMatch")}</p>
          ) : (
            <Table label={t("tilesTitle")}>
              <thead>
                <tr>
                  <Th>{t("station")}</Th>
                  <Th>{t("problems")}</Th>
                  <Th align="right">{t("tab_data")}</Th>
                  <Th align="right">{t("sohBattery")}</Th>
                  <Th align="right">{t("agentSeen")}</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => <StationRow key={x.code} view={x} now={now} />)}
              </tbody>
            </Table>
          )}
          {found.length > PAGE && <Pager {...pager} noun={t("stationsNoun")} />}
        </Container>
        {points.length > 0 && (
          <Container title={t("mapTitle")} className="xl:sticky xl:top-4">
            <div className="flex flex-col gap-[var(--d-gap-s)]">
              <GeoMap label={t("mapLabel")} points={points} links={[]} hiddenCount={0} onSelect={(id) => !net.data?.volcanoes.some((v) => v.id === id) && navigate(`/stations/${encodeURIComponent(id)}`)} />
              <StatusLegend label={t("mapTitle")} items={states.map((s) => ({ status: s, text: t(LEGEND[s]) }))} />
            </div>
          </Container>
        )}
      </div>
    </>
  );
}

function StationRow({ view: x, now }: { view: StationView; now: number }) {
  const t = useT(stationsMessages);
  const name = x.site && x.site.display_name !== x.code ? x.site.display_name : "";
  const loud = x.dataState === "stopped" || x.dataState === "late";
  return (
    <tr className="hover:bg-surface-2/60">
      <Td>
        <span className="flex items-baseline gap-2">
          <StatusGlyph status={x.state} />
          <span className="min-w-0">
            <Link to={`/stations/${encodeURIComponent(x.code)}`} className="font-mono font-semibold text-link hover:underline">
              {x.code}
              <span className="sr-only">, {t(LEGEND[x.state])}</span>
            </Link>
            {name && <span className="block max-w-40 truncate text-xs text-fg-muted" title={name}>{name}</span>}
          </span>
        </span>
      </Td>
      <Td className="min-w-48"><ProblemList items={stationProblems(t, x, now)} max={3} /></Td>
      <Td align="right" className="whitespace-nowrap">
        <span className={loud ? FRESHNESS_TEXT[x.dataState!] : "text-fg-muted"}>{x.dataState ? ageText(x.dataAge, x.dataState) : "–"}</span>
      </Td>
      <Td align="right" className="whitespace-nowrap">{x.soh ? <BatteryGlyph volts={x.soh.battery_v} state={batteryState(x.soh)} /> : <span className="text-fg-muted">–</span>}</Td>
      <Td align="right" className="whitespace-nowrap text-fg-muted">
        {!x.agent ? "–" : x.agentState === "unknown" ? t("never") : t("ago", { time: shortDuration(ageSeconds(x.agent.last_seen, now) ?? 0) })}
      </Td>
    </tr>
  );
}
