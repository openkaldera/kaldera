import { useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Pencil } from "lucide-react";
import { displayZone, formatRelative, zoneLabel } from "@openkaldera/app-sdk";
import { useRecordVolcano } from "@openkaldera/registry";
import { Button, ErrorState, Loading, Select, useNow } from "@openkaldera/ui";
import { useCamera, useFrames, useSeries, useVolcanoes } from "../api/client";
import { FRAME_ROI, type Camera, type Frame, type Sample } from "../api/schemas";
import { ThermalPage, useThermalPermissions, useTT } from "../shared/frame";
import { clock, degC, metricOf, Panel, rampColor, roiName, roiState, StateBadge, when } from "../shared/ui";
import { ChartKey, TempChart } from "../visual/TempChart";
import { TempScale, ThermalFrame } from "../visual/ThermalFrame";
import { RoiEditor } from "./RoiEditor";

const WINDOWS = [6, 24, 72, 168] as const;
const STATE_ORDER = ["hot", "anomalous", "normal", "none"];

export function CameraPage() {
  const t = useTT();
  const sid = decodeURIComponent(useParams().sid ?? "");
  const cam = useCamera(sid);
  useRecordVolcano(cam.data?.volcano_id);
  const perms = useThermalPermissions();
  const [editing, setEditing] = useState(false);
  const body = (() => {
    if (cam.error) return <ErrorState error={cam.error} onRetry={() => void cam.refetch()} />;
    if (!cam.data) return <Loading label={t("loading")} />;
    return editing ? <RoiEditor cam={cam.data} onDone={() => setEditing(false)} /> : <CameraView cam={cam.data} />;
  })();
  const actions = cam.data && !editing && perms.can("thermal.cameras.update") ? <Button onClick={() => setEditing(true)}><Pencil aria-hidden className="size-4" />{t("editRegions")}</Button> : undefined;
  return (
    <ThermalPage title={cam.data?.label ?? t("cameraTitle")} description={cam.data ? t("cameraDescription", { station: cam.data.station, sid: cam.data.sid }) : undefined} actions={actions} needsVolcano={false}>
      {body}
    </ThermalPage>
  );
}

