import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { formatBytes, formatDateTime, formatNumber, useT } from "@openkaldera/app-sdk";
import { parseSid, useGaps, useQc, useQcMinutes, useSohHistory } from "@openkaldera/sdk";
import { LocationPanel, placePath, useNetwork } from "@openkaldera/registry";
import { ageSeconds, ageText, Button, conditionLabel, Container, type Figure, FigureStrip, type Freshness, FRESHNESS_TEXT, Loading, MassPositionBars, shortDuration, Sparkline, StatusBadge, StatusGlyph, Table, Td, Th, Timeline, type Tone, Verdict } from "@openkaldera/ui";
import { stationsMessages } from "./messages";
import { SegmentFiles } from "./SegmentFiles";
import { batteryState, dataState, downsample, massComponents, massState, segments, type Sample, type StationView } from "./model";
import { flagKind, ProblemList, SeverityBadge, stationProblems } from "./flags";
import { LEGEND } from "./text";

const SUMMARY_CHANNELS = 8;

/** The station's summary: the verdict with its reasons, the key figures, the channels with their flags, and where it is. */
export function StationSummary({ view: x, now, onOpen }: { view: StationView; now: number; onOpen: (tab: "data") => void }) {
  const t = useT(stationsMessages);
  const headline = x.state === "ok" ? t("detailVerdictOk", { station: x.code }) : x.state === "stopped" ? t("detailVerdictStopped", { station: x.code }) : x.state === "late" ? t("detailVerdictLate", { station: x.code }) : t("detailVerdictUnknown", { station: x.code });
  const reasons = stationProblems(t, x, now).filter((p) => p.severity !== "info").map((p) => (p.key === "link" ? t("linkIncident", { link: x.link!.root.id, reason: x.link!.reason }) : p.text));
  if (x.gps?.locked) reasons.push(t("gpsLocked"));
  const streaming = x.streams.filter((s) => dataState(s, now) === "ok").length;
  const toneOf = (s: Freshness | null): Tone | undefined => (s === "stopped" ? "bad" : s === "late" ? "warn" : undefined);
  const figures: Figure[] = [];
  if (x.streams.length > 0) {
    figures.push({ label: t("summaryLatestData"), value: x.dataAge === null ? "–" : shortDuration(x.dataAge), hint: t("summaryLatestDataHint"), tone: toneOf(x.dataState) });
    figures.push({ label: t("summaryStreaming"), value: t("summaryStreamingValue", { on: streaming, of: x.streams.length }), tone: toneOf(streaming === x.streams.length ? "ok" : streaming === 0 ? "stopped" : "late") });
  }
  if (x.soh) {
    const hint = t("summaryBatteryHint", { time: shortDuration(ageSeconds(x.soh.at, now) ?? 0) });
    if (x.soh.battery_v !== null) figures.push({ label: t("summaryBattery"), value: formatNumber(x.soh.battery_v, { maximumFractionDigits: 1 }), unit: "V", hint, tone: toneOf(batteryState(x.soh)) });
    if (x.soh.temperature_c !== null) figures.push({ label: t("sohTemperature"), value: formatNumber(x.soh.temperature_c, { maximumFractionDigits: 1 }), unit: "°C", hint, tone: x.sohFlags.some((f) => f.kind === "temperature") ? "bad" : undefined });
  }
  return (
    <div className="flex flex-col gap-[var(--d-gap-l)]">
      <Verdict status={x.state} detail={reasons.join(" · ") || undefined}>
        {headline}
      </Verdict>
      {figures.length > 0 && <FigureStrip label={x.code} items={figures} />}
      <ChannelTable view={x} now={now} agent max={SUMMARY_CHANNELS} onAll={() => onOpen("data")} />
      {x.site && <StationLocation siteId={x.site.id} name={x.code} />}
    </div>
  );
}

/** Battery, temperature and mass positions with their trends, the quality trend of the vertical channel, and every flag. */
export function StationHealth({ view: x, now }: { view: StationView; now: number }) {
  const t = useT(stationsMessages);
  const vertical = x.streams.find((s) => parseSid(s.sid)?.channel.endsWith("Z"))?.sid ?? x.streams[0]?.sid ?? null;
  return (
    <div className="flex flex-col gap-[var(--d-gap-l)]">
      <SohPanel view={x} now={now} />
      <Container title={t("qualityTitle")}>
        <QualityList view={x} now={now} />
        {vertical && <QualityTrend sid={vertical} />}
      </Container>
    </div>
  );
}

