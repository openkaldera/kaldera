import { useState, type ReactNode } from "react";
import { formatBytes, formatNumber, useT } from "@openkaldera/app-sdk";
import { useLogLines, type AgentRequest, type FleetStation, type LogLine, type Observation, type Rejection, type StationRow } from "@openkaldera/sdk";
import { CopyButton, EmptyState, SegmentedControl, Select, StatusBadge } from "@openkaldera/ui";
import { ComputerHistoryView } from "../computer/Computer";
import { stationsMessages } from "../messages";
import { adviceFor, isAccessRefusal, knownReason, rejectedChannels, type Check } from "./checks";
import { requestIdOf, snippet, SNIPPETS, type StreamEntry } from "./stream";
import { clock } from "./StreamPane";

export type InspectorTab = "checks" | "details" | "computer" | "try";
const TABS: readonly InspectorTab[] = ["checks", "details", "computer", "try"];
const ORDER = { stopped: 0, late: 1, unknown: 2, ok: 3 } as const;

export function Inspector(p: {
  tab: InspectorTab;
  onTab: (t: InspectorTab) => void;
  station: StationRow;
  checks: Check[];
  /** The last hour's refused requests and those with rejected readings, newest first. */
  problems: AgentRequest[];
  seconds: number;
  entry: StreamEntry | null;
  canReadLogs: boolean;
  onRequest: (id: string) => boolean;
  series: (Observation[] | undefined)[];
  reported: FleetStation | undefined;
}) {
  const t = useT(stationsMessages);
  return (
    <section aria-label={t("inspectorTitle")} className="flex min-w-0 flex-col rounded-xl bg-surface lg:min-h-0 lg:w-[24rem] lg:shrink-0 lg:rounded-none lg:border-s lg:border-line xl:w-[28rem]">
      <div className="shrink-0 border-b border-line px-3 py-2">
        <SegmentedControl size="xs" label={t("inspectorTitle")} value={p.tab} onChange={p.onTab} options={TABS.map((id) => ({ value: id, label: t(`inspector_${id}`) }))} />
      </div>
      <div role="region" aria-label={t(`inspector_${p.tab}`)} tabIndex={0} className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {p.tab === "checks" && <Checks checks={p.checks} problems={p.problems} seconds={p.seconds} pending={p.station.pending_bytes} onRequest={p.onRequest} />}
        {p.tab === "details" &&
          (p.entry ? (
            p.entry.kind === "request" ? (
              <RequestDetails entry={p.entry} canReadLogs={p.canReadLogs} />
            ) : (
              <LineDetails key={p.entry.key} line={p.entry.line} count={p.entry.count} onRequest={p.onRequest} />
            )
          ) : (
            <EmptyState title={t("detailsNone")} description={t("detailsNoneBody")} />
          ))}
        {p.tab === "computer" &&
          (p.reported?.computer ? (
            <div className="px-4 py-3">
              <h2 className="sr-only">{t("computerTitle")}</h2>
              <ComputerHistoryView station={p.reported} />
            </div>
          ) : (
            <EmptyState title={t("computerNone")} description={t("check_computer_unknown")} />
          ))}
        {p.tab === "try" && <TryIt station={p.station} series={p.series} />}
      </div>
    </section>
  );
}

const CAUSE: Partial<Record<Check["id"], (r: AgentRequest) => boolean>> = {
  access: isAccessRefusal,
  requests: (r) => r.status >= 400 && !isAccessRefusal(r),
  rejected: (r) => (r.rejected ?? 0) > 0,
};

