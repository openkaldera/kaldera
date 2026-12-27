/** The catalogue's size statistics: the frequency–magnitude distribution with b and Mc, beside b, Mc and the release on one time axis. */
import { useMemo } from "react";
import { useSearchParams } from "react-router";
import clsx from "clsx";
import { formatNumber, useLocale, useT } from "@openkaldera/app-sdk";
import { ChartPanel, ChartStack, EmptyState, ErrorState, Loading, SegmentedControl, Select, type StackedChart } from "@openkaldera/ui";
import { typeInfo, useStatistics, type EventType, type Statistics } from "../api";
import { pickerMessages } from "../messages";
import { formatEnergy, localTime } from "../shared/util";
import { readChartThemeColors } from "../shared/theme";
import { CumulativeChart, FmdChart, ValueChart, type TimePoint } from "./statsCharts";
import { cumulativeLines, fmdData, magnitudeTypes } from "./statsData";

export const WINDOWS = [50, 100, 200] as const;

const f1 = (v: number) => formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f2 = (v: number) => formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A short line under the chart: the b-value with its uncertainty above Mc, or why there is none. */
export function bSummary(s: Pick<Statistics, "b" | "b_uncertainty" | "mc" | "n_above_mc" | "magnitude_type" | "reason">, t: (k: "fmdSummary" | "fmdNoB", v: Record<string, string | number>) => string): string {
  if (s.b == null) return t("fmdNoB", { reason: s.reason || "–" });
  return t("fmdSummary", { b: f2(s.b), u: f2(s.b_uncertainty ?? 0), mc: s.mc == null ? "–" : f1(s.mc), n: formatNumber(s.n_above_mc), type: s.magnitude_type });
}

const swatch = "inline-flex items-center gap-1.5";