function CameraView({ cam }: { cam: Camera }) {
  const t = useTT();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const hours = WINDOWS.find((h) => String(h) === params.get("hours")) ?? 24;
  const to = new Date(Math.ceil(now / 60_000) * 60_000).toISOString();
  const from = new Date(Date.parse(to) - hours * 3_600_000).toISOString();
  const series = useSeries(cam.sid, from, to);
  const frames = useFrames(cam.sid, from, to);
  const vols = useVolcanoes();
  const z = vols.data?.find((v) => v.id === cam.volcano_id)?.tuning.anomaly_z ?? 4;
  const [picked, setPicked] = useState<{ sha: string; at: string } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const shownSha = picked?.sha ?? (cam.latest_frame?.status === "ok" ? cam.latest_frame.sha256 : null);
  const shownFrame = (frames.data ?? []).find((f) => f.sha256 === shownSha) ?? (cam.latest_frame?.sha256 === shownSha ? cam.latest_frame : null);
  // The regions as they read at the frame shown: the sample from that frame when one was picked.
  const atFrame = useMemo(() => {
    if (!picked || !series.data) return null;
    return new Map(series.data.series.map((s) => [s.roi, s.samples.find((x) => x.frame_sha256 === picked.sha) ?? null]));
  }, [picked, series.data]);
  const rois = cam.rois.map((r) => ({ ...r, latest: atFrame ? (atFrame.get(r.id) ?? null) : r.latest }));
  const pick = (s: Sample) => setPicked({ sha: s.frame_sha256, at: s.at });
  // Regions in trouble now first, the whole frame last; picking a frame does not reorder them.
  const rank = (id: string) => {
    if (id === FRAME_ROI) return 9;
    const r = cam.rois.find((x) => x.id === id);
    return r ? STATE_ORDER.indexOf(roiState(r, r.latest)) : 8;
  };
  const charts = [...(series.data?.series ?? [])].sort((a, b) => rank(a.roi) - rank(b.roi));
  const margin = charts.some((s) => s.threshold_c !== null);
  return (
    <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
      <Panel id="th-series" title={t("seriesTitle")} actions={
        <Select aria-label={t("window")} width="auto" value={String(hours)} onChange={(e) => { const p = new URLSearchParams(params); p.set("hours", e.target.value); setParams(p, { replace: true }); }}
          options={WINDOWS.map((h) => ({ value: String(h), label: t("lastHours", { n: h }) }))} />
      }>
        {series.error ? <ErrorState error={series.error} onRetry={() => void series.refetch()} /> : !series.data ? <Loading label={t("loading")} /> : (
          <div className="flex flex-col gap-[var(--d-gap)]">
            {charts.map((s, i) => {
              const name = roiName(t, { id: s.roi, label: s.label });
              const r = rois.find((x) => x.id === s.roi);
              return (
                <section key={s.roi} aria-label={name} className="flex flex-col gap-1" onMouseEnter={() => setFocus(s.roi)} onMouseLeave={() => setFocus(null)}>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3 className="type-subheading text-fg">{name}</h3>
                    <span className="text-xs text-fg-muted">{t(`metric_${s.metric}`)} · {t("seriesCounts", { n: s.count, a: s.anomalies })}</span>
                    {r && (
                      <span className="ms-auto flex items-center gap-2">
                        <StateBadge state={roiState(r, r.latest)} />
                        <span className="type-figure text-lg text-fg">{r.latest ? degC(metricOf(r.latest, r.metric), 1) : "—"}</span>
                      </span>
                    )}
                  </div>
                  <TempChart samples={s.samples} metric={s.metric} threshold={s.threshold_c} from={series.data.from} to={series.data.to} label={name}
                    height={i === 0 ? 280 : 130} picked={picked?.sha ?? null} onPick={pick} z={z} axis={i === charts.length - 1} margin={margin} />
                </section>
              );
            })}
            <div className="flex flex-wrap justify-between gap-x-6 gap-y-1">
              <ChartKey z={z} samples={charts.flatMap((s) => s.samples)} />
              <p className="text-xs text-fg-muted">{t("pickHint")}</p>
            </div>
          </div>
        )}
      </Panel>
      <Panel id="th-frame" className="xl:sticky xl:top-4" title={picked ? t("frameAt", { when: when(picked.at), zone: zoneLabel(displayZone(), Date.parse(picked.at)) }) : t("latestFrame")} actions={
        <>
          {picked && <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>{t("showLatest")}</Button>}
          {shownFrame && <span className="text-xs text-fg-muted">{t(`src_${shownFrame.source === "radiometric" ? "radiometric" : "palette"}`)}</span>}
        </>
      }>
        <ThermalFrame sid={cam.sid} sha256={shownSha} rois={rois} label={cam.label} selected={focus}
          footer={shownFrame ? <TempScale lo={shownFrame.t_min} hi={shownFrame.t_max} /> : undefined} />
        {cam.latest_frame?.status === "failed" && !picked && <p role="status" className="mt-2 text-sm text-bad">{t("frameFailed", { error: cam.latest_frame.error })}</p>}
        {frames.data && <div className="mt-[var(--d-gap)]"><FilmStrip frames={frames.data} shown={shownSha} onPick={(f) => setPicked({ sha: f.sha256, at: f.at })} /></div>}
      </Panel>
    </div>
  );
}

/** The window's frames as a strip of hottest-pixel swatches, newest at the right; each opens its frame. */
function FilmStrip({ frames, shown, onPick }: { frames: Frame[]; shown: string | null; onPick: (f: Frame) => void }) {
  const t = useTT();
  const now = useNow(60_000);
  const list = [...frames].reverse().slice(-72);
  if (list.length === 0) return <p className="text-sm text-fg-muted">{t("noFramesWindow")}</p>;
  const temps = list.flatMap((f) => (f.t_max === null ? [] : [f.t_max]));
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const first = list[0]!.at, last = list[list.length - 1]!.at;
  const long = Date.parse(last) - Date.parse(first) > 86_400_000;
  return (
    <div>
      <div role="group" aria-label={t("filmStrip")} className="flex h-10 items-stretch gap-px overflow-x-auto rounded-md">
        {list.map((f) => {
          const on = f.sha256 === shown;
          return (
            <button key={`${f.at}-${f.sha256}`} type="button" aria-pressed={on} disabled={f.status !== "ok"}
              aria-label={f.status === "ok" ? t("frameButton", { when: when(f.at), max: degC(f.t_max) }) : t("frameButtonFailed", { when: when(f.at) })}
              onClick={() => onPick(f)}
              className={`min-w-2 flex-1 focus-visible:outline-2 focus-visible:outline-accent ${on ? "outline-2 outline-offset-[-2px] outline-[var(--c-fg)]" : ""} ${f.status !== "ok" ? "bg-[repeating-linear-gradient(45deg,var(--c-bad-soft),var(--c-bad-soft)_3px,transparent_3px,transparent_6px)]" : ""}`}
              style={f.status === "ok" && f.t_max !== null ? { background: rampColor(f.t_max, lo, hi) } : undefined} />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-xs text-fg-muted">
        <span>{long ? when(first) : clock(first)}</span>
        {temps.length > 0 && <span>{t("stripHint", { lo: degC(lo), hi: degC(hi) })}</span>}
        <span>{formatRelative(last, now)}</span>
      </div>
    </div>
  );
}
