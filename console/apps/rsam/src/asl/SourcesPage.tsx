import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { displayZone, zoneLabel } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Checkbox, ErrorState, Flashbar, Loading, MultiSelect, SegmentedControl } from "@openkaldera/ui";
import { useDr, useGrid, useLocations, usePosts, useRivers, useSummary, useSurface, type Dr, type Grid, type Location, type Post, type River, type Summary, type Volcano } from "./api";
import { Legend, lineSwatch, SurfaceMap, TimeLines, type Line } from "./charts";
import { AslPage, clock, num, Panel } from "./frame";
import { useAT } from "./messages";
import { extent, fromSummit, local, nearestIndex, nearestRiver, radialExtent } from "./model";
import { SourceMap } from "./SourceMap";

const RANGES = [
  { id: "1h", seconds: 3600 },
  { id: "6h", seconds: 6 * 3600 },
  { id: "24h", seconds: 86400 },
  { id: "7d", seconds: 7 * 86400 },
] as const;

const seconds = (iso: string) => Date.parse(iso) / 1000;

export function SourcesPage() {
  const t = useAT();
  const [params, setParams] = useSearchParams();
  const range = RANGES.find((r) => r.id === params.get("range")) ?? RANGES[1];
  const edge = params.get("edge") === "1";
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v === null) p.delete(k);
    else p.set(k, v);
    setParams(p, { replace: true });
  };
  return (
    <AslPage
      title={t("sourcesTitle")}
      description={t("sourcesDescription")}
      actions={<SegmentedControl<(typeof RANGES)[number]["id"]> label={t("range")} value={range.id} onChange={(id) => set("range", id)} options={RANGES.map((r) => ({ value: r.id, label: t(`range_${r.id}`) }))} />}
    >
      {(v) => <Sources key={v.id} volcano={v} span={range.seconds} edge={edge} onEdge={(on) => set("edge", on ? "1" : null)} />}
    </AslPage>
  );
}

