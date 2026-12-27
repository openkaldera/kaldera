import { lazy, Suspense, useMemo, useState } from "react";
import { formatDateTime, formatNumber } from "@openkaldera/app-sdk";
import { Card, CardHeader, Loading, type MenuItem, SegmentedControl, Select } from "@openkaldera/ui";
import type { Scene } from "./api";
import { DEPTH_RAMP, depthRange, groundOf } from "./geometry";
import { ALL_LAYERS, SECTIONS, VERTICAL, type Layers, type SceneView as ViewKind } from "./layers";
import { PlanView } from "./PlanView";
import type { Scene3DProps } from "./Scene3D";
import { SectionView } from "./SectionView";
import { partText } from "./words";
import { useTT } from "../shared/condition";
import { DisplayMenu } from "../shared/DisplayMenu";

/** Brings three.js, so it loads only when it is opened. */
const Scene3D = lazy(() => import("./Scene3D").catch(() => ({ default: NotLoaded })));

/** In place of the 3D view when its code cannot be fetched. */
function NotLoaded({ fallback }: Scene3DProps) {
  const t = useTT();
  return (
    <div className="flex flex-col gap-2">
      <p role="alert" className="px-1 text-sm text-fg-muted">{t("vFailed3d")}</p>
      {fallback}
    </div>
  );
}

