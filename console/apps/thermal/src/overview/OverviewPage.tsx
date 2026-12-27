import { useState } from "react";
import { Link } from "react-router";
import { CheckCircle2 } from "lucide-react";
import { formatRelative } from "@openkaldera/app-sdk";
import { Button, EmptyState, ErrorState, Loading, useNow } from "@openkaldera/ui";
import { useHotspots, useOverview, useVolcanoes, useVrp } from "../api/client";
import type { Alarm, Camera, Overview } from "../api/schemas";
import { ThermalPage, useTT, useVolcano, type Volcano } from "../shared/frame";
import { LevelBadge, num, Panel, roiState } from "../shared/ui";
import { HotspotMap, MapKey } from "../visual/HotspotMap";
import { RegionTemps } from "../visual/RegionTemps";
import { TempScale, ThermalFrame } from "../visual/ThermalFrame";
import { VrpChart, VrpKey } from "../visual/VrpChart";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MORE = 6;

export function OverviewPage() {
  const t = useTT();
  const { volcano } = useVolcano();
  const o = useOverview(volcano?.id ?? null);
  const now = useNow(30_000);
  const body = (() => {
    if (o.error) return <ErrorState error={o.error} onRetry={() => void o.refetch()} />;
    if (!o.data || !volcano) return <Loading label={t("loading")} />;
    return (
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <AlarmStrip alarms={o.data.alarms} now={now} />
        {o.data.cameras.length === 0 ? <EmptyState title={t("noCameras")} description={t("noCamerasBody")} headingLevel={2} /> : <Cameras cameras={o.data.cameras} now={now} />}
        <Satellite volcano={volcano} o={o.data} now={now} />
      </div>
    );
  })();
  return <ThermalPage title={t("overviewTitle")} description={volcano ? t("overviewDescription", { volcano: volcano.name }) : undefined}>{body}</ThermalPage>;
}

/** Every active thermal alarm on one ground, a line each. */
function AlarmStrip({ alarms, now }: { alarms: Alarm[]; now: number }) {
  const t = useTT();
  if (alarms.length === 0)
    return (
      <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-muted">
        <CheckCircle2 aria-hidden className="size-4 shrink-0 text-ok" />
        <span className="font-medium text-fg">{t("allQuiet")}</span>
        {t("allQuietBody")}
      </p>
    );
  return (
    <section aria-label={t("alarmsNow")} className={`flex flex-col gap-1.5 rounded-xl px-[min(1rem,var(--d-pad))] py-2.5 ${alarms.some((a) => a.level === "warning") ? "bg-bad-soft" : "bg-warn-soft"}`}>
      {alarms.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
          <h2 className="font-semibold text-fg">{t(`ak_${a.kind}`)}</h2>
          <LevelBadge level={a.level} />
          <p className="text-fg">{a.detail}</p>
          <span className="ms-auto flex items-center gap-3 text-xs text-fg-muted">
            {formatRelative(a.at, now)}
            {a.camera ? <Link to={`/thermal/cameras/${encodeURIComponent(a.camera)}`} className="text-link hover:underline">{t("openCamera")}</Link> : <Link to="/thermal/hotspots" className="text-link hover:underline">{t("openHotspots")}</Link>}
          </span>
        </div>
      ))}
    </section>
  );
}

const isLate = (c: Camera, now: number) => !c.latest_frame || now - Date.parse(c.latest_frame.at) > HOUR;

/** Hot regions first, then anomalous ones, then cameras without a recent readable frame. */
function urgency(c: Camera, now: number) {
  const states = c.rois.map((r) => roiState(r, r.latest));
  return states.includes("hot") ? 0 : states.includes("anomalous") ? 1 : isLate(c, now) || c.latest_frame?.status === "failed" ? 2 : 3;
}

