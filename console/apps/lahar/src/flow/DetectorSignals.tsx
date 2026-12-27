import { useState } from "react";
import { Link } from "react-router";
import { Camera, ExternalLink } from "lucide-react";
import { formatDateTime, formatNumber } from "@openkaldera/app-sdk";
import { useObservations } from "@openkaldera/sdk";
import { ErrorNote, Pager, usePaged } from "@openkaldera/ui";
import { useFlowSeries } from "../api/client";
import type { FlowEvent, River } from "../api/schemas";
import { cameraHref, nearestCamera, useCameras } from "../shared/cameras";
import { TableButton, TimeChart } from "../shared/charts";
import { useLT } from "../shared/frame";
import { DetectorBadge, km, useMinutesText } from "../shared/ui";
import type { LaharData } from "../shared/useLaharData";

const PAGE = 8;
type PlacedDetector = LaharData["detectors"][number];
type Sighting = FlowEvent["stations"][number];

const clock = (iso: string) => formatDateTime(iso, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/**
 * Detector signals from the summit down over one time window, so that a flow moving down the channel reads as a peak
 * that arrives later in each row. With `measured`, each row carries what one detection measured there.
 */
export function DetectorSignals({ d, river, detectors, events, from, to, measured }: { d: LaharData; river: River; detectors: PlacedDetector[]; events: FlowEvent[]; from: string; to: string; measured?: Sighting[] }) {
  const t = useLT();
  const [at, setAt] = useState<number | null>(null);
  const { rows, pager } = usePaged(detectors, river.id, PAGE);
  return (
    <div className="@container">
      <ul className="divide-y divide-line">
        {rows.map((x, i) => (
          <DetectorRow
            key={x.id}
            d={x}
            state={d.overview.detectors.find((s) => s.detector_id === x.id)?.state}
            river={river}
            events={events}
            from={from}
            to={to}
            sighting={measured?.find((s) => s.detector_id === x.id)}
            last={i === rows.length - 1}
            at={at}
            onAt={setAt}
          />
        ))}
      </ul>
      {detectors.length > PAGE && <Pager page={pager.page} pageSize={pager.pageSize} total={pager.total} onPage={pager.onPage} noun={t("detectorsNoun")} />}
    </div>
  );
}

function DetectorRow({ d, state, river, events, from, to, sighting, last, at, onAt }: {
  d: PlacedDetector;
  state?: LaharData["overview"]["detectors"][number]["state"];
  river: River;
  events: FlowEvent[];
  from: string;
  to: string;
  sighting?: Sighting;
  last: boolean;
  at: number | null;
  onAt: (at: number | null) => void;
}) {
  const t = useLT();
  const minutes = useMinutesText();
  const [table, setTable] = useState(false);
  const s = useFlowSeries(d.id, from, to);
  const cams = useCameras();
  const cam = d.camera ? { key: d.camera, name: d.camera, place: "", km: 0 } : nearestCamera(cams, d);
  const th = river.thresholds.flow;
  const unit = s.data?.unit === "cm" ? t("unitCm") : t("unitCounts");
  const markers = events.flatMap((e) => e.stations.filter((st) => st.detector_id === d.id).map((st) => ({ at: Date.parse(st.onset), label: `${t("onset")} ${clock(st.onset)}, ${t(`review_${e.status}`)}` })));
  return (
    <li className="grid gap-x-6 gap-y-2 py-4 first:pt-1 last:pb-0 @4xl:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="min-w-0 text-xs text-fg-muted">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="type-subheading min-w-0 break-words text-fg">{d.display_name}</h3>
          {state && <DetectorBadge state={state} />}
        </div>
        <p className="mt-0.5">{t("kmFromSummit", { km: km(d.distance_km) })}</p>
        <p>
          {t(`kind_${d.kind}`)}
          {" · "}
          {d.site_id && d.inRegistry ? <Link to={`/network/sites/${d.site_id}`} className="text-link hover:underline">{d.siteName ?? d.site_id}</Link> : t("notInRegistry")}
        </p>
        {sighting && (
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm tabular-nums">
            <dt className="text-fg-muted">{t("onset")}</dt>
            <dd className="text-fg">{clock(sighting.onset)}</dd>
            <dt className="text-fg-muted">{t("peak")}</dt>
            <dd className="text-fg">{t("peakAt", { v: formatNumber(sighting.peak), at: clock(sighting.peak_at) })}</dd>
            <dt className="text-fg-muted">{t("duration")}</dt>
            <dd className="text-fg">{minutes(sighting.duration_s * 1000)}</dd>
          </dl>
        )}
        <div className="mt-2 flex flex-col items-start gap-1">
          {cam && (
            <Link to={cameraHref(cam.key)} className="inline-flex items-center gap-1 text-link hover:underline">
              <Camera aria-hidden className="size-3.5 shrink-0" />
              {d.camera ? t("openCamera") : t("nearestCamera", { name: cam.place || cam.name, km: cam.km })}
            </Link>
          )}
          {d.cctv_url && (
            <a href={d.cctv_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-link hover:underline">
              <ExternalLink aria-hidden className="size-3.5 shrink-0" />
              {t("openCctv")}
            </a>
          )}
          {d.station && d.channel && <PlatformTelemetry station={d.station} channel={d.channel} />}
        </div>
      </div>
      <div className="min-w-0">
        {s.error ? (
          <ErrorNote error={s.error} />
        ) : !s.data ? (
          <div className="h-36 animate-pulse rounded-md bg-surface-2 motion-reduce:animate-none" />
        ) : (
          <>
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-fg-muted">{t("amplitudeUnit", { unit })}</p>
              <TableButton label={d.display_name} on={table} onChange={setTable} />
            </div>
            <TimeChart
              label={t("amplitudeChart", { name: d.display_name })}
              unit={unit}
              digits={0}
              height={last ? 156 : 140}
              axis={last}
              labelRoom
              table={table}
              cursorAt={at}
              onCursor={onAt}
              from={Date.parse(s.data.from)}
              stepMs={s.data.step_s * 1000}
              series={[{ id: d.id, label: d.display_name, values: s.data.values, color: "var(--c-fg)", kind: "line" }]}
              thresholds={d.kind === "water_level" ? [] : [{ value: th.watch, label: t("thWatch", { v: th.watch }), tone: "warn" }, { value: th.detection, label: t("thDetection", { v: th.detection }), tone: "bad" }]}
              gaps={s.data.gaps}
              markers={markers}
            />
          </>
        )}
      </div>
    </li>
  );
}

/** What the platform's own telemetry holds for the station's channel in the last hour. */
function PlatformTelemetry({ station, channel }: { station: string; channel: string }) {
  const t = useLT();
  const to = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const q = useObservations({ station, channel, from: new Date(to.getTime() - 3_600_000).toISOString(), to: to.toISOString(), limit: 1000 });
  const n = q.data?.count ?? 0;
  return <span>{q.isPending ? t("telemetryChecking") : q.error ? t("telemetryUnavailable") : t("telemetryCount", { n, station, channel })}</span>;
}
