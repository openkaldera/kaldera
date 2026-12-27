import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { formatDateTime, formatNumber } from "@openkaldera/app-sdk";
import { gridOf, heightRange, rgbOf, useTerrain, type Uncertain, type Vec3 } from "@openkaldera/scene3d";
import { themeColor, useStage } from "@openkaldera/scene3d/react";
import type { StageMark, StageModel } from "@openkaldera/scene3d/stage";
import { Button, IconButton } from "@openkaldera/ui";
import type { Scene, SceneHypocentre } from "./api";
import { ageOf, arrowScale, depthColor, depthRange, sampleGround, sourceRadius, type Ground } from "./geometry";
import type { Layers } from "./layers";
import { useTT } from "../shared/condition";

/** The crater area, schematic: a strip this far from the summit, in metres. */
const CRATER = [225, 285] as const;
const NO_UNCERTAINTY = new Map<string, Uncertain>();
const km = (e: number, n: number, z: number): Vec3 => [e / 1000, n / 1000, z / 1000];
const markRadius = (h: SceneHypocentre) => (h.magnitude !== null ? 2.5 + Math.max(0, h.magnitude) * 2 : 3);

export type Scene3DProps = {
  scene: Scene;
  ground: Ground;
  layers: Layers;
  exaggeration: number;
  /** Shown in its place when the browser cannot draw it. */
  fallback: ReactNode;
};

/**
 * The volcano in space: the ground see-through over the hypocentres and the source model at depth, with the stations
 * on it and their velocities as arrows (observed solid, modelled dashed). Loaded on demand, since it brings three.js.
 */
