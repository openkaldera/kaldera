import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { formatDateTime, formatRelative } from "@openkaldera/app-sdk";
import { Container, EmptyState, ErrorState, Loading, Timeline, useNow, type TimelineLane } from "@openkaldera/ui";
import { useBroadcastRef } from "../api/broadcast";
import type { Alarm, AlarmState, River, WarningRecord } from "../api/schemas";
import { LaharPage, useLaharPermissions, useLT } from "../shared/frame";
import { reasonText } from "../shared/reasons";
import { AlarmBadge, alarmLabel, alarmStyle } from "../shared/ui";
import { alarmOf, riversBySeverity, useLaharData, type LaharData } from "../shared/useLaharData";
import { AlarmActions } from "./AlarmActions";

const FRESH: Record<AlarmState, "ok" | "late" | "stopped"> = { normal: "ok", watch: "late", warning: "stopped", flow: "stopped" };

export function AlarmsPage() {
  const t = useLT();
  const q = useLaharData();
  const body = q.noVolcano ? (
    <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />
  ) : q.error ? (
    <ErrorState error={q.error} onRetry={q.refetch} />
  ) : q.pending || !q.data ? (
    <Loading label={t("loading")} />
  ) : q.data.rivers.length === 0 ? (
    <EmptyState title={t("noRivers")} description={t("noRiversBody")} headingLevel={2} />
  ) : (
    <AlarmsBody d={q.data} />
  );
  return <LaharPage title={t("alarmsTitle")}>{body}</LaharPage>;
}

function AlarmsBody({ d }: { d: LaharData }) {
  const t = useLT();
  const now = useNow(30_000);
  const [params] = useSearchParams();
  const focus = params.get("river");
  const rivers = riversBySeverity(d);
  const active = rivers.filter((r) => (alarmOf(d, r.id)?.state ?? "normal") !== "normal").length;
  const lanes: TimelineLane[] = rivers.map((r) => {
    const h = alarmOf(d, r.id)?.history ?? [];
    return {
      key: r.id,
      label: r.display_name,
      segments: h.map((s, i) => ({ start: Date.parse(s.at), end: h[i + 1] ? Date.parse(h[i + 1]!.at) : null, status: FRESH[s.state], label: `${r.display_name}: ${alarmLabel(t, s.state)}, ${formatDateTime(s.at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}` })),
    };
  });
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <section aria-labelledby="lh-active" className="@container overflow-hidden rounded-xl bg-surface">
        <h2 id="lh-active" className="type-heading px-4 py-3.5 text-fg">{active > 0 ? t("activeAlerts", { n: active, total: rivers.length }) : t("allNormal")}</h2>
        <ul className="divide-y divide-line">
          {rivers.map((r) => {
            const a = alarmOf(d, r.id);
            return a ? <AlarmRow key={r.id} d={d} river={r} alarm={a} now={now} focused={focus === r.id} /> : null;
          })}
        </ul>
      </section>
      <Container
        title={t("historyTitle")}
        actions={
          <ul aria-label={t("legend")} className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
            {([["bg-ok", "alarm_normal"], ["bg-warn", "alarm_watch"], ["bg-bad", "warningOrFlow"]] as const).map(([ground, key]) => (
              <li key={key} className="inline-flex items-center gap-1.5"><span aria-hidden className={clsx("size-2.5 rounded-sm", ground)} />{t(key)}</li>
            ))}
          </ul>
        }
      >
        <Timeline label={t("historyLabel")} lanes={lanes} from={now - 48 * 3_600_000} to={now} />
      </Container>
    </div>
  );
}

