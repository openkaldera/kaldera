import { Link } from "react-router";
import { clsx } from "clsx";
import { formatRelative } from "@openkaldera/app-sdk";
import { AlarmActions } from "../alarms/AlarmActions";
import type { ReasonKind, River } from "../api/schemas";
import { useLT } from "../shared/frame";
import { reasonText } from "../shared/reasons";
import { RiverSchematic } from "../shared/RiverSchematic";
import { AlarmBadge, ThresholdBar, useMinutesText } from "../shared/ui";
import { alarmOf, riverGauges, type LaharData } from "../shared/useLaharData";

/** Reasons the rain bars of the row already show. */
const IN_BARS: ReasonKind[] = ["rain_1h", "rain_3h", "rain_24h"];

/** One river: its state and why, rain against its thresholds, what lies along the channel, and what to do about it. */
export function RiverRow({ d, river, scaleKm, now }: { d: LaharData; river: River; scaleKm: number; now: number }) {
  const t = useLT();
  const minutes = useMinutesText();
  const alarm = alarmOf(d, river.id);
  const rain = d.overview.rivers.find((x) => x.river_id === river.id)?.rain;
  const th = river.thresholds;
  const points = d.points.filter((p) => p.river_id === river.id);
  const event = alarm?.flow_event_id ? d.events.find((e) => e.id === alarm.flow_event_id) ?? null : null;
  const next = event?.arrivals.find((x) => !x.passed && points.find((p) => p.id === x.point_id)?.kind === "village");
  const place = next && points.find((p) => p.id === next.point_id)?.display_name;
  const toEta = next ? Date.parse(next.eta) - now : 0;
  const state = alarm?.state ?? "normal";
  const why = (alarm?.reasons ?? []).filter((r) => !IN_BARS.includes(r.kind));
  return (
    <li
      className={clsx(
        "grid gap-x-6 gap-y-3 px-4 py-4 @2xl:grid-cols-2 @5xl:grid-cols-[13rem_9rem_minmax(0,1fr)_13rem] @5xl:items-center",
        (state === "flow" || state === "warning") && "bg-bad-soft",
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="type-subheading min-w-0 break-words text-fg">
            <Link to={`/lahar/alarms?river=${river.id}`} className="hover:underline">{river.display_name}</Link>
          </h3>
          <AlarmBadge state={state} size={state === "normal" ? "md" : "lg"} />
        </div>
        {next && place && (
          <p className="mt-1.5 text-sm font-semibold text-bad">{t(toEta >= 0 ? "frontEta" : "frontDue", { place, time: minutes(toEta) })}</p>
        )}
        {why.length > 0 && (
          <ul className="mt-1.5 flex flex-col gap-0.5 text-xs text-fg">
            {why.map((r) => <li key={`${r.kind}-${r.detector_id}`}>{reasonText(t, r, d.detectors)}</li>)}
          </ul>
        )}
        {alarm && state !== "normal" && (
          <p className="mt-1.5 text-xs text-fg-muted">
            {t("since", { when: formatRelative(alarm.since, now) })}
            {alarm.warnings[0] && ` · ${t("lastWarning", { when: formatRelative(alarm.warnings[0].at, now) })}`}
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-x-4 gap-y-2 @2xl:grid-cols-1">
        {rain && (
          <>
            <ThresholdBar label={t("rain1h")} value={rain.r1h} watch={th.rain_1h_mm.watch} warning={th.rain_1h_mm.warning} />
            <ThresholdBar label={t("rain3h")} value={rain.r3h} watch={th.rain_3h_mm.watch} warning={th.rain_3h_mm.warning} />
            <ThresholdBar label={t("rain24h")} value={rain.r24h} watch={th.rain_24h_mm.watch} warning={th.rain_24h_mm.warning} />
          </>
        )}
      </div>
      <div className="min-w-0 @2xl:col-span-2 @5xl:col-span-1">
        <RiverSchematic
          compact
          river={river}
          scaleKm={scaleKm}
          detectors={d.detectors.filter((x) => x.river_id === river.id)}
          detectorStatus={d.overview.detectors}
          points={points}
          gauges={riverGauges(d, river.id)}
          event={event}
          now={now}
        />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 @2xl:col-span-2 @5xl:col-span-1 @5xl:flex-col @5xl:items-start">
        {alarm && <AlarmActions river={river} alarm={alarm} points={points} event={event} volcano={d.volcano.name} />}
        {event && <Link to={`/lahar/flow/events/${event.id}`} className="text-sm text-link hover:underline">{t("openDetection")}</Link>}
      </div>
    </li>
  );
}
