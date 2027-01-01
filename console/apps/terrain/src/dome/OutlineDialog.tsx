import { useCallback, useMemo, useState } from "react";
import { useNotify } from "@openkaldera/app-sdk";
import { typedNumber } from "@openkaldera/registry";
import { Button, Dialog, ErrorNote, ErrorState, FormField, GeoMap, Input, Loading, type LonLat, type MapOverlay } from "@openkaldera/ui";
import { useSaveSettings, useSurveyMap, type Survey, type SurveyMap, type Volcano } from "../api";
import { useTT } from "../messages";
import { circle, cornersOf, heights, type Ring } from "../model";
import { Picture, shade, useRaster } from "../raster";
import { ringPath } from "./Change";

const MOST = 200;

/** The dome's edge, clicked on the latest survey or given as a circle. Only what lies inside counts as dome. */
export function OutlineDialog({ v, survey, onClose }: { v: Volcano; survey: Survey; onClose: () => void }) {
  const t = useTT();
  const notify = useNotify();
  const q = useSurveyMap(survey.id, null, v.settings_version);
  const save = useSaveSettings(v.id);
  const [ring, setRing] = useState<Ring>(v.settings.dome.outline);
  const middle = { lat: (survey.area.south + survey.area.north) / 2, lon: (survey.area.west + survey.area.east) / 2 };
  const [lat, setLat] = useState(middle.lat.toFixed(5));
  const [lon, setLon] = useState(middle.lon.toFixed(5));
  const [radius, setRadius] = useState("100");
  const [y, x, r] = [typedNumber(lat), typedNumber(lon), typedNumber(radius)];
  const round = y !== null && Math.abs(y) <= 90 && x !== null && Math.abs(x) <= 180 && r !== null && r >= 5 && r <= 5000 ? circle({ lat: y, lon: x }, r) : null;
  const submit = () =>
    save.mutate({ version: v.settings_version, settings: { ...v.settings, dome: { ...v.settings.dome, outline: ring } } }, { onSuccess: () => { notify({ type: "success", header: t("outlineSaved") }); onClose(); } });
  return (
    <Dialog
      open size="xl" title={t("outlineTitle")} description={t("outlineBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" disabled={ring.length < 3} loading={save.isPending} onClick={submit}>{t("saveOutline")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <Loading label={t("loading")} /> : <Draw map={q.data} ring={ring} onPick={(p) => ring.length < MOST && setRing([...ring, [Number(p.lon.toFixed(7)), Number(p.lat.toFixed(7))]])} />}
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="me-auto text-sm text-fg-muted">{t("corners", { n: ring.length })}</p>
          <Button size="sm" disabled={ring.length === 0} onClick={() => setRing(ring.slice(0, -1))}>{t("undoCorner")}</Button>
          <Button size="sm" variant="ghost" disabled={ring.length === 0} onClick={() => setRing([])}>{t("clearOutline")}</Button>
        </div>
        <fieldset className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <legend className="mb-2 text-sm font-semibold text-fg">{t("orCircle")}</legend>
          <FormField label={t("lat")}><Input inputMode="text" value={lat} onChange={(e) => setLat(e.target.value)} /></FormField>
          <FormField label={t("lon")}><Input inputMode="text" value={lon} onChange={(e) => setLon(e.target.value)} /></FormField>
          <FormField label={t("radius")}><Input inputMode="decimal" value={radius} onChange={(e) => setRadius(e.target.value)} /></FormField>
          <Button disabled={!round} onClick={() => round && setRing(round)}>{t("useCircle")}</Button>
        </fieldset>
        <ErrorNote error={save.error} />
      </div>
    </Dialog>
  );
}

function Draw({ map, ring, onPick }: { map: SurveyMap; ring: Ring; onPick: (p: LonLat) => void }) {
  const t = useTT();
  const pixel = useMemo(() => shade(heights(map), map.cols, map.rows, map.step_m), [map]);
  const url = useRaster(map.cols, map.rows, pixel);
  const extent = useMemo(() => cornersOf(map.area), [map]);
  const overlay: MapOverlay = useCallback(({ project, unit }) => (
    <g aria-hidden>
      {ring.length > 1 && <path d={ringPath(ring, project)} fill="var(--c-accent)" fillOpacity={0.2} stroke="var(--c-accent)" strokeWidth={2.5 * unit} />}
      {ring.map(([lon, lat], i) => { const p = project({ lon, lat }); return <circle key={i} cx={p.x} cy={p.y} r={4 * unit} fill="var(--c-surface)" stroke="var(--c-accent)" strokeWidth={2 * unit} />; })}
    </g>
  ), [ring]);
  return <GeoMap label={t("outlineAria")} points={[]} links={[]} hiddenCount={0} extent={extent} underlay={({ project }) => <Picture url={url} area={map.area} project={project} />} overlay={overlay} onPick={onPick} height={420} />;
}
