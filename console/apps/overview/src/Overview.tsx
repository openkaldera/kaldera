import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { categoryLabel, formatNumber, useT, type AppCategory } from "@openkaldera/app-sdk";
import {
  ApiError,
  appendPoll,
  fetchSeries,
  rates,
  useArchiveWatermarks,
  useHealth,
  useIncidentHistory,
  useStreams,
  type HealthReport,
  type Poll,
  type StreamInfo,
} from "@openkaldera/sdk";
import { hasGeo, siteLabel, useNetwork, type NetworkDocument } from "@openkaldera/registry";
import { ChevronRight } from "lucide-react";
import { ageSeconds, ageText, Container, ErrorState, type Freshness, FRESHNESS_TEXT, GeoMap, ListFilter, Loading, type MapLink, type MapPoint, PageHeader, Pager, shortDuration, Sparkline, StatusBadge, StatusGlyph, StatusLegend, Table, Td, textMatches, Th, Timeline, TROUBLE_GROUND, useNow, usePaged, Verdict } from "@openkaldera/ui";
import { overviewMessages } from "./messages";
import { incidentSpans, LAYER_APP, layerStates, siteStates, stationStates, verdict, type StationState } from "./situation";

type T = ReturnType<typeof useT<keyof (typeof overviewMessages)["en"]>>;

function layerName(layer: string): string {
  try {
    return categoryLabel(layer as AppCategory);
  } catch {
    return layer;
  }
}

function verdictText(t: T, v: ReturnType<typeof verdict>): string {
  if (v.status === "unknown") return t("verdictUnknown");
  if (v.blind > 0) return t("verdictBlind", { blind: v.blind, stations: v.stations });
  if (v.late > 0) return t("verdictLate", { late: v.late });
  if (v.open > 0) return t("verdictIncidents", { open: v.open });
  return t("verdictOk", { stations: v.stations });
}

const forbidden = (err: unknown) => err instanceof ApiError && err.status === 403;

/** The situation board: verdict → map beside layers and last 24 h → stations. ?wall=1 for screens. */
export function Overview() {
  const t = useT(overviewMessages);
  const [params] = useSearchParams();
  const wall = params.get("wall") === "1";
  const health = useHealth();
  const net = useNetwork();
  const now = useNow();

  if (health.isPending) return <Loading label={t("loading")} />;
  return (
    <>
      <PageHeader title={t("title")} actions={wall ? undefined : <Link to="?wall=1" className="text-sm font-medium text-link hover:underline">{t("wall")}</Link>} />
      {forbidden(health.error) ? (
        <Verdict status="unknown">{t("healthForbidden")}</Verdict>
      ) : health.isError ? (
        <>
          <Verdict status="unknown">{t("healthUnavailable")}</Verdict>
          <ErrorState error={health.error} onRetry={() => health.refetch()} />
        </>
      ) : (
        <Board report={health.data} doc={net.data} now={now} wall={wall} />
      )}
    </>
  );
}

function Board({ report, doc, now, wall }: { report: HealthReport; doc: NetworkDocument | undefined; now: number; wall: boolean }) {
  const t = useT(overviewMessages);
  const stations = useMemo(() => stationStates(report, now), [report, now]);
  const v = verdict(report, stations);
  return (
    <div className="flex flex-col gap-[var(--d-gap-l)]">
      <div className={wall ? "sticky top-0 z-10 bg-canvas pt-1 [&>*]:mb-0" : "[&>*]:mb-0"}>
        <Verdict
          status={v.status}
          detail={v.lowest ? t("verdictDetailLayer", { layer: layerName(v.lowest) }) : t("verdictDetailNone", { time: shortDuration(ageSeconds(report.at, now) ?? 0) })}
        >
          {verdictText(t, v)}
        </Verdict>
      </div>
      <div className="grid gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Container title={t("map")}>
          <SituationMap doc={doc} report={report} stations={stations} now={now} />
        </Container>
        <div className="flex min-w-0 flex-col gap-[var(--d-gap-l)]">
          <Container title={t("layers")}>
            <LayerList report={report} />
          </Container>
          <Container title={t("incidents")} className="flex-1">
            <IncidentTimeline report={report} now={now} />
            <ArchiveRate />
          </Container>
        </div>
      </div>
      {wall ? <RsamStrip /> : <StationList stations={[...stations.values()]} />}
    </div>
  );
}