function Checks({ checks, problems, seconds, pending, onRequest }: { checks: Check[]; problems: AgentRequest[]; seconds: number; pending: number; onRequest: (id: string) => boolean }) {
  const t = useT(stationsMessages);
  return (
    <ul className="divide-y divide-line">
      {[...checks].sort((a, b) => ORDER[a.state] - ORDER[b.state]).map((c) => {
        const cause = CAUSE[c.id];
        const newest = c.text === "bad" && cause ? problems.find(cause) : undefined;
        return (
          <li key={c.id} id={`check-${c.id}`} className="flex min-w-0 flex-col gap-0.5 px-4 py-2.5">
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-fg">{t(`check_${c.id}`)}</span>
              <StatusBadge status={c.state}>{t(`checkState_${c.state}`)}</StatusBadge>
            </span>
            <span className="break-words text-sm text-fg-muted">
              {t(`check_${c.id}_${c.text}` as Parameters<typeof t>[0], { count: c.count ?? 0, total: c.total ?? 0, names: [...(c.names ?? []), ...(c.troubles ?? []).map((x) => t(`computer_${x}`))].join(", "), minutes: Math.ceil(seconds / 60), size: formatBytes(pending) })}
            </span>
            {c.id === "rejected" && <Rejections items={rejectedChannels(problems)} />}
            {newest && (
              <button type="button" onClick={() => onRequest(newest.request_id)} className="min-h-6 self-start text-sm font-medium text-link hover:underline">
                {t("checkShow")}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Rejections({ items }: { items: Rejection[] }) {
  const t = useT(stationsMessages);
  if (items.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-col gap-2.5">
      {items.map((x) => {
        const reason = knownReason(x.reason);
        return (
          <li key={`${x.channel_id} ${x.reason}`} className="text-sm">
            <span className="flex justify-between gap-3 font-mono text-[0.8125rem] font-medium text-fg">
              <span className="break-all">{x.channel_id || "–"}</span>
              <span className="tabular-nums">×{formatNumber(x.count)}</span>
            </span>
            <span className="block text-fg">{reason ? t(`rejection_${reason}`) : x.reason}</span>
            <span className="block break-words font-mono text-xs text-fg-muted">{x.detail}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Part({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-fg-muted">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(5rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-fg-muted">{k}</dt>
          <dd className="break-all font-mono text-[0.8125rem] text-fg">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function RequestDetails({ entry, canReadLogs }: { entry: Extract<StreamEntry, { kind: "request" }>; canReadLogs: boolean }) {
  const t = useT(stationsMessages);
  const r = entry.request;
  const advice = r.status >= 400 ? adviceFor(r.status) : null;
  const facts: [string, ReactNode][] = [
    [t("requestStatus"), <StatusBadge key="s" status={r.status >= 400 ? "stopped" : r.rejected ? "late" : "ok"}>{r.status}</StatusBadge>],
    [t("detailsService"), r.service],
    [t("detailsCaller"), r.caller || t("detailsCallerNone")],
    ...(entry.count > 1
      ? ([[t("detailsTimes"), formatNumber(entry.count)], [t("detailsFirst"), clock(entry.since)], [t("detailsLast"), clock(entry.time)]] as [string, ReactNode][])
      : ([[t("requestTime"), clock(r.time)]] as [string, ReactNode][])),
    ...(r.accepted === null ? [] : ([[t("detailsReadings"), t("requestReadings", { accepted: entry.accepted, rejected: r.rejected ?? 0 })]] as [string, ReactNode][])),
    [t("requestDuration"), t("ms", { ms: r.duration_ms })],
    [t("requestSize"), formatBytes(r.body_bytes)],
    [t("requestId"), r.request_id],
  ];
  return (
    <>
      <div className="border-b border-line px-4 py-3">
        <p className="break-all font-mono text-sm font-semibold text-fg">{r.method} {r.path}</p>
        {r.status >= 400 && <p className="mt-1 break-words text-sm text-bad">{r.error || r.code}</p>}
      </div>
      {advice && (
        <Part title={t("detailsWhatToDo")}>
          <p className="text-sm text-fg">{t(`advice_${advice}`)}</p>
        </Part>
      )}
      {r.rejections.length > 0 && (
        <Part title={t("detailsRejected")}>
          <Rejections items={r.rejections} />
        </Part>
      )}
      <Part title={t("detailsRequest")} actions={<CopyButton variant="ghost" text={JSON.stringify(r, null, 2)} label={t("detailsCopy")} />}>
        <Facts items={facts} />
      </Part>
      {canReadLogs && entry.problem && <Related requestId={r.request_id} />}
    </>
  );
}

function Related({ requestId }: { requestId: string }) {
  const t = useT(stationsMessages);
  const q = useLogLines({ requestId, lastSeconds: 3 * 3600 }, 50);
  const lines = q.lines.filter((l) => l.request_id === requestId && l.message !== "agent request");
  if (q.isPending) return null;
  return (
    <Part title={t("detailsRelated")}>
      {lines.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("detailsRelatedNone")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {lines.map((l, i) => (
            <li key={`${l.time} ${i}`} className="font-mono text-xs">
              <span className="text-fg-muted">{clock(l.time)} {l.service} </span>
              <span className="break-words text-fg">{l.message}</span>
              <span className="block break-all text-fg-muted">{Object.entries(l.fields).map(([k, v]) => `${k}=${v}`).join(" ")}</span>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

function LineDetails({ line: l, count, onRequest }: { line: LogLine; count: number; onRequest: (id: string) => boolean }) {
  const t = useT(stationsMessages);
  const [gone, setGone] = useState(false);
  const id = requestIdOf(l);
  const fields = Object.entries(l.fields);
  return (
    <>
      <div className="border-b border-line px-4 py-3">
        <p className="break-words text-sm font-semibold text-fg">{l.message}</p>
        <p className={`mt-0.5 font-mono text-xs ${l.level === "error" ? "text-bad" : l.level === "warn" ? "text-warn" : "text-fg-muted"}`}>
          {l.level} · {l.service} · {clock(l.time)}
          {count > 1 && ` · ${t("streamTimes", { count })}`}
        </p>
        {id && !gone && (
          <button type="button" onClick={() => setGone(!onRequest(id))} className="mt-1.5 text-sm font-medium text-link hover:underline">
            {t("detailsShowRequest")}
          </button>
        )}
        {gone && <p role="status" className="mt-1.5 text-sm text-fg-muted">{t("detailsRequestGone")}</p>}
      </div>
      {fields.length > 0 && (
        <Part title={t("detailsFields")}>
          <Facts items={fields} />
        </Part>
      )}
      {l.raw && (
        <Part title={t("detailsRaw")} actions={<CopyButton variant="ghost" text={l.raw} label={t("detailsCopy")} />}>
          <pre className="whitespace-pre-wrap break-all font-mono text-xs text-fg-muted">{l.raw}</pre>
        </Part>
      )}
    </>
  );
}

function TryIt({ station, series }: { station: StationRow; series: (Observation[] | undefined)[] }) {
  const t = useT(stationsMessages);
  const [id, setId] = useState(station.channels[0]?.id ?? "");
  const i = station.channels.findIndex((c) => c.id === id);
  const next = (series[i]?.at(-1)?.seq ?? 0) + 1;
  return (
    <>
      <div className="flex flex-col gap-2 border-b border-line px-4 py-3">
        <p className="text-sm text-fg-muted">{t("tryBody")}</p>
        {station.channels.length > 1 && <Select fieldSize="xs" width="auto" className="self-start" aria-label={t("tryChannel")} value={id} onChange={(e) => setId(e.target.value)} options={station.channels.map((c) => ({ value: c.id, label: c.id }))} />}
      </div>
      {SNIPPETS.map((kind) => {
        const text = snippet(kind, station.station_id, station.channels[i], next);
        return (
          <Part key={kind} title={t(`try_${kind}`)} actions={<CopyButton variant="ghost" text={text} />}>
            {kind === "curl" && <p className="mb-2 text-sm text-fg-muted">{t("try_curlNote")}</p>}
            <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-2 p-3 font-mono text-xs text-fg">{text}</pre>
          </Part>
        );
      })}
    </>
  );
}