export default function Scene3D({ scene, ground, layers, exaggeration, fallback }: Scene3DProps) {
  const t = useTT();
  const [tip, setTip] = useState<{ key: string; x: number; y: number } | null>(null);
  const { canvas, frame, stage, broken, attempt, retry, onKeyDown, themeTick } = useStage(
    { north: t("vNorth"), summitLevel: t("vSummitLevel"), km: t("vKm", { km: "" }).trim() },
    { hover: (key, x, y) => setTip(key ? { key, x, y } : null), select: () => {}, lost: () => setTip(null) },
    { heights: true, wheelNeedsKey: true, stationColor: "--c-teal" },
  );

  const half = ground.radius / 1000;
  const dem = ground.source === "dem";
  const terrain = useTerrain(scene.volcano.id, half, dem).data?.terrain;
  const grid = useMemo(() => (terrain && gridOf(terrain)) || sampleGround(ground), [terrain, ground]);
  const highest = useMemo(() => heightRange(grid)?.[1] ?? 0, [grid]);
  const { top, bottom } = depthRange(scene);
  const roof = Math.max(top / 1000, highest);

  useLayoutEffect(() => stage?.setExaggeration(exaggeration), [stage, exaggeration]);
  useLayoutEffect(() => stage?.setBox({ half, top: roof, bottom: bottom / 1000 }), [stage, half, roof, bottom]);
  // Not when only the depth changes, so the view holds still while time plays.
  useLayoutEffect(() => stage?.view("perspective"), [stage, half]);
  useEffect(() => stage?.setGround(grid, top / 1000), [stage, grid, top]);
  useEffect(() => stage?.setLook({ opacity: 0.55, relief: dem, contours: true }), [stage, dem]);
  useEffect(() => stage?.setStations(scene.stations.map((s) => ({ code: s.code, x: s.e_m / 1000, y: s.n_m / 1000, up: s.elevation_m / 1000 }))), [stage, scene.stations]);

  const hypos = useMemo(() => (layers.hypocentres ? scene.hypocentres.rows : []), [layers.hypocentres, scene.hypocentres.rows]);
  useEffect(() => {
    if (!stage) return;
    const days = Math.max(1, Math.round((Date.parse(scene.hypocentre_window.to) - Date.parse(scene.hypocentre_window.from)) / 86_400_000));
    const marks = hypos.map((h): StageMark => {
      const [x, y, up] = km(h.e_m, h.n_m, h.elevation_m);
      return { key: h.id, id: h.id, x, y, up, at: 1 - ageOf(h.time, scene.at, days), color: rgbOf(depthColor(h.elevation_m, top, bottom)), radius: markRadius(h), ring: false };
    });
    stage.setMarks(marks, [], NO_UNCERTAINTY);
    stage.setFilter([0, 1], null, true);
  }, [stage, hypos, scene.at, scene.hypocentre_window.from, scene.hypocentre_window.to, top, bottom]);

  const model = useMemo<StageModel>(() => {
    const k = arrowScale(scene.stations.flatMap((s) => [s.observed, s.modelled].filter((v) => v !== null)), ground.radius * 0.28);
    const src = layers.source ? scene.source : null;
    const inks = { observed: themeColor("--c-fg", "#16191f"), modelled: themeColor("--c-accent", "#0b5cad") };
    const ring = (r: number) =>
      Array.from({ length: 48 }, (_, i) => {
        const a = (i / 48) * 2 * Math.PI;
        const [e, n] = [r * Math.cos(a), r * Math.sin(a)];
        return km(e, n, ground.height(e, n) + 15);
      });
    return {
      arrows: scene.stations.flatMap((s) =>
        (["modelled", "observed"] as const).flatMap((kind) => {
          const v = layers[kind] ? s[kind] : null;
          return v ? [{ code: s.code, from: km(s.e_m, s.n_m, s.elevation_m), by: km(v.ve * k, v.vn * k, v.vu * k), color: inks[kind], dashed: kind === "modelled" }] : [];
        }),
      ),
      spheres: src
        ? [{
            at: km(src.e_m, src.n_m, src.elevation_m),
            radius: sourceRadius(src.dv_m3_per_yr) / 1000,
            ground: ground.height(src.e_m, src.n_m) / 1000,
            color: src.dv_m3_per_yr >= 0 ? themeColor("--c-bad", "#b3261e") : themeColor("--c-info", "#2f4bc4"),
            label: t("vSourceLabel"),
          }]
        : [],
      bands: [{ inner: ring(CRATER[0]), outer: ring(CRATER[1]), color: themeColor("--c-warn", "#8a5300") }],
      titles: [{ text: scene.volcano.display_name, at: km(0, 0, ground.height(0, 0)) }],
    };
    // `t` is new at every render, and a new theme changes the colours read here.
  }, [scene, ground, layers, themeTick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stage?.setModel(model), [stage, model]);

  if (broken) {
    return (
      <div className="flex flex-col gap-3">
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 p-3 text-sm text-fg">
          <p className="min-w-0 flex-1 basis-64">{t(broken === "none" ? "vNoWebgl" : "vLostWebgl")}</p>
          <Button size="sm" onClick={retry}>{t("vTryAgain3d")}</Button>
        </div>
        {fallback}
      </div>
    );
  }

  const hovered = tip && hypos.find((h) => h.id === tip.key);
  return (
    <div
      ref={frame}
      role="group"
      tabIndex={0}
      aria-label={t("vGroup3d")}
      onKeyDown={(e) => onKeyDown(e)}
      className="relative h-[26rem] min-w-0 overflow-hidden rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:h-[34rem]"
    >
      <canvas key={attempt} ref={canvas} role="img" aria-label={t("vScene3dLabel", { stations: scene.stations.length, hypocentres: hypos.length })} className="block size-full touch-none" />
      <div data-figure-skip className="absolute end-2 top-2 flex flex-col rounded-md border border-line bg-surface/90 shadow-float">
        <IconButton size="xs" icon={ZoomIn} label={t("vZoomIn")} shortcut="+" onClick={() => stage?.zoom(0.8)} />
        <IconButton size="xs" icon={ZoomOut} label={t("vZoomOut")} shortcut="−" onClick={() => stage?.zoom(1.25)} />
        <IconButton size="xs" icon={RotateCcw} label={t("vResetView")} shortcut="0" onClick={() => stage?.view("perspective")} />
      </div>
      {hovered && tip && (
        <div className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-xs text-fg shadow-float" style={{ left: tip.x, top: tip.y, transform: `translate(${tip.x > (frame.current?.clientWidth ?? 0) / 2 ? "calc(-100% - 12px)" : "12px"}, 12px)` }}>
          <span className="tabular-nums">{formatDateTime(hovered.time, { dateStyle: "medium", timeStyle: "short" })}</span>
          {hovered.magnitude !== null && ` · M ${formatNumber(hovered.magnitude, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`}
          <br />
          {t("vHypoTitle", { depth: formatNumber(hovered.depth_km, { maximumFractionDigits: 1 }), type: hovered.type })}
        </div>
      )}
    </div>
  );
}
