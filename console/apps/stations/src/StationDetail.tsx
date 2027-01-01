import { useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import { AgentActivity, StationData, StationHealth, StationSummary } from "./StationOverview";
import { useStationViews } from "./stationData";
import type { StationView } from "./model";
import { ComputerHistoryView, ComputerTiles } from "./computer/Computer";
import { stationsMessages } from "./messages";
import { StationLogsPanel } from "./StationLogs";
import { StationRemotePanel } from "./StationRemote";
import { StationNoise } from "./noise/StationNoise";
import { Link, useParams, useSearchParams } from "react-router";
import { parseSid, resourceName, useDesiredState, useFleetStations, useGaps, usePermissions, usePlatformPermissions, useSaveDesiredState, type DesiredStateInput } from "@openkaldera/sdk";
import { MaintenancePanel, NO_VOLCANO, WhoHasAccess } from "@openkaldera/registry";
import { Button, buttonClass, Container, EmptyState, ErrorState, Field, FigureStrip, inputClass, Loading, PageHeader, SegmentedControl, StatusGlyph, StatusIndicator, tabId, Table, Tabs, Td, Th } from "@openkaldera/ui";
import { BACKLOG_ATTENTION_BYTES, channelHealth, formatBytes, formatNumber, formatRelative, validateSampleInterval } from "@openkaldera/sdk";
import type { StationRow } from "@openkaldera/sdk";

/** Related sections share one tab; `?tab=` names the section, so a link opens straight to it. */
const GROUPS = [["overview"], ["health", "noise"], ["data"], ["maintenance"], ["agent", "logs", "remote"], ["access"]] as const;
type Section = (typeof GROUPS)[number][number];

export function StationDetail() {
  const t = useT(stationsMessages);
  const { id = "" } = useParams();
  const { views, now, pending, agentHistory, status } = useStationViews();
  const view = views.find((v) => v.code === id);
  const row = status.data?.stations.find((s) => s.station_id === id);
  const resource = view?.site?.station_name || resourceName("station", view?.site?.monitors[0] ?? NO_VOLCANO, id);
  const perms = usePermissions(resource, ["device.desiredState.update", "logs.agentRequests.list", "logs.stations.request", "access.stationSessions.create"]);
  const platform = usePlatformPermissions(["logs.lines.read"]);
  // A station without an agent has nothing to configure, read logs from or open remotely.
  const allowed = (id: Section) =>
    (row || (id !== "agent" && id !== "logs" && id !== "remote")) &&
    (id !== "logs" || platform.can("logs.lines.read")) &&
    (id !== "remote" || perms.can("access.stationSessions.create")) &&
    (id !== "noise" || view?.streams.some((s) => /_[A-Z]_[HLNP]_[A-Z0-9]+$/.test(s.sid)));
  const groups = GROUPS.map((g) => (g as readonly Section[]).filter(allowed)).filter((g) => g.length > 0);
  const [params, setParams] = useSearchParams();
  const group = groups.find((g) => g.some((id) => id === params.get("tab"))) ?? groups[0]!;
  const tab = group.find((id) => id === params.get("tab")) ?? group[0]!;
  const setTab = (next: Section) => setParams(next === "overview" ? {} : { tab: next }, { replace: true });

  if (pending) return <Loading label={t("loadingStation")} />;
  if (!view) {
    return (
      <EmptyState
        headingLevel={1}
        title={t("stationNotFound")}
        description={t("noStationCalledIs", { id })}
        action={<Link to="/stations" className="text-sm font-medium text-link hover:underline">{t("backToStations")}</Link>}
      />
    );
  }

  const name = view.site && view.site.display_name !== view.code ? view.site.display_name : null;
  return (
    <>
      <PageHeader
        title={view.code}
        meta={
          (name || row) && (
            <>
              {name && <span>{name}</span>}
              {row && <StatusIndicator status={row.status} />}
              {row && (
                <span>
                  {row.agent_version
                    ? t("agentLastSeen", { version: row.agent_version, when: formatRelative(row.last_seen) })
                    : t("agentUnknownLastSeen", { when: formatRelative(row.last_seen) })}
                </span>
              )}
            </>
          )
        }
        actions={
          <>
            <Link to={`/data?station=${encodeURIComponent(view.code)}`} className={buttonClass("secondary")}>
              {t("openInDataExplorer")}
            </Link>
            <LiveLink view={view} />
          </>
        }
      />
      <Tabs label={t("stationSections")} tabs={groups.map((g) => ({ id: g[0]!, label: t(`tab_${g[0]!}`) }))} value={group[0]!} onChange={setTab} panelId="station-panel" />
      <div className="mt-[var(--d-gap-l)] flex flex-col gap-[var(--d-gap-l)]" role="tabpanel" id="station-panel" aria-labelledby={tabId("station-panel", group[0]!)}>
        {group.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl label={t(`tab_${group[0]!}`)} value={tab} onChange={setTab} options={group.map((id) => ({ value: id, label: t(`tab_${id}`) }))} />
            {group[0] === "agent" && perms.can("logs.agentRequests.list") && (
              <Link to={`/stations/workbench?station=${encodeURIComponent(view.code)}`} className={buttonClass("secondary")}>
                {t("workbenchOpen")}
              </Link>
            )}
          </div>
        )}
        {tab === "overview" && <StationSummary view={view} now={now} onOpen={setTab} />}
        {tab === "health" && <StationHealth view={view} now={now} />}
        {tab === "noise" && <StationNoise station={view.code} />}
        {tab === "data" && (
          <>
            <StationData view={view} now={now} />
            {row && <ChannelsPanel station={row} />}
          </>
        )}
        {tab === "maintenance" && <MaintenancePanel station={view.code} />}
        {tab === "agent" && row && (
          <>
            <FigureStrip
              label={t("tab_agent")}
              items={[
                { label: t("backlog"), value: formatBytes(row.pending_bytes), hint: t("waitingOnTheStation"), tone: row.pending_bytes > BACKLOG_ATTENTION_BYTES ? "bad" : undefined },
                { label: t("sampleInterval"), value: t("ms", { ms: row.sample_interval_ms }), hint: t("hz", { hz: 1000 / row.sample_interval_ms }) },
                { label: t("desiredVersion"), value: t("version", { version: row.desired_version }), hint: row.desired_version === 0 ? t("usingDefaults") : t("setByTheConsole") },
              ]}
            />
            <AgentActivity view={view} now={now} history={agentHistory.get(view.code) ?? []} />
            <ComputerPanel station={row.station_id} />
            <ConfigurationPanel station={row} saveReason={perms.reason("device.desiredState.update")} />
          </>
        )}
        {tab === "logs" && row && <StationLogsPanel station={row} requestReason={perms.reason("logs.stations.request")} />}
        {tab === "remote" && row && <StationRemotePanel station={row} resource={resource} />}
        {tab === "access" && <WhoHasAccess resource={resource} label={view.code} />}
      </div>
    </>
  );
}

