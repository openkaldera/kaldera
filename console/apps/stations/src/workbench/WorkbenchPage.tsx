import { useMemo, useState } from "react";
import { ExternalLink, Pause, Play } from "lucide-react";
import { useSearchParams } from "react-router";
import { formatRelative, useT } from "@openkaldera/app-sdk";
import {
  useAgentRequests,
  useFleetStations,
  useLogLines,
  useLogServices,
  usePermissions,
  usePlatformPermissions,
  useRecentReadings,
  useStationStatus,
  resourceName,
  type StationRow,
} from "@openkaldera/sdk";
import { NO_VOLCANO } from "@openkaldera/registry";
import { Button, EmptyState, ErrorState, IconButton, Loading, Select, StatusGlyph, StatusIndicator, useNow, Workspace } from "@openkaldera/ui";
import { stationsMessages } from "../messages";
import { FullLogs } from "../StationLogs";
import { Channels } from "./Channels";
import { agentChecks, PROBLEM_SECONDS, readingWindow, type CheckId } from "./checks";
import { Inspector, type InspectorTab } from "./Inspector";
import { buildStream, newestOf, type StreamEntry } from "./stream";
import { StreamPane, type Span } from "./StreamPane";

const LIMIT = 500;
const REFRESH_MS = 3_000;

/** Everything to watch while building or repairing a station's agent, on one page: what works, a live stream of its requests and log, the detail of any of them, and its readings. */
export function WorkbenchPage() {
  const t = useT(stationsMessages);
  const status = useStationStatus();
  const [params, setParams] = useSearchParams();
  const stations = status.data?.stations ?? [];
  const asked = params.get("station");
  const station = asked ? stations.find((s) => s.station_id === asked) : (stations.find((s) => s.status === "online") ?? stations[0]);
  const perms = usePermissions(station?.name || resourceName("station", NO_VOLCANO, station?.station_id ?? ""), ["logs.agentRequests.list", "logs.stations.request"]);
  const platform = usePlatformPermissions(["logs.lines.read"]);
  const choose = (id: string) => setParams({ station: id }, { replace: true });

  const picker = stations.length > 0 && (
    <>
      <Select
        aria-label={t("station")}
        width="auto"
        value={station?.station_id ?? ""}
        placeholder={t("workbenchPick")}
        onChange={(e) => choose(e.target.value)}
        options={stations.map((s) => ({ value: s.station_id, label: s.station_id }))}
      />
      {station && (
        <span className="flex items-center gap-2 text-sm text-fg-muted">
          <StatusIndicator status={station.status} />
          {station.status !== "never_seen" && <span className="max-sm:hidden">{t("agentLastSeen", { version: station.agent_version || "–", when: formatRelative(station.last_seen) })}</span>}
        </span>
      )}
    </>
  );
  const own = () => window.open(window.location.href, "", "popup,width=960,height=1000");

  return (
    <Workspace
      title={t("workbenchTitle")}
      about={{ question: t("workbenchQuestion"), body: t("workbenchAbout") }}
      controls={picker}
      actions={
        station && (
          <>
            <FullLogs station={station} requestReason={perms.reason("logs.stations.request")} />
            <IconButton icon={ExternalLink} label={t("workbenchOwnWindow")} onClick={own} />
          </>
        )
      }
    >
      {status.isPending || (station && perms.pending) ? (
        <Loading label={t("loadingStations")} />
      ) : status.isError ? (
        <ErrorState error={status.error} onRetry={() => status.refetch()} />
      ) : !station ? (
        <EmptyState headingLevel={2} title={asked ? t("stationNotFound") : t("noStationsRegistered")} description={asked ? t("noStationCalledIs", { id: asked }) : t("stationsAppearHereOnce")} />
      ) : !perms.can("logs.agentRequests.list") ? (
        <EmptyState headingLevel={2} title={t("workbenchForbidden")} description={perms.reason("logs.agentRequests.list") ?? ""} />
      ) : (
        <Bench key={station.station_id} station={station} canReadLogs={platform.can("logs.lines.read")} />
      )}
    </Workspace>
  );
}