/** The six layers from the field up, each with its open incidents; a layer opens the app that owns it. */
function LayerList({ report }: { report: HealthReport }) {
  const t = useT(overviewMessages);
  return (
    <ol aria-label={t("layers")} className="-mx-2">
      {layerStates(report).map((l) => (
        <li key={l.layer}>
          <Link to={LAYER_APP[l.layer]} className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent">
            <StatusGlyph status={l.status} />
            <span className="min-w-0 flex-1 text-fg">{layerName(l.layer)}</span>
            <span className={l.status === "ok" ? "text-fg-muted" : `font-medium ${FRESHNESS_TEXT[l.status]}`}>{t("layerOpen", { count: l.open })}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

const LEGEND: Record<Freshness, "legendOk" | "legendLate" | "legendStopped" | "legendUnknown"> = { ok: "legendOk", late: "legendLate", stopped: "legendStopped", unknown: "legendUnknown" };

function SituationMap({ doc, report, stations, now }: { doc: NetworkDocument | undefined; report: HealthReport; stations: Map<string, StationState>; now: number }) {
  const t = useT(overviewMessages);
  const navigate = useNavigate();
  const { points, links } = useMemo(() => {
    if (!doc) return { points: [] as MapPoint[], links: [] as MapLink[] };
    const sites = siteStates(doc, stations, report);
    const points: MapPoint[] = [];
    for (const s of doc.sites) {
      if (!hasGeo(s.placement) || !sites.has(s.id)) continue;
      const st = sites.get(s.id)!;
      points.push({
        id: s.id,
        name: siteLabel(s),
        kind: s.kind === "station" ? "station" : s.kind === "post" ? "post" : "office",
        lon: s.placement.lon,
        lat: s.placement.lat,
        status: "facility",
        freshness: st.status,
        detail: st.age !== null ? ageText(st.age, st.status) : undefined,
      });
    }
    for (const v of doc.volcanoes) if (hasGeo(v.placement)) points.push({ id: v.id, name: v.display_name, kind: "volcano", lon: v.placement.lon, lat: v.placement.lat, status: "facility" });
    const ids = new Set(points.map((p) => p.id));
    const links: MapLink[] = doc.links.filter((l) => ids.has(l.from_site_id) && ids.has(l.to_site_id)).map((l) => ({ id: l.id, fromId: l.from_site_id, toId: l.to_site_id, kind: l.kind }));
    return { points, links };
    // `now` refreshes the ages in the point names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, report, stations, now]);
  if (points.length === 0) return <p className="text-sm text-fg-muted">{t("mapNoGeo")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <GeoMap label={t("mapLabel")} points={points} links={links} hiddenCount={0} onSelect={(id) => navigate(doc?.volcanoes.some((v) => v.id === id) ? "/network" : `/network/sites/${encodeURIComponent(id)}`)} />
      <StatusLegend label={t("map")} items={(["ok", "late", "stopped", "unknown"] as Freshness[]).filter((s) => points.some((p) => p.freshness === s)).map((s) => ({ status: s, text: t(LEGEND[s]) }))} />
    </div>
  );
}

const LANES = 8;

function IncidentTimeline({ report, now }: { report: HealthReport; now: number }) {
  const t = useT(overviewMessages);
  const history = useIncidentHistory();
  const spans = incidentSpans(report.open, history.data ?? [], now);
  if (spans.length === 0) return <p className="text-sm text-fg-muted">{t("noIncidents")}</p>;
  return (
    <>
      <Timeline
        label={t("incidents")}
        from={now - 24 * 3600_000}
        to={now}
        lanes={spans.slice(0, LANES).map((s) => ({
          key: s.key,
          label: t("incidentLabel", { kind: s.incident.root.kind, id: s.incident.root.id }),
          segments: [
            {
              start: s.start,
              end: s.end,
              status: s.open ? "stopped" : "late",
              label: s.open
                ? t("incidentOpen", { time: shortDuration((now - s.start) / 1000), reason: s.incident.reason })
                : t("incidentResolved", { time: shortDuration((now - (s.end ?? now)) / 1000), duration: shortDuration(((s.end ?? now) - s.start) / 1000), reason: s.incident.reason }),
            },
          ],
        }))}
      />
      {spans.length > LANES && <p className="mt-1 text-xs text-fg-muted">{t("moreIncidents", { count: spans.length - LANES })}</p>}
    </>
  );
}

/** Records archived per second, from the archive's cumulative counter since the page opened. */
function ArchiveRate() {
  const t = useT(overviewMessages);
  const archive = useArchiveWatermarks();
  const polls = useRef<Poll[]>([]);
  const [, bump] = useState(0);
  useEffect(() => {
    if (!archive.data) return;
    const next = appendPoll(polls.current, { at: archive.dataUpdatedAt, counters: { added: archive.data.archive.Added } });
    if (next !== polls.current) {
      polls.current = next;
      bump((n) => n + 1);
    }
  }, [archive.data, archive.dataUpdatedAt]);
  const values = rates(polls.current, "added").map((r) => r.perSecond);
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
      <span className="text-fg-muted">{t("archiveRate")}</span>
      {values.length > 0 ? (
        <span className="flex items-center gap-3">
          <Sparkline values={values} label={t("archiveRate")} width={96} height={24} />
          <span className="font-medium tabular-nums text-fg">{formatNumber(values.at(-1) ?? 0, { maximumFractionDigits: 1 })}</span>
        </span>
      ) : (
        <span className="text-xs text-fg-muted">{t("collecting")}</span>
      )}
    </div>
  );
}

type Window = { start: string; end: string };

function useRsam(): { streams: StreamInfo[]; win: Window } {
  const streams = useStreams();
  const [win] = useState(() => {
    const end = new Date();
    return { start: new Date(end.getTime() - 6 * 3600_000).toISOString(), end: end.toISOString() };
  });
  return { streams: (streams.data ?? []).filter((s) => s.location === "RS" && s.channel === "UXZ"), win };
}

/** A station's RSAM over the window as a small line with its newest value. */
function RsamTrend({ stream: s, win }: { stream: StreamInfo; win: Window }) {
  const t = useT(overviewMessages);
  const q = useQuery({ queryKey: ["situation-rsam", s.sid, win.start], queryFn: () => fetchSeries({ sid: s.sid, start: win.start, end: win.end, maxPoints: 72 }), staleTime: 60_000 });
  const values = (q.data?.points ?? []).map((p) => (p.min + p.max) / 2);
  const text = (v: number) => formatNumber(v, { notation: "compact", maximumFractionDigits: 1 });
  if (values.length === 0) return <span className="text-fg-muted">–</span>;
  return (
    <Link to={`/rsam?station=${encodeURIComponent(s.station)}`} className="inline-flex items-center gap-3 rounded-md hover:underline focus-visible:outline-2 focus-visible:outline-accent">
      <Sparkline values={values} label={t("rsam", { station: s.station })} width={120} height={24} formatValue={text} />
      <span className="w-12 text-end tabular-nums text-fg">{text(values.at(-1)!)}</span>
    </Link>
  );
}

/** On a wall the station table gives way to the RSAM lines, which are read from across the room. */
function RsamStrip() {
  const t = useT(overviewMessages);
  const { streams, win } = useRsam();
  if (streams.length === 0) return null;
  return (
    <Container title={t("rsamTitle")}>
      <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
        {streams.slice(0, 8).map((s) => (
          <li key={s.sid} className="flex items-center justify-between gap-3 text-sm">
            <span className="text-fg-muted">{s.station}</span>
            <RsamTrend stream={s} win={win} />
          </li>
        ))}
      </ul>
    </Container>
  );
}

const HOP_KEY = { gateway: "hop_gateway", ingest: "hop_ingest", archive: "hop_archive" } as const;

function StationList({ stations }: { stations: StationState[] }) {
  const t = useT(overviewMessages);
  const order: Freshness[] = ["stopped", "unknown", "late", "ok"];
  const rows = [...stations].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.key.localeCompare(b.key));
  const [query, setQuery] = useState("");
  const rsam = useRsam();
  const { rows: shown, pager } = usePaged(rows.filter((s) => textMatches(query, `${s.key} ${s.rootCause ?? ""}`)), query);
  return (
    <Container title={t("stations")} actions={<ListFilter count={rows.length} value={query} onChange={setQuery} />} flush>
      <Table label={t("stations")}>
        <thead>
          <tr>
            <Th>{t("station")}</Th>
            <Th>{t("state")}</Th>
            <Th>{t("newest")}</Th>
            <Th>{t("stopsAt")}</Th>
            <Th>{t("rsamTitle")}</Th>
          </tr>
        </thead>
        <tbody>
          {shown.map((s) => {
            const stream = rsam.streams.find((x) => x.network === s.network && x.station === s.station);
            return (
              <tr key={s.key}>
                <Td>
                  <Link to={`/stations/${encodeURIComponent(s.station)}`} className="font-mono font-medium text-link hover:underline">
                    {s.key}
                  </Link>
                </Td>
                <Td>
                  <StatusBadge status={s.status} />
                </Td>
                <Td>{ageText(s.age, s.status)}</Td>
                <Td>
                  {s.stopsAt && t(HOP_KEY[s.stopsAt as keyof typeof HOP_KEY] ?? "hop_archive")}
                  {s.rootCause && <span className="block font-mono text-xs text-fg-muted">{s.rootCause}</span>}
                </Td>
                <Td>{stream && <RsamTrend stream={stream} win={rsam.win} />}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <Pager {...pager} noun={t("stationsNoun")} />
    </Container>
  );
}

/** The situation strip on console home: verdict, the six layers, open incidents, and a way in. */
export function SituationStrip() {
  const t = useT(overviewMessages);
  const health = useHealth();
  const now = useNow();
  if (health.isPending) return <Loading label={t("loading")} />;
  // Those who may not read the platform's health get no strip, rather than a warning about the service.
  if (forbidden(health.error)) return null;
  if (health.isError) return <Verdict status="unknown">{t("healthUnavailable")}</Verdict>;
  const stations = stationStates(health.data, now);
  const v = verdict(health.data, stations);
  return (
    <section aria-labelledby="situation-strip">
      <h2 id="situation-strip" className="sr-only">
        {t("stripTitle")}
      </h2>
      <div role="status" aria-live="polite" className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-5 py-4 ${TROUBLE_GROUND[v.status] ?? "bg-surface"}`}>
        <StatusGlyph status={v.status} size={18} />
        <div className="min-w-0 grow basis-48">
          <p className="text-lg font-semibold leading-snug text-fg">{verdictText(t, v)}</p>
          <p className="text-sm text-fg-muted">{t("stripIncidents", { count: v.open })}</p>
        </div>
        <Link to="/overview" className="text-sm font-medium text-link hover:underline">
          {t("stripOpen")}
        </Link>
      </div>
      <LayerBlocks report={health.data} />
    </section>
  );
}

/** The six layers left to right: a filled block each, with the state's mark, and an arrow to the layer it feeds. */
function LayerBlocks({ report }: { report: HealthReport }) {
  const t = useT(overviewMessages);
  const layers = layerStates(report);
  return (
    <ol aria-label={t("layers")} className="mt-4 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 md:grid-cols-3 xl:grid-cols-6 xl:gap-x-6">
      {layers.map((l, i) => (
        <li key={l.layer} className="relative">
          <Link to={LAYER_APP[l.layer]} data-compact="" className={`flex h-full min-h-14 items-start gap-2.5 rounded-xl px-3.5 py-2.5 hover-tint ${TROUBLE_GROUND[l.status] ?? "bg-surface"}`}>
            <StatusGlyph status={l.status} size={14} className="mt-[3px]" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-fg">{layerName(l.layer)}</span>
              <span className={`block text-sm font-medium ${FRESHNESS_TEXT[l.status]}`}>{t("layerOpen", { count: l.open })}</span>
            </span>
          </Link>
          {i < layers.length - 1 && <ChevronRight aria-hidden className={`absolute -end-5 top-1/2 size-4 -translate-y-1/2 max-xl:hidden ${l.status === "ok" ? "text-fg-subtle" : FRESHNESS_TEXT[l.status]}`} />}
        </li>
      ))}
    </ol>
  );
}