function LiveLink({ view }: { view: StationView }) {
  const t = useT(stationsMessages);
  const codes = view.streams.map((s) => parseSid(s.sid)?.code).filter(Boolean);
  if (codes.length === 0) return null;
  return (
    <Link to={`/live?ch=${encodeURIComponent(codes.join(","))}`} className={buttonClass("primary")}>
      {t("watchLive")}
    </Link>
  );
}

function ComputerPanel({ station }: { station: string }) {
  const t = useT(stationsMessages);
  const reported = useFleetStations().data?.find((s) => s.station_id === station);
  if (!reported?.computer) return null;
  return (
    <Container title={t("computerTitle")} description={t("computerBody")}>
      <div className="flex flex-col gap-4">
        <ComputerTiles computer={reported.computer} forecast={reported.disk_forecast} />
        <ComputerHistoryView station={reported} />
      </div>
    </Container>
  );
}

function ChannelsPanel({ station }: { station: StationRow }) {
  const t = useT(stationsMessages);
  if (station.channels.length === 0) {
    return <EmptyState title={t("noChannels")} description={t("thisStationHasNo")} />;
  }
  return (
    <Container flush title={t("agentChannels")} description={t("sequenceHealthPerChannel")}>
      <Table label={t("agentChannels")}>
        <thead>
          <tr>
            <Th>{t("channel")}</Th>
            <Th>{t("unit")}</Th>
            <Th align="right">{t("samples")}</Th>
            <Th align="right">{t("latestSequence")}</Th>
            <Th align="right">{t("missing")}</Th>
            <Th>{t("health")}</Th>
          </tr>
        </thead>
        <tbody>
          {station.channels.map((c) => (
            <ChannelRow key={c.id} station={station.station_id} channel={c.id} unit={c.unit} />
          ))}
        </tbody>
      </Table>
    </Container>
  );
}