/** What the station sends: every channel's state, and its segment files (GNSS, camera). */
export function StationData({ view: x, now }: { view: StationView; now: number }) {
  return (
    <>
      <ChannelTable view={x} now={now} />
      <SegmentFiles station={x.code} />
    </>
  );
}

/** The agent's heartbeats and backlog over the last minutes, on one card. */
export function AgentActivity({ view: x, now, history: hist }: { view: StationView; now: number; history: Sample[] }) {
  const t = useT(stationsMessages);
  if (!x.agent || x.agentState === "unknown") return null;
  return (
    <Container title={t("activityTitle")} description={t("heartbeatDescription")}>
      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
        <section aria-label={t("heartbeatTitle")} className="min-w-0">
          <h3 className="mb-2 text-xs font-medium text-fg-muted">{t("heartbeatTitle")}</h3>
          {hist.length > 0 ? (
            <Timeline
              label={t("heartbeatLabel", { station: x.code })}
              from={Math.min(hist[0]!.at, now - 5 * 60_000)}
              to={now}
              lanes={[
                {
                  key: "heartbeat",
                  label: x.code,
                  segments: segments(hist, now).map((s) => ({ start: s.start, end: s.end, status: s.state, label: t("heartbeatSegment", { state: t(LEGEND[s.state]), time: shortDuration(((s.end ?? now) - s.start) / 1000) }) })),
                },
              ]}
            />
          ) : (
            <p className="text-sm text-fg-muted">{t("loadingStation")}</p>
          )}
        </section>
        <section aria-label={t("backlogTrend")} className="min-w-0 [&>svg]:max-w-full">
          <h3 className="mb-2 text-xs font-medium text-fg-muted">{t("backlogTrend")}</h3>
          <Sparkline values={hist.map((s) => s.pending)} label={t("backlogTrend")} width={480} height={48} formatValue={(v) => formatBytes(v)} />
        </section>
      </div>
    </Container>
  );
}

const WORST: Freshness[] = ["stopped", "unknown", "late", "ok"];

/** One row per channel, the troubled first: how old its data is and what quality control says. With `agent`, the agent's own channels too. */
function ChannelTable({ view: x, now, agent, max, onAll }: { view: StationView; now: number; agent?: boolean; max?: number; onAll?: () => void }) {
  const t = useT(stationsMessages);
  const flagged = (sid: string) => x.flags.some((f) => f.sid === sid && f.severity !== "info");
  const streams = x.streams
    .map((s) => ({ s, state: dataState(s, now) }))
    .sort((a, b) => WORST.indexOf(a.state) - WORST.indexOf(b.state) || Number(flagged(b.s.sid)) - Number(flagged(a.s.sid)) || a.s.sid.localeCompare(b.s.sid));
  const own = agent ? (x.agent?.channels ?? []) : [];
  const total = streams.length + own.length;
  if (total === 0) return null;
  const shown = streams.slice(0, max);
  const shownOwn = own.slice(0, max === undefined ? undefined : Math.max(0, max - shown.length));
  const more = total - shown.length - shownOwn.length;
  return (
    <Container flush title={t("stripTitle")} actions={onAll && <Button size="sm" variant="link" onClick={onAll}>{more > 0 ? t("seeAllChannels", { count: total }) : t("seeData")}</Button>}>
      <Table label={t("stripTitle")}>
        <thead>
          <tr>
            <Th width="30%">{t("channel")}</Th>
            <Th width="30%">{t("summaryLatestData")}</Th>
            <Th>{t("qualityTitle")}</Th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ s, state }) => {
            const p = parseSid(s.sid);
            const flags = x.flags.filter((f) => f.sid === s.sid);
            return (
              <tr key={s.sid}>
                <Td>
                  <Link to={`/live?ch=${encodeURIComponent(p?.code ?? s.sid)}`} className="font-mono text-link hover:underline">{p ? `${p.location ? `${p.location}.` : ""}${p.channel}` : s.sid}</Link>
                </Td>
                <Td><ChannelState state={state} title={s.archive_last_end ? formatDateTime(s.archive_last_end) : undefined}>{ageText(ageSeconds(s.archive_last_end ?? null, now), state)}</ChannelState></Td>
                <Td>
                  <ProblemList items={flags.map((f) => ({ key: f.kind, severity: f.severity === "fault" || f.severity === "warning" ? f.severity : "info", text: flagKind(t, f.kind) }))} />
                </Td>
              </tr>
            );
          })}
          {shownOwn.map((c) => <AgentChannelRow key={c.id} station={x.code} channel={c.id} />)}
        </tbody>
      </Table>
    </Container>
  );
}

