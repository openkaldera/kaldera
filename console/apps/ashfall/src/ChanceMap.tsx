import { useMemo, useState } from "react";
import { CHANCE_FILL, chanceClassText, ChanceKey, CHANCES, chanceText } from "@openkaldera/registry";
import { GeoMap, type LonLat, type MapOverlay, type MapPoint } from "@openkaldera/ui";
import type { FullRun, Grid } from "./api";
import { useAT } from "./messages";
import { areaFrom, gridPoint, reachesEdge, valueAt } from "./model";
import { awayText, fromSummit, levelText } from "./texts";

/** The corners of what the map must show: the summit, the places and wherever the lowest load has a chance. */
function corners(run: FullRun, grid: Grid): LonLat[] {
  const { side } = grid;
  const seen: LonLat[] = [run.vent, ...run.places];
  (grid.chance[0] ?? []).forEach((v, i) => {
    if (v >= CHANCES[0]) seen.push(gridPoint(run.vent, grid, i % side, Math.floor(i / side)));
  });
  const lat = seen.map((p) => p.lat);
  const lon = seen.map((p) => p.lon);
  const margin = 0.05;
  const [w, e, s, n] = [Math.min(...lon) - margin, Math.max(...lon) + margin, Math.min(...lat) - margin, Math.max(...lat) + margin];
  return [{ lon: w, lat: s }, { lon: e, lat: s }, { lon: e, lat: n }, { lon: w, lat: n }];
}

export function ChanceMap({ run, grid, level, name }: { run: FullRun; grid: Grid; level: number; name: string }) {
  const t = useAT();
  const [spot, setSpot] = useState<LonLat | null>(null);
  const values = useMemo(() => grid.chance[level] ?? [], [grid, level]);
  const bands = useMemo(
    () => CHANCES.map((from) => areaFrom(values, grid.side, from).map((ring) => ring.map(([c, r]) => gridPoint(run.vent, grid, c, r)))),
    [values, grid, run.vent],
  );
  const extent = useMemo(() => corners(run, grid), [run, grid]);
  const points: MapPoint[] = [
    { id: "vent", name, kind: "volcano", status: "facility", lat: run.vent.lat, lon: run.vent.lon },
    ...run.places.map((p): MapPoint => ({ id: `place:${p.id}`, name: p.name, kind: "place", status: "facility", lat: p.lat, lon: p.lon, detail: chanceText(p.chance[level] ?? 0) })),
  ];

  const underlay: MapOverlay = ({ project }) =>
    bands.map((rings, i) =>
      rings.length === 0 ? null : (
        <path
          key={CHANCES[i]}
          data-band={CHANCES[i]}
          fill={CHANCE_FILL[i]}
          d={rings.map((ring) => `M${ring.map((p) => { const at = project(p); return `${at.x.toFixed(1)},${at.y.toFixed(1)}`; }).join("L")}Z`).join("")}
        >
          <title>{chanceClassText(i)}</title>
        </path>
      ),
    );
  const overlay: MapOverlay = ({ project, unit }) => {
    if (!spot) return null;
    const at = project(spot);
    return <path aria-hidden d="M-8,0H8M0,-8V8" transform={`translate(${at.x} ${at.y}) scale(${unit})`} stroke="var(--c-fg)" strokeWidth={2} />;
  };

  const chances = spot ? grid.chance.map((c) => valueAt(c, run.vent, grid, spot)) : [];
  const away = spot ? fromSummit(run.vent, spot) : null;
  return (
    <div className="flex flex-col gap-2">
      <GeoMap label={t("mapAria", { volcano: name, level: levelText(t, run.levels[level] ?? 0) })} points={points} links={[]} hiddenCount={0} extent={extent} underlay={underlay} overlay={overlay} onPick={setSpot} />
      <ChanceKey label={t("chance")} />
      {reachesEdge(values, grid.side, CHANCES[0]) && <p className="text-sm text-fg">{t("beyondArea", { km: grid.half_km })}</p>}
      <p aria-live="polite" className="text-xs text-fg-muted">
        {!spot || !away
          ? t("pickHint")
          : chances.some((c) => c === null)
            ? t("pickOutside")
            : `${awayText(t, away.km, away.deg)}: ${run.levels.map((l, i) => `${chanceText(chances[i]!)} ${levelText(t, l)}`).join(" · ")}`}
      </p>
    </div>
  );
}