function AlarmRow({ d, river, alarm, now, focused }: { d: LaharData; river: River; alarm: Alarm; now: number; focused: boolean }) {
  const t = useLT();
  const perms = useLaharPermissions();
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused]);
  const event = alarm.flow_event_id ? d.events.find((e) => e.id === alarm.flow_event_id) ?? null : null;
  const urgent = alarm.state === "flow" || alarm.state === "warning";
  return (
    <li
      ref={ref}
      aria-current={focused || undefined}
      className={clsx("grid gap-x-6 gap-y-3 px-4 py-4 @4xl:grid-cols-[13rem_minmax(0,1fr)_auto]", urgent && "bg-bad-soft", focused && "outline-2 -outline-offset-2 outline-accent")}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="type-subheading min-w-0 break-words text-fg">{river.display_name}</h3>
          <AlarmBadge state={alarm.state} size={alarm.state === "normal" ? "md" : "lg"} />
        </div>
        <p className="mt-1 text-xs text-fg-muted">{t("since", { when: formatRelative(alarm.since, now) })}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {alarm.reasons.length > 0 ? (
          <ul className="flex flex-col gap-1 text-sm text-fg">
            {alarm.reasons.map((r) => (
              <li key={`${r.kind}-${r.detector_id}`} className="flex items-baseline gap-2">
                <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ background: alarmStyle(r.level).fill }} />
                <span className="min-w-0">
                  {reasonText(t, r, d.detectors)}
                  <span className="sr-only">, {alarmLabel(t, r.level)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">{t("noReasons")}</p>
        )}
        {alarm.acknowledged && (
          <p className="text-sm text-fg">
            <span className="text-fg-muted">{t("ackNoteLabel")} </span>
            {t("ackLine", { who: alarm.acknowledged.by, when: formatRelative(alarm.acknowledged.at, now), note: alarm.acknowledged.note })}
          </p>
        )}
        {alarm.warnings.length > 0 && (
          <section aria-label={t("warningsSentTo", { river: river.display_name })}>
            <h4 className="text-xs font-medium text-fg-muted">{t("warningsSent")}</h4>
            <ul className="mt-1 flex flex-col gap-1">
              {alarm.warnings.map((w) => <WarningRow key={w.broadcast_id + w.at} w={w} now={now} canRead={perms.can("broadcast.messages.list")} />)}
            </ul>
          </section>
        )}
        <RiverThresholds river={river} canEdit={perms.can("lahar.settings.update")} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 @4xl:flex-col @4xl:items-end">
        <AlarmActions river={river} alarm={alarm} points={d.points.filter((p) => p.river_id === river.id)} event={event} volcano={d.volcano.name} />
        {event && <Link to={`/lahar/flow/events/${event.id}`} className="text-sm text-link hover:underline">{t("openDetection")}</Link>}
      </div>
    </li>
  );
}

function RiverThresholds({ river, canEdit }: { river: River; canEdit: boolean }) {
  const t = useLT();
  const th = river.thresholds;
  const title = t("thresholdsOf", { river: river.display_name });
  const rows: [string, number | string, number | string][] = [
    [t("pair_rain_1h_mm"), th.rain_1h_mm.watch, th.rain_1h_mm.warning],
    [t("pair_rain_3h_mm"), th.rain_3h_mm.watch, th.rain_3h_mm.warning],
    [t("pair_rain_24h_mm"), th.rain_24h_mm.watch, th.rain_24h_mm.warning],
    [t("pair_event_total_mm"), th.event_total_mm.watch, th.event_total_mm.warning],
    [t("idCurveRow"), t("idCurveValue", th.id_curve.watch), t("idCurveValue", th.id_curve.warning)],
    [t("flowAmplitude"), th.flow.watch, t("flowDetectionValue", { v: th.flow.detection, s: th.flow.min_duration_s })],
  ];
  return (
    <details>
      <summary className="w-fit cursor-pointer text-xs font-medium text-fg-muted hover:text-fg">{title}</summary>
      <table className="mt-2 w-full max-w-xl text-sm">
        <caption className="sr-only">{title}</caption>
        <thead className="text-xs text-fg-muted">
          <tr className="border-b border-line">
            <th scope="col" className="py-1.5 text-start font-medium">{t("threshold")}</th>
            <th scope="col" className="py-1.5 ps-3 text-end font-medium">{t("alarm_watch")}</th>
            <th scope="col" className="py-1.5 ps-3 text-end font-medium">{t("alarm_warning")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, watch, warning]) => (
            <tr key={label} className="border-b border-line last:border-0">
              <th scope="row" className="py-1.5 text-start font-normal text-fg-muted">{label}</th>
              <td className="py-1.5 ps-3 text-end tabular-nums text-fg">{watch}</td>
              <td className="py-1.5 ps-3 text-end tabular-nums text-fg">{warning}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {canEdit && <Link to={`/lahar/settings?tab=thresholds&river=${river.id}`} className="mt-2 inline-block text-sm text-link hover:underline">{t("editThresholds")}</Link>}
    </details>
  );
}

function WarningRow({ w, now, canRead }: { w: WarningRecord; now: number; canRead: boolean }) {
  const t = useLT();
  const b = useBroadcastRef(w.broadcast_id, canRead);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="min-w-0">
        {canRead ? <Link to={`/broadcast/broadcasts/${encodeURIComponent(w.broadcast_id)}`} className="text-link hover:underline">{b.data?.title ?? w.title}</Link> : w.title}
        <span className="text-xs text-fg-muted"> · {t("warningBy", { who: w.by, when: formatRelative(w.at, now) })}</span>
      </span>
      {b.data && <span className="text-xs text-fg-muted">{t("broadcastStatus", { status: b.data.status })}</span>}
    </li>
  );
}