function Sources({ volcano, span, edge, onEdge }: { volcano: Volcano; span: number; edge: boolean; onEdge: (on: boolean) => void }) {
  const t = useAT();
  const [now] = useState(() => Math.floor(Date.now() / 60_000) * 60);
  const start = now - span;
  const iso = (s: number) => new Date(s * 1000).toISOString().replace(".000Z", "Z");
  const perms = usePlatformPermissions(["lahar.status.read", "obslog.log.read"]);
  const grid = useGrid(volcano.id);
  const summary = useSummary(volcano.id);
  const locs = useLocations(volcano.id, iso(start), iso(now), edge);
  const dr = useDr(volcano.id, iso(start), iso(now));
  const rivers = useRivers(volcano.id, perms.can("lahar.status.read"));
  const posts = usePosts(volcano.id, perms.can("obslog.log.read"));
  const locations = useMemo(() => locs.data?.locations ?? [], [locs.data]);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = picked !== null && picked < locations.length ? picked : locations.length - 1;
  const sel = locations[selected] ?? null;
  const a0 = useMemo(() => extent(locations.map((l) => l.a0)), [locations]);
  const hour = summary.data?.hour;
  const latest = summary.data?.latest;
  const mapNote = [
    hour && t("hourNote", { inside: hour.inside, windows: hour.windows, misfit: num(hour.median_misfit, 3) }),
    locs.data && locations.length < locs.data.total && t("windowsShown", { shown: locations.length, total: locs.data.total }),
  ].filter(Boolean);

  return (
    <div className="grid gap-[var(--d-gap)]">
      {summary.error && <ErrorState error={summary.error} onRetry={() => summary.refetch()} />}
      {summary.data?.alarms.map((a) => (
        <Flashbar key={a.id} tone="warn" title={t("alarmLine", { value: num(a.value, 2), threshold: num(a.threshold, 2), minutes: a.minutes })} />
      ))}
      <div className={sel ? "grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "grid"}>
        <Panel
          id="asl-map"
          title={t("mapTitle")}
          note={mapNote.join(" · ")}
          actions={
            <Checkbox size="xs" checked={edge} onChange={onEdge}>
              {t("showEdge")}
            </Checkbox>
          }
        >
          {grid.error ? (
            <ErrorState error={grid.error} onRetry={() => grid.refetch()} />
          ) : !grid.data || locs.isPending ? (
            <Loading label={t("loading")} />
          ) : locs.error ? (
            <ErrorState error={locs.error} onRetry={() => locs.refetch()} />
          ) : (
            <>
              <SourceMap grid={grid.data} locations={locations} selected={selected} rivers={rivers.data ?? []} posts={posts.data ?? []} start={start} end={now} a0={a0} fmtTime={clock} />
              {locations.length === 0 ? (
                <p className="mt-[var(--d-gap-s)] text-sm text-fg-muted">
                  {t("noLocations")} {latest && t("latestAt", { time: clock(seconds(latest.time)) })}
                </p>
              ) : (
                <WindowSlider locations={locations} selected={selected} onChange={setPicked} />
              )}
            </>
          )}
        </Panel>
        {sel && <Window grid={grid.data} volcano={volcano.id} sel={sel} last={selected === locations.length - 1} rivers={rivers.data ?? []} posts={posts.data ?? []} />}
      </div>
      <Panel id="asl-time" title={t("timeTitle")}>
        <div className="grid gap-[var(--d-gap-l)]">
          {(volcano.settings.dr.enabled || !!dr.data?.stations.length) &&
            (dr.error ? (
              <ErrorState error={dr.error} onRetry={() => dr.refetch()} />
            ) : !dr.data ? (
              <Loading label={t("loading")} />
            ) : (
              <DrChart
                dr={dr.data}
                latest={summary.data?.dr ?? []}
                start={start}
                end={now}
                alarm={volcano.settings.dr.alarm_cm2}
                marker={sel && seconds(sel.time)}
                onPick={(s) => locations.length > 0 && setPicked(nearestIndex(locations, s * 1000))}
                axis={locations.length === 0}
              />
            ))}
          {locations.length > 0 && <TrackCharts locations={locations} start={start} end={now} marker={sel && seconds(sel.time)} onPick={(s) => setPicked(nearestIndex(locations, s * 1000))} />}
        </div>
      </Panel>
    </div>
  );
}

function WindowSlider({ locations, selected, onChange }: { locations: Location[]; selected: number; onChange: (i: number) => void }) {
  const t = useAT();
  const text = clock(seconds(locations[selected]!.time));
  return (
    <label className="mt-[var(--d-gap-s)] flex items-center gap-[var(--d-gap)] text-sm text-fg">
      <span className="shrink-0 text-fg-muted">{t("window")}</span>
      <input type="range" min={0} max={locations.length - 1} value={selected} onChange={(e) => onChange(Number(e.target.value))} aria-valuetext={text} className="min-w-0 flex-1 accent-[var(--c-accent)]" />
      <span className="shrink-0 tabular-nums">{text}</span>
    </label>
  );
}

function Rows({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-y-1.5 text-sm">
      {items.map((i) => (
        <div key={i.label} className="flex justify-between gap-[var(--d-gap)]">
          <dt className="shrink-0 text-fg-muted">{i.label}</dt>
          <dd className="min-w-0 text-end tabular-nums text-fg">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The rivers and posts nearest the chosen window's source, linked to their applications. */
function Nearby({ volcano, sel, rivers, posts }: { volcano: string; sel: Location; rivers: River[]; posts: Post[] }) {
  const t = useAT();
  const river = nearestRiver(rivers, sel);
  const near = posts
    .filter((p) => p.active)
    .map((p) => {
      const d = local(sel, p);
      return { p, metres: Math.hypot(d.e, d.n) };
    })
    .sort((a, b) => a.metres - b.metres)
    .slice(0, 2);
  if (!river && !near.length) return null;
  const v = encodeURIComponent(volcano);
  const links = [
    ...(river ? [{ key: "river", to: `/lahar/flow?volcano=${v}&river=${encodeURIComponent(river.river.id)}`, text: t("nearRiver", { river: river.river.display_name }), metres: river.metres }] : []),
    ...near.map(({ p, metres }) => ({ key: p.id, to: `/obslog/log/new?volcano=${v}&post=${encodeURIComponent(p.id)}`, text: t("nearPost", { post: p.display_name }), metres })),
  ];
  return (
    <ul aria-label={t("nearby")} className="grid gap-y-1.5 text-sm">
      {links.map((l) => (
        <li key={l.key} className="flex justify-between gap-[var(--d-gap)]">
          <Link to={l.to} className="min-w-0 text-link hover:underline">
            {l.text}
          </Link>
          <span className="shrink-0 tabular-nums text-fg-muted">{t("km", { value: num(l.metres / 1000, 1) })}</span>
        </li>
      ))}
    </ul>
  );
}

function Window({ grid, volcano, sel, last, rivers, posts }: { grid: Grid | undefined; volcano: string; sel: Location; last: boolean; rivers: River[]; posts: Post[] }) {
  const t = useAT();
  const surface = useSurface(volcano, sel.time);
  const where = fromSummit(sel);
  const at = { time: clock(seconds(sel.time)), zone: zoneLabel(displayZone(), Date.parse(sel.time)) };
  return (
    <Panel id="asl-window" title={last ? t("windowLatest", at) : t("windowTitle", at)}>
      <div className="grid gap-[var(--d-gap-l)] sm:max-xl:grid-cols-[minmax(0,1fr)_auto]">
        <div className="grid min-w-0 content-start gap-[var(--d-gap)]">
          <p className="text-lg font-semibold leading-6 tabular-nums text-fg">{t("fromSummit", { km: num(where.metres / 1000, 2), dir: t(`dir_${where.dir}`) })}</p>
          {sel.at_edge && <p className="text-sm text-warn">{t("atEdge")}</p>}
          <Rows
            items={[
              { label: t("ellipse"), value: t("ellipseValue", { major: num(sel.semi_major_m), minor: num(sel.semi_minor_m), az: num(sel.azimuth_deg) }) },
              { label: t("elevation"), value: t("metres", { value: num(sel.elevation_m) }) },
              { label: t("a0"), value: t("a0Value", { value: num(sel.a0, 1) }) },
              { label: t("misfit"), value: num(sel.misfit, 3) },
            ]}
          />
          <Nearby volcano={volcano} sel={sel} rivers={rivers} posts={posts} />
          {grid && (
            <details className="text-sm">
              <summary className="cursor-pointer text-fg-muted">{t("fitDetails")}</summary>
              <div className="mt-1.5">
                <Rows
                  items={[
                    { label: t("stationsUsed"), value: sel.stations },
                    { label: t("model"), value: t("modelValue", { wave: t(`wave_${grid.model.wave === "body" ? "body" : "surface"}`), q: num(grid.model.q), f: num(grid.model.frequency_hz, 1), speed: num(grid.model.speed_km_s, 1) }) },
                    { label: t("terrain"), value: t(grid.terrain === "dem" ? "terrainDem" : "terrainCone") },
                  ]}
                />
              </div>
            </details>
          )}
        </div>
        {surface.error ? (
          <ErrorState error={surface.error} onRetry={() => surface.refetch()} />
        ) : !surface.data || !grid ? (
          <Loading label={t("loading")} />
        ) : (
          <div>
            <SurfaceMap
              label={t("surfaceLabel")}
              summary={t("surfaceSummary", { side: surface.data.side, spacing: num(surface.data.spacing_m) })}
              side={surface.data.side}
              misfit={surface.data.misfit}
              best={surface.data.best}
              stations={grid.stations}
              halfWidth={grid.half_width_m}
              size={320}
            />
            <p className="mt-1 text-xs text-fg-muted">{t("surfaceLegend")}</p>
          </div>
        )}
      </div>
    </Panel>
  );
}

function ChartHead({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <div className="mb-1 flex flex-wrap items-center justify-between gap-x-[var(--d-gap-l)] gap-y-1">
      <div className="flex flex-wrap items-baseline gap-x-[var(--d-gap)]">
        <h3 className="text-sm font-medium text-fg">{title}</h3>
        {note && <span className="text-xs text-fg-muted">{note}</span>}
      </div>
      {children && (
        <div data-figure-actions className="flex flex-wrap items-center gap-[var(--d-gap-s)]">
          {children}
        </div>
      )}
    </div>
  );
}

function TrackCharts({ locations, start, end, marker, onPick }: { locations: Location[]; start: number; end: number; marker: number | null; onPick: (sec: number) => void }) {
  const t = useAT();
  const ts = locations.map((l) => seconds(l.time));
  const dist = locations.map((l) => fromSummit(l).metres / 1000);
  const err = locations.map((l) => radialExtent(l) / 1000);
  const line = (id: string, v: (number | null)[]): Line => ({ id, label: id, color: "var(--c-fg-muted)", t: ts, v, width: 1, dots: true });
  const summary = (v: (number | null)[], d: number) => {
    const e = extent(v);
    return e ? t("rangeSummary", { lo: num(e.lo, d), hi: num(e.hi, d) }) : t("noLocations");
  };
  const a0 = locations.map((l) => l.a0);
  const misfit = locations.map((l) => l.misfit);
  const shared = { start, end, marker, onPick };
  return (
    <>
      <div>
        <ChartHead title={t("chartA0")} />
        <TimeLines label={t("chartA0")} summary={summary(a0, 1)} lines={[line("a0", a0)]} log axis={false} {...shared} />
      </div>
      <div>
        <ChartHead title={t("chartDistance")} note={t("distanceBars")} />
        <TimeLines label={t("chartDistance")} summary={summary(dist, 2)} lines={[{ ...line("distance", dist), lo: dist.map((d, i) => Math.max(0, d - err[i]!)), hi: dist.map((d, i) => d + err[i]!) }]} axis={false} {...shared} />
      </div>
      <div>
        <ChartHead title={t("chartMisfit")} />
        <TimeLines label={t("chartMisfit")} summary={summary(misfit, 3)} lines={[line("misfit", misfit)]} height={136} {...shared} />
      </div>
    </>
  );
}

const STATION_COLOURS = ["var(--c-accent)", "var(--c-teal)", "var(--c-warn)", "var(--c-info)", "var(--c-ok)", "var(--c-bad)", "var(--c-fg-subtle)"];

function DrChart({ dr, latest, start, end, alarm, marker, onPick, axis }: { dr: Dr; latest: Summary["dr"]; start: number; end: number; alarm: number; marker: number | null; onPick: (sec: number) => void; axis: boolean }) {
  const t = useAT();
  const [wave, setWave] = useState<"surface" | "body">(dr.wave);
  const key = wave === "surface" ? "surface_cm2" : "body_cm2";
  const [chosen, setChosen] = useState<string[] | null>(null);
  const many = dr.stations.length > STATION_COLOURS.length;
  const peak = (s: Dr["stations"][number]) => extent(s[key])?.hi ?? 0;
  const named = !many ? dr.stations.map((s) => s.station) : (chosen ?? [...dr.stations].sort((a, b) => peak(b) - peak(a)).slice(0, 4).map((s) => s.station));
  const colourOf = (station: string) => STATION_COLOURS[named.indexOf(station)];
  const lines: Line[] = [
    ...[...dr.stations].sort((a, b) => Number(named.includes(a.station)) - Number(named.includes(b.station))).map((s): Line => ({ id: s.station, label: s.station, color: colourOf(s.station) ?? "var(--c-line)", t: s.t.map(seconds), v: s[key], width: 1 })),
    { id: "network", label: t("drNetwork"), color: "var(--c-fg)", t: dr.network.t.map(seconds), v: dr.network[key], width: 2.5 },
  ];
  const net = extent(dr.network[key]);
  const now = latest.map((d) => d[key]).filter((v): v is number => v !== null).sort((a, b) => a - b);
  return (
    <div>
      <ChartHead title={t("drTitle")} note={now.length ? t("drNow", { value: num(now[Math.floor((now.length - 1) / 2)], 2), n: now.length }) : undefined}>
        {many && <MultiSelect label={t("drStations")} fieldSize="xs" width="auto" options={dr.stations.map((s) => ({ value: s.station, label: s.station, color: colourOf(s.station) }))} value={named} onChange={setChosen} max={STATION_COLOURS.length} />}
        <SegmentedControl<"surface" | "body"> size="xs" label={t("drWave")} value={wave} onChange={setWave} options={(["surface", "body"] as const).map((w) => ({ value: w, label: t(`wave_${w}`) }))} />
      </ChartHead>
      <TimeLines
        label={t("drChart", { wave: t(`wave_${wave}`) })}
        summary={net ? t("rangeSummary", { lo: num(net.lo, 2), hi: num(net.hi, 2) }) : t("noDr")}
        lines={lines}
        start={start}
        end={end}
        log
        height={200}
        marker={marker}
        onPick={onPick}
        axis={axis}
        threshold={alarm > 0 && wave === dr.wave ? { value: alarm, label: t("drThreshold", { value: num(alarm, 2) }) } : null}
      />
      {net && (
        <div className="mt-1">
          <Legend
            items={[
              { label: t("drNetwork"), swatch: lineSwatch("var(--c-fg)", 2.5) },
              ...named.map((s) => ({ label: s, swatch: lineSwatch(colourOf(s) ?? "var(--c-line)", 1) })),
              ...(many ? [{ label: t("drOthers", { count: dr.stations.length - named.length }), swatch: lineSwatch("var(--c-line)", 1) }] : []),
            ]}
          />
        </div>
      )}
    </div>
  );
}