function ChannelRow({ station, channel, unit }: { station: string; channel: string; unit: string }) {
  const t = useT(stationsMessages);
  const gaps = useGaps(station, channel);
  if (gaps.isPending) {
    return (
      <tr>
        <Td>{channel}</Td>
        <Td colSpan={5} className="text-fg-muted">{t("checkingSequence")}</Td>
      </tr>
    );
  }
  if (gaps.isError) {
    return (
      <tr>
        <Td>{channel}</Td>
        <Td colSpan={5}>
          <span className="text-bad">{t("couldNotCheck", { error: gaps.error.message })}</span>
        </Td>
      </tr>
    );
  }
  const g = gaps.data;
  const health = channelHealth(g.missing, g.count);
  const label = health === "healthy" ? t("complete") : health === "gaps" ? t("gapsDetected") : t("noSamplesYet");
  return (
    <tr className="hover:bg-surface-2/60">
      <Td mono>{channel}</Td>
      <Td className="text-fg-muted">{unit}</Td>
      <Td align="right">{formatNumber(g.count)}</Td>
      <Td align="right">{formatNumber(g.max_seq)}</Td>
      <Td align="right" className={g.missing > 0 ? "text-bad" : undefined}>
        {formatNumber(g.missing)}
      </Td>
      <Td>
        <span className="inline-flex items-center gap-1.5 text-fg-muted">
          <StatusGlyph status={health === "healthy" ? "ok" : health === "gaps" ? "stopped" : "unknown"} />
          {label}
        </span>
      </Td>
    </tr>
  );
}

function ConfigurationPanel({ station, saveReason }: { station: StationRow; saveReason: string | undefined }) {
  const t = useT(stationsMessages);
  const desired = useDesiredState(station.station_id);
  const save = useSaveDesiredState(station.station_id);
  const [intervalMs, setIntervalMs] = useState<string | null>(null);

  if (desired.isPending) return <Loading label={t("loadingConfiguration")} />;
  if (desired.isError) return <ErrorState error={desired.error} onRetry={() => desired.refetch()} />;

  const current = desired.data;
  const value = intervalMs ?? String(current.sample_interval_ms);
  const parsed = Number(value);
  const error = value.trim() === "" ? t("enterSampleInterval") : validateSampleInterval(parsed);
  const dirty = Number(value) !== current.sample_interval_ms;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (error || !dirty) return;
    const input: DesiredStateInput = { sample_interval_ms: parsed, channels: current.channels };
    save.mutate(input, { onSuccess: () => setIntervalMs(null) });
  };

  return (
    <Container title={t("sampling")} description={t("versionSavingCreatesA", { version: current.version })}>
      <form onSubmit={submit} className="flex max-w-xl flex-col gap-4">
        <Field label={t("sampleIntervalMs")} hint={t("howOftenEachChannel")} error={dirty ? error : null}>
          <input
            inputMode="numeric"
            value={value}
            onChange={(e) => setIntervalMs(e.target.value)}
            className={inputClass}
            aria-invalid={dirty && error ? true : undefined}
          />
        </Field>
        {save.isError && <ErrorState error={save.error} />}
        {save.isSuccess && !dirty && (
          <div role="status" className="text-sm text-ok">
            {t("savedConfigurationIsNow", { version: current.version })}
          </div>
        )}
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary" disabled={!dirty || error !== null || save.isPending} disabledReason={saveReason}>
            {save.isPending ? t("saving") : t("saveConfiguration")}
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => setIntervalMs(null)}>
              {t("discard")}
            </Button>
          )}
        </div>
      </form>
    </Container>
  );
}