function Bench({ station, canReadLogs }: { station: StationRow; canReadLogs: boolean }) {
  const t = useT(stationsMessages);
  const now = useNow(1000);
  const id = station.station_id;
  const seconds = readingWindow(station.sample_interval_ms);
  const [span, setSpan] = useState<Span>("900");
  const [fold, setFold] = useState(true);
  const [clearedAt, setClearedAt] = useState(0);
  const [frozen, setFrozen] = useState<{ stream: StreamEntry[]; at: number } | null>(null);
  const [tab, setTab] = useState<InspectorTab>("checks");
  const [chosen, setChosen] = useState<StreamEntry | null>(null);

  const live = { limit: LIMIT, refetchInterval: REFRESH_MS };
  const requests = useAgentRequests(id, "all", Number(span), live);
  const problems = useAgentRequests(id, "problems", PROBLEM_SECONDS);
  const lines = useLogLines({ stations: [id], lastSeconds: Number(span) }, LIMIT, { refetchInterval: REFRESH_MS, enabled: canReadLogs });
  const services = useLogServices({ stations: [id], lastSeconds: 86_400 }, { enabled: canReadLogs });
  const series = useRecentReadings(id, station.channels.map((c) => c.id), seconds);
  const fleet = useFleetStations(true, 5_000);

  const known = problems.isError ? undefined : problems.data?.requests;
  const reported = fleet.data?.find((s) => s.station_id === id);
  const checks = agentChecks({ station, parts: reported, problems: known, latest: newestOf(series), logServices: services.data, now });

  const asked = requests.data?.requests;
  const logLines = canReadLogs ? lines.lines : undefined;
  const stream = useMemo(() => {
    const after = <T extends { time: string }>(xs: T[] | undefined) => (xs ?? []).filter((x) => Date.parse(x.time) > clearedAt);
    return buildStream(after(asked), after(logLines), fold);
  }, [asked, logLines, fold, clearedAt]);
  const shown = frozen?.stream ?? stream;
  // A chosen entry keeps growing while more join it, and stays open once it has left the stream.
  const selected = chosen && (shown.find((e) => e.key === chosen.key) ?? chosen);

  const select = (e: StreamEntry) => {
    setChosen(e);
    setTab("details");
  };
  const toRequest = (requestId: string) => {
    const e = buildStream((asked ?? []).concat(known ?? []).filter((r) => r.request_id === requestId).slice(0, 1), [], false)[0];
    if (e) select(e);
    return !!e;
  };
  const toCheck = (check: CheckId) => {
    setTab("checks");
    document.getElementById(`check-${check}`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--d-gap-s)] lg:min-h-0 lg:flex-1 lg:gap-0">
      <ul aria-label={t("checkTitle")} className="flex shrink-0 flex-wrap gap-1.5 lg:border-b lg:border-line lg:bg-surface lg:px-4 lg:py-2">
        {checks.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => toCheck(c.id)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium ${c.state === "stopped" ? "bg-bad-soft text-bad" : c.state === "late" ? "bg-warn-soft text-warn" : "bg-tonal text-fg hover:bg-tonal-hover"}`}
            >
              <StatusGlyph status={c.state} size={10} />
              {t(`check_${c.id}`)}
              <span className="sr-only">{t(`checkState_${c.state}`)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex min-w-0 flex-col gap-[var(--d-gap-s)] lg:min-h-0 lg:flex-1 lg:flex-row lg:gap-0">
        <StreamPane
          entries={shown}
          now={frozen?.at ?? now}
          span={span}
          onSpan={setSpan}
          fold={fold}
          onFold={setFold}
          selected={selected?.key ?? null}
          onSelect={select}
          pending={requests.isPending}
          error={requests.isError ? requests.error : lines.isError ? lines.error : null}
          onRetry={() => void (requests.isError ? requests.refetch() : lines.refetch())}
          truncated={!!requests.data?.truncated || (canReadLogs && lines.truncated)}
          full={!!station.logs && Date.parse(station.logs.until) > now}
          actions={
            <>
              <Button size="xs" variant={frozen ? "primary" : "secondary"} aria-pressed={!!frozen} onClick={() => setFrozen(frozen ? null : { stream, at: now })}>
                {frozen ? <Play aria-hidden className="size-3.5" /> : <Pause aria-hidden className="size-3.5" />}
                {frozen ? t("streamResume") : t("streamPause")}
              </Button>
              <Button size="xs" variant="ghost" disabled={!!frozen} onClick={() => setClearedAt(Date.now())}>
                {t("streamClear")}
              </Button>
            </>
          }
        />
        <Inspector tab={tab} onTab={setTab} station={station} checks={checks} problems={known ?? []} seconds={seconds} entry={selected} canReadLogs={canReadLogs} onRequest={toRequest} series={series} reported={reported} />
      </div>
      <Channels station={station} series={series} seconds={seconds} now={now} computer={reported?.computer ?? null} forecast={reported?.disk_forecast ?? null} onComputer={() => setTab("computer")} />
    </div>
  );
}
