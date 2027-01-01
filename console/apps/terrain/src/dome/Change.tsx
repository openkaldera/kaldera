import { useCallback, useMemo, useState } from "react";
import { useDisplayZone } from "@openkaldera/app-sdk";
import { ErrorState, GeoMap, Loading, SegmentedControl, type MapOverlay } from "@openkaldera/ui";
import { useProfile, useSurveyMap, type Comparison, type Profile, type Survey, type Volcano } from "../api";
import { useTT } from "../messages";
import { across, changeLimit, cornersOf, heights, type Ring } from "../model";
import { Picture, useChangeColour, useRaster } from "../raster";
import { day, one, volumeText } from "../texts";

export const ringPath = (ring: Ring, project: Parameters<MapOverlay>[0]["project"]) => `M${ring.map(([lon, lat]) => { const p = project({ lon, lat }); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join("L")}Z`;

/** Where the ground rose and fell between two surveys, as a map and along a line. */
export function Change({ v, survey, other, change }: { v: Volcano; survey: Survey; other: Survey | undefined; change: Comparison | null }) {
  const t = useTT();
  const zone = useDisplayZone();
  const ring = v.settings.dome.outline;
  const [way, setWay] = useState<"we" | "ns">("we");
  const q = useSurveyMap(survey.id, other?.id ?? null, v.settings_version);
  const values = useMemo(() => (q.data ? heights(q.data) : new Float32Array()), [q.data]);
  const limit = useMemo(() => changeLimit(values), [values]);
  const changeColour = useChangeColour();
  const pixel = useCallback((i: number): [number, number, number, number] | null => (Number.isNaN(values[i]!) ? null : [...changeColour(values[i]!, limit), 255]), [values, limit, changeColour]);
  const url = useRaster(q.data?.cols ?? 0, q.data?.rows ?? 0, pixel);
  const extent = useMemo(() => (q.data ? cornersOf(q.data.area) : []), [q.data]);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const [a, b] = across(ring, way);
  const underlay: MapOverlay = ({ project, unit }) => (
    <>
      <Picture url={url} area={q.data.area} project={project} />
      <path aria-hidden d={ringPath(ring, project)} fill="none" stroke="var(--c-fg)" strokeWidth={1.5 * unit} />
    </>
  );
  const overlay: MapOverlay = ({ project, unit }) => {
    const [p, r] = [project({ lon: a[0], lat: a[1] }), project({ lon: b[0], lat: b[1] })];
    return (
      <g aria-hidden>
        <line x1={p.x} y1={p.y} x2={r.x} y2={r.y} stroke="var(--c-fg)" strokeWidth={2 * unit} strokeDasharray={`${8 * unit} ${4 * unit}`} />
        {([[p, "A"], [r, "B"]] as const).map(([at, letter]) => <text key={letter} x={at.x} y={at.y - 6 * unit} textAnchor="middle" fontSize={14 * unit} fontWeight={700} fill="var(--c-fg)" stroke="var(--c-surface)" strokeWidth={3 * unit} paintOrder="stroke">{letter}</text>)}
      </g>
    );
  };
  const dates = { from: other ? day(other.surveyed_at, zone) : "—", to: day(survey.surveyed_at, zone) };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-fg">
        {t("changeBetween", dates)}
        {change && change.added_m3 !== null && change.removed_m3 !== null && ` ${t("addedRemoved", { added: volumeText(t, change.added_m3), removed: volumeText(t, change.removed_m3) })}`}
      </p>
      <GeoMap label={t("changeAria", dates)} points={[]} links={[]} hiddenCount={0} extent={extent} underlay={underlay} overlay={overlay} />
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-fg-muted">
        <span>{t("fell")}</span>
        <span className="tabular-nums text-fg">{`−${one(limit)} m`}</span>
        <span aria-hidden className="h-2.5 w-40 rounded-full" style={{ background: `linear-gradient(90deg, ${[-1, -0.5, 0, 0.5, 1].map((f) => `rgb(${changeColour(f, 1).join(" ")})`).join(", ")})` }} />
        <span className="tabular-nums text-fg">{`+${one(limit)} m`}</span>
        <span>{t("rose")}</span>
      </div>
      {q.data.shift ? <p className="text-xs text-fg-muted">{t("moved", { east: one(q.data.shift.east_m), north: one(q.data.shift.north_m), up: one(q.data.shift.up_m) })}</p> : <p className="text-sm text-warn">{t("notAligned")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-fg">{t("profileTitle")}</h3>
        <SegmentedControl size="xs" label={t("profileTitle")} value={way} onChange={setWay} options={[{ value: "we", label: t("westEast") }, { value: "ns", label: t("southNorth") }]} />
      </div>
      <Section id={survey.id} other={other?.id ?? null} from={a.join(",")} to={b.join(",")} dates={dates} />
    </div>
  );
}

function Section({ id, other, from, to, dates }: { id: string; other: string | null; from: string; to: string; dates: { from: string; to: string } }) {
  const t = useTT();
  const q = useProfile(id, other, from, to);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  return <ProfileChart p={q.data} dates={dates} />;
}

const W = 640, H = 200, L = 56, R = 12, T = 18, B = 24;

function ProfileChart({ p, dates }: { p: Profile; dates: { from: string; to: string } }) {
  const t = useTT();
  const before = p.against_m ?? [];
  const all = [...p.elevation_m, ...before].filter((v): v is number => v !== null);
  if (all.length === 0) return <p className="text-sm text-fg-muted">{t("noHeights")}</p>;
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const pad = Math.max(1, (hi - lo) * 0.08);
  const length = p.distance_m.at(-1) ?? 1;
  const x = (d: number) => L + (d / length) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (H - T - B);
  const line = (vs: (number | null)[]) => {
    let pen = false;
    return vs.map((v, i) => { if (v === null) { pen = false; return ""; } const at = `${pen ? "L" : "M"}${x(p.distance_m[i]!).toFixed(1)},${y(v).toFixed(1)}`; pen = true; return at; }).join("");
  };
  return (
    <div>
      <svg role="img" aria-label={t("profileAria", { m: one(length), low: one(lo), high: one(hi) })} viewBox={`0 0 ${W} ${H}`} width="100%">
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{Math.round(v)}</text>
          </g>
        ))}
        {[0, 0.5, 1].map((f) => <text key={f} x={x(length * f)} y={H - 6} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"} fontSize={12} fill="var(--c-fg-muted)">{`${Math.round(length * f)} m`}</text>)}
        <text x={L + 2} y={12} fontSize={13} fontWeight={700} fill="var(--c-fg)">A</text>
        <text x={W - R - 2} y={12} textAnchor="end" fontSize={13} fontWeight={700} fill="var(--c-fg)">B</text>
        {before.length > 0 && <path d={line(before)} fill="none" stroke="var(--c-fg-muted)" strokeWidth={1.5} strokeDasharray="6 4" />}
        <path d={line(p.elevation_m)} fill="none" stroke="var(--c-accent)" strokeWidth={2.5} />
      </svg>
      <p className="flex flex-wrap gap-x-4 text-xs text-fg-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4 bg-accent" />{dates.to}</span>
        {before.length > 0 && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="w-4 border-t-2 border-dashed border-fg-muted" />{dates.from}</span>}
        <span>{t("heightAxis")}</span>
      </p>
    </div>
  );
}