/** The regions' temperatures lead, beside the camera that needs a look first; the other cameras follow. */
function Cameras({ cameras, now }: { cameras: Camera[]; now: number }) {
  const t = useTT();
  const [all, setAll] = useState(false);
  const [first, ...others] = [...cameras].sort((a, b) => urgency(a, now) - urgency(b, now) || a.label.localeCompare(b.label));
  const shown = all ? others : others.slice(0, MORE);
  return (
    <>
      <div className="grid gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel id="th-temps" title={t("temps24hTitle")}>
          <RegionTemps cameras={cameras} now={now} height={340} />
        </Panel>
        {first && <Panel id="th-camera" title={t("latestFrame")}><CameraFrame cam={first} now={now} scale /></Panel>}
      </div>
      {others.length > 0 && (
        <Panel id="th-cameras" title={t("otherCameras")} actions={others.length > MORE ? <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("showFewer") : t("showAllCameras", { n: others.length })}</Button> : undefined}>
          <ul className="grid gap-[var(--d-gap)] sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((c) => <li key={c.sid} className="min-w-0"><CameraFrame cam={c} now={now} /></li>)}
          </ul>
        </Panel>
      )}
    </>
  );
}

function CameraFrame({ cam, now, scale }: { cam: Camera; now: number; scale?: boolean }) {
  const t = useTT();
  const f = cam.latest_frame;
  const to = `/thermal/cameras/${encodeURIComponent(cam.sid)}`;
  const age = !f ? t("noFrame") : isLate(cam, now) ? t("frameLate", { when: formatRelative(f.at, now) }) : formatRelative(f.at, now);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-fg-muted">
        <Link to={to} className="text-sm font-medium text-link hover:underline">{cam.label}</Link>
        {cam.station}
        <span className={`ms-auto ${isLate(cam, now) ? "font-medium text-warn" : ""}`}>{age}</span>
      </p>
      <Link to={to} aria-label={t("openCameraNamed", { camera: cam.label })} className="block rounded-lg focus-visible:outline-2 focus-visible:outline-accent">
        <ThermalFrame sid={cam.sid} sha256={f?.status === "ok" ? f.sha256 : null} rois={cam.rois} label={cam.label} compact />
      </Link>
      {scale && f?.status === "ok" && <TempScale lo={f.t_min} hi={f.t_max} />}
      {f?.status === "failed" && <p className="text-xs text-bad">{t("frameFailed", { error: f.error })}</p>}
    </div>
  );
}

function Satellite({ volcano, o, now }: { volcano: Volcano; o: Overview; now: number }) {
  const t = useTT();
  const from = new Date(Math.floor((now - 7 * DAY) / HOUR) * HOUR).toISOString();
  const from30 = new Date(Math.floor((now - 30 * DAY) / DAY) * DAY).toISOString();
  const hs = useHotspots(volcano.id, from);
  const vrp = useVrp(volcano.id, from30);
  const vols = useVolcanoes();
  const warning = vols.data?.find((v) => v.id === volcano.id)?.tuning.alarm.warning_vrp_mw ?? null;
  const h = o.hotspots;
  return (
    <div className="grid gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Panel id="th-vrp" title={t("vrpTitle", { n: 30 })} actions={<Link to="/thermal/hotspots" className="text-sm text-link hover:underline">{t("openHotspots")}</Link>}>
        {vrp.error ? <ErrorState error={vrp.error} onRetry={() => void vrp.refetch()} /> : !vrp.data ? <Loading label={t("loading")} /> : (
          <>
            <VrpChart vrp={vrp.data} warning={warning} height={300} />
            <VrpKey vrp={vrp.data} />
          </>
        )}
      </Panel>
      <Panel id="th-map" title={t("mapTitle", { n: 7 })}>
        {hs.error ? <ErrorState error={hs.error} onRetry={() => void hs.refetch()} /> : !hs.data ? <Loading label={t("loading")} /> : (
          <>
            <p className="mb-2 text-sm text-fg-muted">{t("hotspotCounts", { day: h.count_24h, week: h.count_7d, radius: num(h.radius_km, 1) })}</p>
            <HotspotMap volcano={volcano} radiusKm={h.radius_km} hotspots={hs.data.hotspots} now={now} height={270} />
            <MapKey volcano={volcano} radiusKm={h.radius_km} hotspots={hs.data.hotspots} now={now} />
          </>
        )}
      </Panel>
    </div>
  );
}
