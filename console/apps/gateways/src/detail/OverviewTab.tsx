import { useEffect, useState, useSyncExternalStore } from "react";
import { formatBytes, formatNumber, useT } from "@openkaldera/app-sdk";
import type { GatewayReport } from "@openkaldera/sdk";
import { ageSeconds, Container, countStates, FigureStrip, type Freshness, ListFilter, Pager, shortDuration, Sparkline, StatusBadge, Table, Td, textMatches, Th, usePaged } from "@openkaldera/ui";
import { gatewaysMessages } from "../messages";
import { appendLinkSample, lossPercent, pendingRecovery, probeState, SEEDLINK, sortLinks, sourceState, streamStates, type LinkSample, type Poll, type SourceStatus } from "../model";
import { GatewayTopology, RateSparklines, sourceKindName } from "../shared";

export function OverviewTab({ r, now, polls }: { r: GatewayReport; now: number; polls: Poll[] }) {
  const t = useT(gatewaysMessages);
  const counts = countStates(streamStates(r, now).map((x) => x.state));
  return (
    <div className="flex flex-col gap-[var(--d-gap-l)]">
      <Container title={t("topology")}>
        <GatewayTopology reports={[r]} now={now} label={t("topology")} />
      </Container>
      <FigureStrip
        label={r.id}
        items={[
          { label: t("tileStreams"), value: formatNumber(r.status.streams.length), hint: t("tileStreamsHint", { fresh: counts.ok, late: counts.late, stale: counts.stopped }), tone: counts.stopped ? "bad" : counts.late ? "warn" : undefined },
          { label: t("tileBacklog"), value: formatBytes(r.status.buffer_pending_bytes), hint: t("tileBacklogHint") },
          { label: t("tileRecovery"), value: formatNumber(pendingRecovery(r)), hint: t("tileRecoveryHint") },
        ]}
      />
      <SourcesPanel r={r} now={now} />
      <StationsPanel r={r} now={now} />
      {r.status.links.length > 0 && <LinksPanel r={r} now={now} />}
      <Container title={t("rates")} description={t("ratesDescription")}>
        <RateSparklines polls={polls} />
      </Container>
    </div>
  );
}