/** The scene in one of three drawings, with the layers to show and a legend that says what each mark is. */
export function SceneView({ scene, view, onView }: { scene: Scene; view: ViewKind; onView: (v: ViewKind) => void }) {
  const t = useTT();
  const [layers, setLayers] = useState<Layers>(ALL_LAYERS);
  const [vertical, setVertical] = useState<number>(1.5);
  const [section, setSection] = useState(0);
  const ground = useMemo(() => groundOf(scene), [scene]);
  const depth = depthRange(scene);
  const sec = SECTIONS[section]!;
  const toggle = (k: keyof Layers) => setLayers((l) => ({ ...l, [k]: !l[k] }));
  const hiddenHypos = scene.hypocentres.total - scene.hypocentres.rows.length;
  const days = Math.max(1, Math.round((Date.parse(scene.hypocentre_window.to) - Date.parse(scene.hypocentre_window.from)) / 86_400_000));

  const items: MenuItem[] = [
    { key: "hypocentres", label: t("vLayerHypocentres"), checked: layers.hypocentres, toggle: true, disabled: scene.hypocentres.status !== "ok", onSelect: () => toggle("hypocentres") },
    { key: "observed", label: t("vLayerObserved"), checked: layers.observed, toggle: true, disabled: scene.deformation.status !== "ok", onSelect: () => toggle("observed") },
    { key: "modelled", label: t("vLayerModelled"), checked: layers.modelled, toggle: true, disabled: !scene.source, onSelect: () => toggle("modelled") },
    { key: "source", label: t("vLayerSource"), checked: layers.source, toggle: true, disabled: !scene.source, onSelect: () => toggle("source") },
    ...(view === "3d" ? VERTICAL.map((v, i) => ({ key: `vertical-${v}`, label: t("vVertical", { n: formatNumber(v) }), checked: vertical === v, rule: i === 0, onSelect: () => setVertical(v) })) : []),
  ];

  const plan = (
    <div className="mx-auto max-w-[44rem]">
      <PlanView
        ground={ground}
        radius={ground.radius}
        stations={scene.stations.map((s) => ({ code: s.code, e: s.e_m, n: s.n_m, observed: s.observed, modelled: s.modelled }))}
        hypocentres={layers.hypocentres ? scene.hypocentres.rows.map((h) => ({ id: h.id, e: h.e_m, n: h.n_m, elevation: h.elevation_m })) : []}
        depth={depth}
        source={scene.source ? { e: scene.source.e_m, n: scene.source.n_m, dv: scene.source.dv_m3_per_yr } : null}
        show={layers}
        label={t("vPlanLabel", { stations: scene.stations.length })}
        summitName={scene.volcano.display_name}
      />
    </div>
  );

  return (
    <Card>
      <CardHeader
        title={t("vSceneTitle")}
        description={scene.live ? t("vSceneLive", { days }) : t("vSceneAt", { at: formatDateTime(scene.at, { dateStyle: "medium", timeStyle: "short" }), days })}
        actions={
          <>
            {view === "section" && (
              <span className="w-32">
                <Select aria-label={t("vSectionLine")} value={String(section)} onChange={(e) => setSection(Number(e.target.value))} options={SECTIONS.map((s, i) => ({ value: String(i), label: t("vSectionFromTo", { from: s.from, to: s.to }) }))} />
              </span>
            )}
            <DisplayMenu items={items} />
            <SegmentedControl label={t("vViewLabel")} value={view} onChange={onView} options={[{ value: "3d", label: t("vView3d") }, { value: "section", label: t("vViewSection") }, { value: "plan", label: t("vViewPlan") }]} />
          </>
        }
      />
      <div className="px-2 pb-2 sm:px-3">
        {view === "3d" && (
          <Suspense fallback={<Loading label={t("vLoading3d")} />}>
            <Scene3D scene={scene} ground={ground} layers={layers} exaggeration={vertical} fallback={plan} />
          </Suspense>
        )}
        {view === "section" && <SectionView scene={scene} layers={layers} azimuth={sec.azimuth} swathKm={3} ends={sec} />}
        {view === "plan" && plan}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-4 pb-2 text-xs text-fg-muted">
        {layers.observed && scene.deformation.status === "ok" && <Swatch kind="observed" label={t("vLegendObserved")} />}
        {layers.modelled && scene.source && <Swatch kind="modelled" label={t("vLegendModelled", { title: scene.source.title })} />}
        {layers.hypocentres && scene.hypocentres.rows.length > 0 && <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-flex overflow-hidden rounded-sm">
            {DEPTH_RAMP.map((c) => <span key={c} className="inline-block h-2.5 w-2.5" style={{ background: c }} />)}
          </span>
          {t("vLegendDepth", { top: formatNumber(depth.top / 1000, { maximumFractionDigits: 1 }), bottom: formatNumber(depth.bottom / 1000) })}
        </span>}
        {layers.source && scene.source && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-full border border-bad bg-bad/30" />{t("vLegendSource")}</span>}
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-full border border-warn bg-warn/20" />{t("vLegendCrater")}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-2.5 bg-teal [clip-path:polygon(50%_0,100%_100%,0_100%)]" />{t("vLegendStation")}</span>
      </div>
      <div className="flex flex-col gap-0.5 px-4 pb-3 text-xs text-fg-muted">
        {view === "3d" && <span>{t("vScene3dHelp")}</span>}
        <span>{ground.source === "dem" ? t("vGroundDem") : t("vGroundStations")}</span>
        {scene.hypocentres.status !== "ok" && <span>{t("vHypoPart", { status: partText(t, scene.hypocentres.status) })}</span>}
        {scene.deformation.status !== "ok" && <span>{t("vDeformationPart", { status: partText(t, scene.deformation.status) })}</span>}
        {hiddenHypos > 0 && <span>{t("vHypoCapped", { shown: scene.hypocentres.rows.length, total: scene.hypocentres.total })}</span>}
        {scene.hidden_stations > 0 && <span>{t("vStationsHidden", { count: scene.hidden_stations })}</span>}
      </div>
    </Card>
  );
}

export function Swatch({ kind, label }: { kind: "observed" | "modelled"; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg aria-hidden width={26} height={10} viewBox="0 0 26 10">
        <line x1={1} y1={5} x2={19} y2={5} stroke={kind === "observed" ? "var(--c-fg)" : "var(--c-accent)"} strokeWidth={2.2} strokeDasharray={kind === "modelled" ? "4 2" : undefined} />
        <path d="M18 1L25 5L18 9z" fill={kind === "observed" ? "var(--c-fg)" : "var(--c-accent)"} />
      </svg>
      {label}
    </span>
  );
}