export function SizeStatistics({ volcano, catalogue, start, end, tz, types, magnitudeOrder, enlarged, onEnlarge }: { volcano: string; catalogue?: string; start: number; end: number; tz: string; types: EventType[] | undefined; magnitudeOrder: string[] | undefined; enlarged: string | null; onEnlarge: (id: string | null) => void }) {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const [params, setParams] = useSearchParams();
  const win = (WINDOWS as readonly number[]).includes(Number(params.get("window"))) ? Number(params.get("window")) : 100;
  const log = params.get("energy") !== "linear";
  const asked = params.get("mag") ?? "";
  const q = useStatistics({ volcano, catalogue, start, end, magnitudeType: asked || undefined, window: win });
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const colors = readChartThemeColors();
  const s = q.data;
  const fmd = useMemo(() => (s ? fmdData(s) : null), [s]);
  const order = (types ?? []).map((x) => x.code);
  const info = (code: string) => typeInfo(types, code, locale);
  const times = useMemo(() => (s?.energy.times ?? []).map((x) => Date.parse(x)), [s]);
  const windows = useMemo(
    () =>
      (s?.b_series ?? []).map((p) => ({
        t: Date.parse(p.end),
        b: p.b,
        u: p.b_uncertainty,
        mc: p.mc,
        title: t("bPoint", { time: localTime(p.end, tz), b: f2(p.b), u: f2(p.b_uncertainty), mc: f1(p.mc), n: p.n }),
      })),
    [s, tz, t],
  );

  if (q.isPending) return <Loading label={t("loading")} />;
  if (q.isError) {
    const status = (q.error as { status?: number }).status;
    return status === 404 ? (
      <EmptyState title={t("statsUnavailable")} description={t("statsUnavailableBody")} />
    ) : (
      <ErrorState error={q.error} onRetry={() => q.refetch()} />
    );
  }
  const mt = s!.magnitude_type;
  const mtOptions = magnitudeTypes(magnitudeOrder, mt).map((x) => ({ value: x, label: x }));
  const energy = cumulativeLines(s!.energy.cumulative_j, info, order);
  const benioff = cumulativeLines(s!.energy.cumulative_benioff, info, order);
  const totalJ = energy.reduce((sum, l) => sum + (l.values[l.values.length - 1] ?? 0), 0);
  const hasFmd = !!fmd && fmd.bins.length > 0;
  const hasB = windows.length >= 2;
  const lowest = (v: number[]) => Math.min(...v);
  const highest = (v: number[]) => Math.max(...v);
  const note = (text: string) => <p className="py-3 text-sm text-fg-muted">{text}</p>;

  const size: StackedChart = {
    id: "fmd",
    title: t("fmdTitle"),
    minHeight: 280,
    fallback: 300,
    actions: mtOptions.length > 1 && <Select aria-label={t("magnitudeType")} width="auto" value={mt} options={mtOptions} onChange={(e) => set("mag", e.target.value)} />,
    footer: hasFmd && (
      <div className="flex flex-col gap-1.5 pt-1">
        <p className={clsx("tabular-nums", s!.b == null ? "text-sm text-fg-muted" : "text-base font-semibold text-fg")}>{bSummary(s!, t)}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span className={swatch}><span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: colors.accent }} />{t("legendPerBin")}</span>
          <span className={swatch}><span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: colors.fg }} />{t("legendAtOrAbove")}</span>
          {fmd.fit.length > 0 && <span className={swatch}><span aria-hidden className="h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: colors.warn }} />{t("legendFit")}</span>}
        </div>
      </div>
    ),
    render: (h) =>
      hasFmd ? (
        <FmdChart
          label={t("fmdChart", { count: s!.count, type: mt })}
          data={fmd}
          colors={{ bar: colors.accent, point: colors.fg, fit: colors.warn, mc: colors.warn }}
          mcLabel={fmd.mc != null ? `Mc ${f1(fmd.mc)}` : ""}
          xLabel={t("axisMagnitude", { type: mt })}
          height={h}
        />
      ) : (
        <EmptyState title={t("fmdNoData", { type: mt })} description={t("noEventsBody")} />
      ),
  };

  const windowSize = <SegmentedControl size="xs" label={t("windowSize")} value={String(win)} options={WINDOWS.map((n) => ({ value: String(n), label: t("windowEvents", { n }) }))} onChange={(n) => set("window", n === "100" ? "" : n)} />;
  const points = (pick: (w: (typeof windows)[number]) => Pick<TimePoint, "v" | "u">): TimePoint[] => windows.map((w) => ({ t: w.t, title: w.title, ...pick(w) }));
  const last = energy.length ? "benioff" : "mc";
  const span = (id: string) => ({ t0: start, t1: end, tz, axis: id === last || id === enlarged });
  const overTime: StackedChart[] = [
    ...(hasB
      ? [
          {
            id: "b",
            title: t("bSeriesTitle"),
            minHeight: 110,
            fallback: 160,
            actions: windowSize,
            render: (h: number) => <ValueChart label={t("bSeriesChart", { n: win, min: f2(lowest(windows.map((w) => w.b))), max: f2(highest(windows.map((w) => w.b))) })} points={points((w) => ({ v: w.b, u: w.u }))} span={span("b")} color={colors.accent} height={h} />,
          },
          {
            id: "mc",
            title: t("mcSeriesTitle"),
            weight: 0.8,
            minHeight: 90,
            fallback: 130,
            render: (h: number) => <ValueChart label={t("mcSeriesChart", { n: win, min: f1(lowest(windows.map((w) => w.mc))), max: f1(highest(windows.map((w) => w.mc))) })} points={points((w) => ({ v: w.mc }))} span={span("mc")} color={colors.warn} height={h} />,
          },
        ]
      : [{ id: "b", title: t("bSeriesTitle"), weight: 0.5, minHeight: 70, fallback: 70, actions: windowSize, render: () => note([t("bSeriesEmpty", { n: win }), s!.reason].filter(Boolean).join(". ")) }]),
    ...(energy.length
      ? [
          {
            id: "energy",
            title: t("cumEnergyTitle"),
            minHeight: 110,
            fallback: 160,
            actions: <SegmentedControl size="xs" label={t("energyScale")} value={log ? "log" : "linear"} options={[{ value: "log", label: t("scaleLog") }, { value: "linear", label: t("scaleLinear") }]} onChange={(v) => set("energy", v === "log" ? "" : v)} />,
            footer: (
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {energy.map((l) => (
                  <li key={l.key} title={l.label} className={swatch}>
                    <span aria-hidden className="h-0.5 w-4" style={{ backgroundColor: l.color }} />
                    <span className="font-semibold text-fg">{l.key}</span>
                    <span className="sr-only">{l.label}</span>
                    {formatEnergy(l.values[l.values.length - 1] ?? 0)}
                  </li>
                ))}
              </ul>
            ),
            render: (h: number) => <CumulativeChart label={t("cumEnergyChart", { total: formatEnergy(totalJ) })} times={times} lines={energy} span={span("energy")} log={log} unit={t("unitJ")} height={h} />,
          },
          {
            id: "benioff",
            title: t("benioffTitle"),
            minHeight: 110,
            fallback: 160,
            render: (h: number) => <CumulativeChart label={t("benioffChart")} times={times} lines={benioff} span={span("benioff")} log={false} unit={t("unitSqrtJ")} height={h} />,
          },
        ]
      : [{ id: "energy", title: t("cumEnergyTitle"), weight: 0.5, minHeight: 60, fallback: 60, render: () => note(t("noStrain")) }]),
  ];
  const charts = [size, ...overTime];
  if (charts.some((c) => c.id === enlarged)) return <ChartStack charts={charts} enlarged={enlarged} onEnlarge={onEnlarge} />;
  return (
    <div className="flex min-w-0 flex-col gap-[var(--d-gap-s)] lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)] lg:gap-0">
      <ChartPanel chart={size} onEnlarge={() => onEnlarge("fmd")} className="lg:border-e" />
      <div className="flex min-w-0 flex-col lg:min-h-0">
        <ChartStack charts={overTime} enlarged={null} onEnlarge={onEnlarge} />
      </div>
    </div>
  );
}
