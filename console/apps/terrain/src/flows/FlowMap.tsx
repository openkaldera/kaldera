import { useCallback, useMemo, useState } from "react";
import { CHANCE_NARROW_FILL, chanceClass, ChanceKey, chanceText, HazardFailed, HazardLegend, HazardToggle, hazardUnderlay, useHazardMaps } from "@openkaldera/registry";
import { GeoMap, type LonLat, type MapOverlay, type MapPoint } from "@openkaldera/ui";
import { useRunRivers, type Run, type RunMap, type Summary, type Volcano } from "../api";
import { useTT } from "../messages";
import { chanceAt, chances, cornersOf, fromLocal, runArea, toLocal } from "../model";
import { Picture, useChanceColours, useRaster } from "../raster";
import { directionText, one } from "../texts";
import type { Layer } from "./Result";

export function FlowMap({ run, map, sum, layer, v }: { run: Run; map: RunMap; sum: Summary; layer: Layer; v: Volcano }) {
  const t = useTT();
  const [spot, setSpot] = useState<LonLat | null>(null);
  const [zones, setZones] = useState(false);
  const hazards = useHazardMaps([v.id]);
  const rivers = useRunRivers(run.id).data;
  const colours = useChanceColours();
  const values = useMemo(() => chances((layer === "surge" ? map.surge : null) ?? map.flow), [map, layer]);
  const pixel = useCallback((i: number) => colours[chanceClass(values[i] ?? 0)] ?? null, [values, colours]);
  const url = useRaster(map.cols, map.rows, pixel);
  const area = useMemo(() => runArea(map, sum.summit), [map, sum.summit]);
  const extent = useMemo(() => [...cornersOf(area), sum.summit], [area, sum.summit]);

  // Places far from every flow would shrink the map; the table lists them.
  const [dx, dy] = [(area.east - area.west) * 0.3 + 0.01, (area.north - area.south) * 0.3 + 0.01];
  const near = (p: LonLat) => p.lon > area.west - dx && p.lon < area.east + dx && p.lat > area.south - dy && p.lat < area.north + dy;
  const points: MapPoint[] = [
    { id: "summit", name: v.display_name, kind: "volcano", status: "facility", ...sum.summit },
    ...sum.places.filter(near).map((p): MapPoint => ({ id: `${p.kind}:${p.id}`, name: p.name, kind: "place", status: "facility", lat: p.lat, lon: p.lon, detail: chanceText((layer === "surge" ? p.surge : p.chance) ?? 0) })),
  ];

  const hazard = zones ? hazardUnderlay(hazards.maps, true) : undefined;
  const underlay: MapOverlay = (view) => (
    <>
      {rivers?.map((r) => (
        <path key={r.id} d={`M${r.line.map(([e, n]) => { const at = view.project(fromLocal(sum.summit, e, n)); return `${at.x.toFixed(1)},${at.y.toFixed(1)}`; }).join("L")}`} fill="none" stroke="var(--c-fg-muted)" strokeWidth={view.unit} strokeDasharray={`${4 * view.unit} ${3 * view.unit}`}>
          <title>{sum.rivers.find((x) => x.id === r.id)?.name}</title>
        </path>
      ))}
      <Picture url={url} area={area} project={view.project} />
      {hazard?.(view)}
    </>
  );
  const overlay: MapOverlay = ({ project, unit }) => {
    if (!spot) return null;
    const at = project(spot);
    return <path aria-hidden d="M-8,0H8M0,-8V8" transform={`translate(${at.x} ${at.y}) scale(${unit})`} stroke="var(--c-fg)" strokeWidth={2} />;
  };
  const read = () => {
    if (!spot) return t("pickHint");
    const [e, n] = toLocal(sum.summit, spot);
    const where = t("away", { km: one(Math.hypot(e, n) / 1000), dir: directionText(t, (Math.atan2(e, n) * 180) / Math.PI) });
    return `${where}: ${t("chance")} ${chanceText(chanceAt(map, values, sum.summit, spot))}`;
  };
  return (
    <div className="flex flex-col gap-2">
      {(hazards.maps.length > 0 || hazards.failed) && <div className="flex items-center justify-end gap-2">{hazards.failed && <HazardFailed />}{hazards.maps.length > 0 && <HazardToggle on={zones} onChange={setZones} />}</div>}
      <GeoMap label={t(layer === "surge" ? "mapSurgeAria" : "mapFlowAria", { volcano: v.display_name })} points={points} links={[]} hiddenCount={0} extent={extent} underlay={underlay} overlay={overlay} onPick={setSpot} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <ChanceKey label={t("chance")} fill={CHANCE_NARROW_FILL} />
        {rivers && rivers.length > 0 && <span className="inline-flex items-center gap-1 text-xs text-fg-muted"><span aria-hidden className="w-4 border-t border-dashed border-fg-muted" />{t("valley")}</span>}
      </div>
      {zones && <HazardLegend maps={hazards.maps} compact />}
      <p aria-live="polite" className="text-xs text-fg-muted">{read()}</p>
    </div>
  );
}