function ChannelState({ state, title, children }: { state: Freshness; title?: string; children: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 ${state === "ok" ? "text-fg-muted" : FRESHNESS_TEXT[state]}`}>
      <StatusGlyph status={state} />
      {children}
    </span>
  );
}

function AgentChannelRow({ station, channel }: { station: string; channel: string }) {
  const t = useT(stationsMessages);
  const gaps = useGaps(station, channel);
  const st: Freshness = gaps.data ? (gaps.data.count === 0 ? "unknown" : gaps.data.missing > 0 ? "late" : "ok") : "unknown";
  const word = gaps.data ? (gaps.data.count === 0 ? t("noSamplesYet") : gaps.data.missing > 0 ? t("gapsDetected") : t("complete")) : gaps.isError ? t("couldNotCheck", { error: gaps.error.message }) : t("checkingSequence");
  return (
    <tr>
      <Td>
        <Link to={`/data?station=${encodeURIComponent(station)}&channel=${encodeURIComponent(channel)}`} className="font-mono text-link hover:underline">{channel}</Link>
      </Td>
      <Td><ChannelState state={st}>{word}</ChannelState></Td>
      <Td />
    </tr>
  );
}

function QualityList({ view: x, now }: { view: StationView; now: number }) {
  const t = useT(stationsMessages);
  if (x.flags.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <StatusGlyph status="ok" />
        {t("noFlags")}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {x.flags.map((f) => (
        <li key={`${f.sid}-${f.kind}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <SeverityBadge severity={f.severity} />
          <span className="text-fg">{t("flagOn", { kind: flagKind(t, f.kind), channel: parseSid(f.sid)?.channel ?? f.sid })}</span>
          <span className="text-xs text-fg-muted" title={formatDateTime(f.since)}>
            {t("flagSince", { time: shortDuration(ageSeconds(f.since, now) ?? 0) })}
          </span>
          {f.detail && <span className="text-xs text-fg-muted">{f.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

function StationLocation({ siteId, name }: { siteId: string; name: string }) {
  const net = useNetwork();
  const navigate = useNavigate();
  const doc = net.data;
  if (!doc) return null;
  return (
    <LocationPanel doc={doc} target={{ type: "site", id: siteId }} name={name} onSelect={(id) => id !== siteId && navigate(placePath(doc, id))} />
  );
}

/** Availability and RMS against the baseline per minute, over 6 hours, from QC. */
function QualityTrend({ sid }: { sid: string }) {
  const t = useT(stationsMessages);
  const [win] = useState(() => {
    const to = new Date();
    return { from: new Date(to.getTime() - 6 * 3600_000).toISOString(), to: to.toISOString() };
  });
  const minutes = useQcMinutes(sid, win.from, win.to);
  const qc = useQc();
  const baseline = qc.data?.streams.find((s) => s.sid === sid)?.baseline_rms ?? null;
  const rows = minutes.data ?? [];
  const avail = rows.map((m) => (m.expected > 0 ? (100 * m.samples) / m.expected : null));
  const ratio = rows.map((m) => (baseline ? m.rms / baseline : null));
  const channel = parseSid(sid)?.channel ?? sid;
  return (
    <section aria-labelledby="quality-trend" className="mt-5 border-t border-line pt-4">
      <h3 id="quality-trend" className="mb-3 text-sm font-semibold text-fg">{t("trendTitle", { channel })}</h3>
      {minutes.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("trendNone")}</p>
      ) : (
        <div className="grid gap-x-10 gap-y-4 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs text-fg-muted">{t("availability")}</p>
            <Sparkline values={avail} label={t("availability")} width={360} height={40} formatValue={(v) => `${formatNumber(v, { maximumFractionDigits: 1 })}%`} />
          </div>
          {baseline ? (
            <div>
              <p className="mb-1 text-xs text-fg-muted">{t("rmsRatio")}</p>
              <Sparkline values={ratio} label={t("rmsRatio")} width={360} height={40} formatValue={(v) => `${formatNumber(v, { maximumFractionDigits: 1 })}×`} />
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

const TONE = { ok: "accent", late: "warn", stopped: "bad", unknown: "muted" } as const;

/** State of health: battery and temperature with their trends, mass positions, and SOH flags. */
function SohPanel({ view: x, now }: { view: StationView; now: number }) {
  const t = useT(stationsMessages);
  const soh = x.soh;
  const qcName = soh?.station ?? null;
  const hist = useSohHistory(qcName);
  const qc = useQc();
  const rows = hist.data ?? [];
  if (!soh) {
    return (
      <Container title={t("sohTitle")}>
        <p className="text-sm text-fg-muted">{t("sohNone")}</p>
      </Container>
    );
  }
  const bState = batteryState(soh);
  // Limits come from QC only (qc.SOHLimits); without them the panel shows values, not judgements.
  const limits = qc.data?.limits ?? null;
  const massLimit = limits?.mass_position_warning_pct ?? null;
  const age = ageSeconds(soh.at, now);
  const one = (v: number, unit: string) => `${formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${unit}`;
  return (
    <Container
      title={t("sohTitle")}
      description={rows.length > 1 ? t("sohDescription") : undefined}
      actions={
        <span className="text-xs text-fg-muted" title={formatDateTime(soh.at)}>
          {t("sohReported", { time: shortDuration(age ?? 0) })}
        </span>
      }
    >
      <div className="grid gap-6 lg:grid-cols-3">
        <section aria-labelledby={`soh-bat-${x.code}`} className="flex min-w-0 flex-col gap-2">
          <h3 id={`soh-bat-${x.code}`} className="text-sm font-semibold text-fg">{t("sohBattery")}</h3>
          <p className="flex items-center gap-3">
            <span className="text-2xl font-semibold tabular-nums text-fg">{soh.battery_v !== null ? one(soh.battery_v, "V") : "—"}</span>
            <StatusBadge status={bState}>{conditionLabel(bState)}</StatusBadge>
          </p>
          {rows.length > 1 ? (
            <Sparkline values={downsample(rows, (r) => r.battery_v)} label={t("sohBatteryTrend")} width={280} height={40} tone={TONE[bState]} formatValue={(v) => one(v, "V")} />
          ) : (
            <p className="text-xs text-fg-muted">{hist.isPending ? t("loadingStation") : t("sohNoHistory")}</p>
          )}
          <p className="text-xs text-fg-muted">
            {limits?.battery_fault_v != null && limits.battery_warning_v != null
              ? t("sohThresholds", { fault: one(limits.battery_fault_v, "V"), warning: one(limits.battery_warning_v, "V") })
              : t("sohThresholdsQc")}
          </p>
        </section>
        <section aria-labelledby={`soh-temp-${x.code}`} className="flex min-w-0 flex-col gap-2">
          <h3 id={`soh-temp-${x.code}`} className="text-sm font-semibold text-fg">{t("sohTemperature")}</h3>
          <p className="text-2xl font-semibold tabular-nums text-fg">{soh.temperature_c !== null ? one(soh.temperature_c, "°C") : "—"}</p>
          {rows.length > 1 ? (
            <Sparkline values={downsample(rows, (r) => r.temperature_c)} label={t("sohTemperatureTrend")} width={280} height={40} formatValue={(v) => one(v, "°C")} />
          ) : (
            <p className="text-xs text-fg-muted">{hist.isPending ? t("loadingStation") : t("sohNoHistory")}</p>
          )}
          <p className="text-xs text-fg-muted">
            {limits?.temperature_low_c != null && limits.temperature_high_c != null
              ? t("sohTemperatureRange", { low: one(limits.temperature_low_c, "°C"), high: one(limits.temperature_high_c, "°C") })
              : t("sohThresholdsQc")}
          </p>
        </section>
        <section aria-labelledby={`soh-mass-${x.code}`} className="flex min-w-0 flex-col gap-2">
          <h3 id={`soh-mass-${x.code}`} className="text-sm font-semibold text-fg">{t("sohMass")}</h3>
          <MassPositionBars warnPct={massLimit} items={massComponents(soh.mass_position_pct).map((m) => ({ ...m, state: massState(m.pct, massLimit) }))} />
          <p className="text-xs text-fg-muted">{massLimit !== null ? t("sohMassHelp", { limit: massLimit }) : t("sohMassHelpQc")}</p>
        </section>
      </div>
      <div className="mt-4 border-t border-line pt-3">
        {x.sohFlags.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <StatusGlyph status="ok" />
            {t("sohFlagsNone")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {x.sohFlags.map((f) => (
              <li key={f.kind} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <SeverityBadge severity={f.severity} />
                <span className="text-fg">{flagKind(t, f.kind)}</span>
                <span className="text-xs text-fg-muted" title={formatDateTime(f.since)}>
                  {t("flagSince", { time: shortDuration(ageSeconds(f.since, now) ?? 0) })}
                </span>
                {f.detail && <span className="text-xs text-fg-muted">{f.detail}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Container>
  );
}