/** Each source the gateway reads and its health; SeedLink sources list their stations below. */
function SourcesPanel({ r, now }: { r: GatewayReport; now: number }) {
  const t = useT(gatewaysMessages);
  const sources = r.status.sources;
  const ago = (iso: string | null) => (iso ? t("reportAge", { time: shortDuration(ageSeconds(iso, now) ?? 0) }) : "—");
  const details = (s: SourceStatus) => {
    if (s.kind === SEEDLINK) return s.server ? t("detailServer", { server: s.server }) : "—";
    const parts = [
      s.name ? t("detailName", { name: s.name }) : null,
      s.last_seq !== null ? t("detailLastSeq", { seq: formatNumber(s.last_seq, { useGrouping: false }) }) : null,
      s.pending_recovery > 0 ? t("detailRecovery", { count: s.pending_recovery }) : null,
    ];
    return parts.filter(Boolean).join(" · ") || "—";
  };
  return (
    <Container title={t("sourcesTitle")} flush>
      {sources.length === 0 ? (
        <p className="p-[var(--d-pad)] text-sm text-fg-muted">{t("noSources")}</p>
      ) : (
        <Table label={t("sourcesTitle")}>
          <thead>
            <tr>
              <Th>{t("colSource")}</Th>
              <Th>{t("colAddr")}</Th>
              <Th>{t("colConnection")}</Th>
              <Th>{t("colLastPacket")}</Th>
              <Th align="right">{t("colLag")}</Th>
              <Th align="right">{t("colPackets")}</Th>
              <Th align="right">{t("colGaps")}</Th>
              <Th align="right">{t("colLost")}</Th>
              <Th>{t("colDetails")}</Th>
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.id}>
                <Td>
                  <span className="font-mono font-medium text-fg">{s.id}</span> <span className="text-xs text-fg-muted">{sourceKindName(s.kind, t)}</span>
                </Td>
                <Td mono>{s.addr}</Td>
                <Td>
                  <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5" title={s.message || undefined}>
                    <StatusBadge status={sourceState(r, s, now)}>{s.connected ? t("connected") : t("sourceDisconnected")}</StatusBadge>
                    {s.since && <span className="text-xs text-fg-muted">{t("connectedFor", { time: shortDuration(ageSeconds(s.since, now) ?? 0) })}</span>}
                  </span>
                </Td>
                <Td>
                  <span title={s.last_packet ?? undefined}>{ago(s.last_packet)}</span>
                </Td>
                <Td align="right">{s.last_packet ? t("unitSeconds", { value: formatNumber(s.lag_seconds, { maximumFractionDigits: 1 }) }) : "—"}</Td>
                <Td align="right">{formatNumber(s.packets)}</Td>
                <Td align="right">{formatNumber(s.gaps)}</Td>
                <Td align="right">{formatNumber(s.lost)}</Td>
                <Td truncate className="text-xs text-fg-muted">{details(s)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Container>
  );
}

const STATION_RANK: Freshness[] = ["stopped", "unknown", "ok"];

/** The stations the SeedLink sources ask for, the refused ones first. */
function StationsPanel({ r, now }: { r: GatewayReport; now: number }) {
  const t = useT(gatewaysMessages);
  const [query, setQuery] = useState("");
  const all = r.status.sources
    .filter((s) => s.kind === SEEDLINK)
    .flatMap((s) => s.stations.map((st) => ({ ...st, source: s.id, state: (st.refused ? "stopped" : st.last_packet ? "ok" : "unknown") as Freshness })))
    .sort((a, b) => STATION_RANK.indexOf(a.state) - STATION_RANK.indexOf(b.state) || a.station.localeCompare(b.station));
  const found = all.filter((st) => textMatches(query, `${st.station} ${st.source}`));
  const { rows, pager } = usePaged(found, query, 25);
  if (all.length === 0) return null;
  return (
    <Container title={t("stationsTitle")} actions={<ListFilter count={all.length} value={query} onChange={setQuery} />} flush>
      <Table label={t("stationsTitle")}>
        <thead>
          <tr>
            <Th>{t("colStation")}</Th>
            <Th>{t("colSource")}</Th>
            <Th>{t("state")}</Th>
            <Th align="right">{t("colSeq")}</Th>
            <Th align="right">{t("colLastPacket")}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((st) => (
            <tr key={`${st.source}-${st.station}`}>
              <Td mono>{st.station}</Td>
              <Td mono className="text-fg-muted">{st.source}</Td>
              <Td>
                <StatusBadge status={st.state}>{st.refused ? t("stationRefused") : st.last_packet ? t("stationAccepted") : t("stationWaiting")}</StatusBadge>
              </Td>
              <Td align="right">{st.seq === null ? "—" : formatNumber(st.seq, { useGrouping: false })}</Td>
              <Td align="right">
                <span title={st.last_packet ?? undefined}>{st.last_packet ? t("reportAge", { time: shortDuration(ageSeconds(st.last_packet, now) ?? 0) }) : "—"}</span>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {found.length > 25 && <Pager {...pager} noun={t("stationsNoun")} />}
    </Container>
  );
}

// RTT per link while the page is open (there is no history API for probes).
const linkHistory = new Map<string, LinkSample[]>();
let linkVersion = 0;
const linkListeners = new Set<() => void>();
const subscribeLinks = (l: () => void) => {
  linkListeners.add(l);
  return () => linkListeners.delete(l);
};

function useLinkHistory(r: GatewayReport): LinkSample[] {
  useEffect(() => {
    const before = linkHistory.get(r.id) ?? [];
    const after = appendLinkSample(before, { at: Date.parse(r.received_at), rtt: Object.fromEntries(r.status.links.map((l) => [l.link_id, l.up ? l.rtt_ms : null])) });
    if (after !== before) {
      linkHistory.set(r.id, after);
      linkVersion++;
      for (const l of linkListeners) l();
    }
  }, [r]);
  useSyncExternalStore(subscribeLinks, () => linkVersion);
  return linkHistory.get(r.id) ?? [];
}

/** The radio links the gateway probes: up or down and since when, RTT with its trend, loss, signal. */
function LinksPanel({ r, now }: { r: GatewayReport; now: number }) {
  const t = useT(gatewaysMessages);
  const hist = useLinkHistory(r);
  const links = sortLinks(r.status.links);
  const num = (v: number | null, digits = 0) => (v === null ? "—" : formatNumber(v, { maximumFractionDigits: digits }));
  return (
    <Container title={t("linksTitle")} flush>
      <Table label={t("linksTitle")}>
        <thead>
          <tr>
            <Th>{t("link")}</Th>
            <Th>{t("state")}</Th>
            <Th align="right">{t("linkRtt")}</Th>
            <Th align="right">{t("linkLoss")}</Th>
            <Th align="right">{t("linkRssi")}</Th>
            <Th align="right">{t("linkSnr")}</Th>
            <Th>{t("linkTrend")}</Th>
          </tr>
        </thead>
        <tbody>
          {links.map((l) => {
            const state = probeState(l);
            const loss = lossPercent(l.loss);
            const rtt = hist.map((h) => h.rtt[l.link_id] ?? null);
            const since = l.since ? shortDuration(ageSeconds(l.since, now) ?? 0) : null;
            return (
              <tr key={l.link_id}>
                <Td>
                  <span className="font-mono font-medium text-fg">{l.link_id}</span>
                  {l.target && <span className="block text-xs text-fg-muted">{t("linkTarget", { target: l.target })}</span>}
                </Td>
                <Td>
                  <StatusBadge status={state}>{l.up ? t("linkUp") : t("linkDown")}</StatusBadge>
                  {since && <span className="block text-xs text-fg-muted">{l.up ? t("linkUpSince", { time: since }) : t("linkDownSince", { time: since })}</span>}
                </Td>
                <Td align="right">{l.up ? num(l.rtt_ms, 1) : "—"}</Td>
                <Td align="right">{num(loss, 1)}</Td>
                <Td align="right">{num(l.signal?.rssi_dbm ?? null)}</Td>
                <Td align="right">{num(l.signal?.snr_db ?? null, 1)}</Td>
                <Td>
                  {rtt.filter((v) => v !== null).length > 1 ? (
                    <Sparkline values={rtt} label={t("linkRttTrend", { link: l.link_id })} width={180} height={28} tone={state === "stopped" ? "bad" : "accent"} formatValue={(v) => t("unitMs", { value: num(v, 1) })} />
                  ) : (
                    <span className="text-xs text-fg-muted">{t("linkRttCollecting")}</span>
                  )}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Container>
  );
}
