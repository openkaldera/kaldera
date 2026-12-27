import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useQueries } from "@tanstack/react-query";
import { clsx } from "clsx";
import { formatNumber, formatRelative } from "@openkaldera/app-sdk";
import { apiFetch } from "@openkaldera/sdk";
import { ChartPanel, EmptyState, ErrorState, ListFilter, Loading, Pager, Select, type StackedChart, textMatches, useNow, usePaged } from "@openkaldera/ui";
import { LAHAR_API, lk, useRainHistory, useRainSeries } from "../api/client";
import { rainSeriesSchema, type RainTotals, type River, type Thresholds } from "../api/schemas";
import { HOUR, idIntensity, rolling, stormCumulative } from "../model/rain";
import { SeriesKey, TableButton, TimeChart, type Threshold } from "../shared/charts";
import { LaharWorkspace, useLT } from "../shared/frame";
import { alarmStyle, GaugeStateText, levelOf, mm, ThresholdTrack } from "../shared/ui";
import { useLaharData, type LaharData } from "../shared/useLaharData";
import { IdChart } from "./IdChart";
import { RainMatrix } from "./RainMatrix";
import { RainScene, thresholdOf, totalOf, TOTALS, type Total } from "./RainScene";

const RANGES = { "6h": 6, "24h": 24, "3d": 72, "7d": 168, "30d": 720 } as const;
type Range = keyof typeof RANGES;

export function RainPage() {
  const t = useLT();
  const q = useLaharData();
  if (!q.noVolcano && !q.error && q.data && q.data.rivers.length > 0) return <Rain d={q.data} />;
  return (
    <LaharWorkspace title={t("rainTitle")}>
      {q.noVolcano ? (
        <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.refetch} />
      ) : q.pending || !q.data ? (
        <Loading label={t("loading")} />
      ) : (
        <EmptyState title={t("noRivers")} description={t("noRiversBody")} headingLevel={2} />
      )}
    </LaharWorkspace>
  );
}

function Rain({ d }: { d: LaharData }) {
  const t = useLT();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const gaugeId = params.get("gauge");
  const gauge = gaugeId ? d.gauges.find((g) => g.id === gaugeId) : undefined;
  const river: River | undefined = gauge ? undefined : (d.rivers.find((r) => r.id === params.get("river")) ?? d.rivers[0]);
  const range = (params.get("range") as Range) in RANGES ? (params.get("range") as Range) : "24h";
  const total: Total = TOTALS.find((k) => k === params.get("total")) ?? "storm";
  const [at, setAt] = useState<number | null>(null);
  const [enlarged, setEnlarged] = useState<string | null>(null);
  const [tables, setTables] = useState<Record<string, boolean>>({});
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (k === "target") {
      p.delete("river");
      p.delete("gauge");
      const [kind, id] = (v ?? "").split(":");
      if (kind && id) p.set(kind, id);
    } else if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  const hours = RANGES[range];
  const step = hours > 72 ? 3600 : 600;
  const stepMs = step * 1000;
  const end = Math.floor(now / stepMs) * stepMs;
  const start = end - hours * HOUR;
  const fetchFrom = start - 24 * HOUR;
  const target = gauge ? { gauge: gauge.id } : river ? { river: river.id } : null;
  const series = useRainSeries(target, new Date(fetchFrom).toISOString(), new Date(end).toISOString(), step as 600 | 3600);
  const history = useRainHistory(target, 30);
  const status = gauge ? d.overview.gauges.find((g) => g.gauge_id === gauge.id) : d.overview.rivers.find((r) => r.river_id === river?.id)?.rain;
  const th = river?.thresholds;
  const name = gauge?.display_name ?? river?.display_name ?? "";

  const view = useMemo(() => {
    const s = series.data;
    if (!s) return null;
    const from = Date.parse(s.from);
    const skip = Math.max(0, Math.round((start - from) / stepMs));
    const perHour = 3600 / step;
    const tot: Record<Total, (number | null)[]> = {
      storm: stormCumulative(s.values, step),
      r1h: rolling(s.values, perHour),
      r3h: rolling(s.values, 3 * perHour),
      r24h: rolling(s.values, 24 * perHour),
    };
    return {
      from: from + skip * stepMs,
      intensity: s.values.slice(skip).map((v) => (v === null ? null : Math.round(v * perHour * 10) / 10)),
      totals: Object.fromEntries(TOTALS.map((k) => [k, tot[k].slice(skip).map((v) => (v === null ? null : Math.round(v * 10) / 10))])) as Record<Total, (number | null)[]>,
      gaps: s.gaps,
      completeness: s.completeness,
    };
  }, [series.data, start, stepMs, step]);

  const totalThresholds = (k: Total): Threshold[] => {
    if (!th) return [];
    const p = thresholdOf(th, k);
    return [
      { value: p.watch, label: t("thWatch", { v: p.watch }), tone: "warn" },
      { value: p.warning, label: t("thWarning", { v: p.warning }), tone: "bad" },
    ];
  };

  const targets = [
    ...d.rivers.map((r) => ({ value: `river:${r.id}`, label: t("targetRiver", { name: r.display_name }) })),
    ...d.gauges.map((g) => ({ value: `gauge:${g.id}`, label: t("targetGauge", { name: g.display_name }) })),
  ];
  const ongoing = history.data?.events.find((e) => e.ongoing);
  const silent = !!view && view.intensity.every((v) => v === null);

  const tableButton = (id: string, label: string) => <TableButton label={label} on={!!tables[id]} onChange={(v) => setTables({ ...tables, [id]: v })} />;
  const fromSeries = (draw: (v: NonNullable<typeof view>) => ReactNode) =>
    series.error ? <ErrorState error={series.error} onRetry={() => series.refetch()} /> : !view ? <Loading /> : draw(view);
  const fromHistory = (draw: (h: NonNullable<typeof history.data>) => ReactNode) =>
    history.error ? <ErrorState error={history.error} onRetry={() => history.refetch()} /> : !history.data ? <Loading /> : draw(history.data);
  const wet = [
    { id: "daily", label: t("dailyRain"), color: "var(--lh-rain-2)" },
    { id: "eff", label: t("effectiveRain"), color: "var(--lh-s2)" },
  ];
  const intensityTitle = t("intensityTitle", { name });
  const totalTitle = t(`totalAt_${total}`, { name });
  const charts: (StackedChart & { className: string })[] = silent
    ? [{ id: "intensity", title: intensityTitle, minHeight: 56, fallback: 56, className: "lg:shrink-0", render: () => <p className="flex min-h-14 items-center text-sm text-fg-muted">{t("noRainData", { name, range: t(`range_${range}`) })}</p> }]
    : [
        {
          id: "total",
          title: `${totalTitle} (mm)`,
          minHeight: 260,
          fallback: 280,
          className: "lg:shrink-0 lg:grow-[2] lg:basis-0",
          actions: tableButton("total", totalTitle),
          render: (h) => fromSeries((v) => <TimeChart table={!!tables.total} height={h} label={totalTitle} unit="mm" from={v.from} stepMs={stepMs} axis={enlarged === "total" || !!tables.intensity} labelRoom cursorAt={at} onCursor={setAt} series={[{ id: total, label: t(`total_${total}`), values: v.totals[total], color: "var(--lh-rain-4)", kind: "line" }]} thresholds={totalThresholds(total)} gaps={v.gaps} />),
        },
        {
          id: "intensity",
          title: `${intensityTitle} (mm/h)`,
          minHeight: 130,
          fallback: 160,
          className: "lg:shrink-0 lg:grow lg:basis-0",
          actions: tableButton("intensity", intensityTitle),
          render: (h) => fromSeries((v) => <TimeChart table={!!tables.intensity} height={h} label={t("intensityChart")} unit="mm/h" from={v.from} stepMs={stepMs} labelRoom cursorAt={at} onCursor={setAt} zeroText={t("dryWindow")} series={[{ id: "i", label: t("intensityChart"), values: v.intensity, color: "var(--lh-rain-3)", kind: "bar" }]} gaps={v.gaps} />),
        },
      ];
  const lower: StackedChart[] = [
    {
      id: "antecedent",
      title: `${t("antecedentTitle")} (mm, UTC)`,
      minHeight: 150,
      actions: tableButton("antecedent", t("antecedentTitle")),
      footer: <SeriesKey series={wet} />,
      render: (h) =>
        fromHistory((hist) => (
          <TimeChart
            table={!!tables.antecedent}
            height={h}
            label={t("antecedentChart")}
            unit="mm"
            from={Date.parse(`${hist.days[0]?.day ?? ""}T00:00:00Z`)}
            stepMs={86_400_000}
            timeZone="UTC"
            series={[
              { ...wet[0]!, values: hist.days.map((x) => x.mm), kind: "bar" },
              { ...wet[1]!, values: hist.days.map((x) => x.effective_mm), kind: "line" },
            ]}
          />
        )),
    },
    {
      id: "id",
      title: t("idSectionTitle"),
      minHeight: 150,
      fallback: 260,
      footer:
        ongoing && th
          ? t("idNow", { h: ongoing.duration_h, i: ongoing.mean_mm_h, watch: formatNumber(idIntensity(th.id_curve.watch, ongoing.duration_h), { maximumFractionDigits: 1 }), warning: formatNumber(idIntensity(th.id_curve.warning, ongoing.duration_h), { maximumFractionDigits: 1 }) })
          : river ? undefined : t("idGaugeNote"),
      render: (h) =>
        fromHistory((hist) =>
          hist.events.length === 0 ? (
            <p className="flex min-h-14 items-center text-sm text-fg-muted">{t("noStorms")}</p>
          ) : (
            <IdChart height={h} events={hist.events} th={(river ?? d.rivers.find((r) => gauge?.river_ids.includes(r.id)) ?? d.rivers[0]!).thresholds.id_curve} />
          ),
        ),
    },
  ];
  const single = [...charts, ...lower].find((c) => c.id === enlarged);
  const selected = gauge ? `gauge:${gauge.id}` : `river:${river?.id}`;

  return (
    <LaharWorkspace
      title={t("rainTitle")}
      controls={
        <>
          <Select aria-label={t("rainTarget")} width="auto" value={selected} onChange={(e) => set("target", e.target.value)} options={targets} />
          <Select aria-label={t("range")} width="auto" value={range} onChange={(e) => set("range", e.target.value)} options={(Object.keys(RANGES) as Range[]).map((k) => ({ value: k, label: t(`range_${k}`) }))} />
          {view && (
            <span className="text-xs text-fg-muted">
              {t("completeness", { pct: formatNumber(view.completeness * 100, { maximumFractionDigits: 0 }) })}
              {gauge && !gauge.inRegistry && ` · ${t("notInRegistry")}`}
            </span>
          )}
        </>
      }
      side={{
        label: t("sceneTitle"),
        storageKey: "lahar.rain.scene",
        children: <RainScene d={d} total={total} selected={selected} onRiver={(id) => set("target", `river:${id}`)} onGauge={(id) => set("target", `gauge:${id}`)} />,
      }}
      bottom={{ label: t("compareTitle"), storageKey: "lahar.rain.compare", defaultOpen: false, children: <Comparison d={d} now={now} selected={gauge?.id ?? null} onPick={(id) => set("target", `gauge:${id}`)} /> }}
    >
      <section aria-label={t("rainNowLabel", { name })} className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 rounded-xl bg-surface px-[min(1rem,var(--d-pad))] py-3 lg:rounded-none lg:border-b lg:border-line">
        <div>
          <div className="text-xs text-fg-muted">{t("intensityNow")}</div>
          <div className="type-figure text-2xl text-fg">{mm(status?.intensity_mm_h)} <span className="text-sm font-normal text-fg-muted">{t("unitMmH")}</span></div>
        </div>
        <TotalPicker rain={status} th={th} total={total} onTotal={(k) => set("total", k)} />
      </section>
      {single ? (
        <ChartPanel chart={single} enlarged onEnlarge={() => setEnlarged(null)} className="lg:min-h-0 lg:flex-1" />
      ) : (
        <div className="flex min-w-0 flex-col gap-[var(--d-gap-s)] lg:min-h-0 lg:flex-1 lg:gap-0 lg:overflow-y-auto">
          {charts.map(({ className, ...c }) => (
            <ChartPanel key={c.id} chart={c} onEnlarge={silent ? undefined : () => setEnlarged(c.id)} className={className} />
          ))}
          <div className="grid min-w-0 gap-[var(--d-gap-s)] lg:shrink-0 lg:grow lg:basis-0 lg:grid-cols-2 lg:gap-0">
            {lower.map((c) => (
              <ChartPanel key={c.id} chart={c} onEnlarge={() => setEnlarged(c.id)} className="lg:odd:border-e" />
            ))}
          </div>
        </div>
      )}
    </LaharWorkspace>
  );
}

/** The rain totals against their thresholds; the chosen one is what the map, the gauges and the chart below show. */
function TotalPicker({ rain, th, total, onTotal }: { rain?: RainTotals; th?: Thresholds; total: Total; onTotal: (k: Total) => void }) {
  const t = useLT();
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (i + step + TOTALS.length) % TOTALS.length;
    onTotal(TOTALS[next]!);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={t("totalPick")} className="grid min-w-0 flex-1 basis-80 grid-cols-2 gap-2 sm:grid-cols-4">
      {TOTALS.map((k, i) => {
        const v = rain ? totalOf(rain, k) : null;
        const marks = th ? thresholdOf(th, k) : null;
        const level = levelOf(v ?? 0, marks);
        return (
          <button
            key={k}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={total === k}
            aria-label={t(`total_${k}`)}
            aria-describedby={`${id}-${k}`}
            tabIndex={total === k ? 0 : -1}
            onClick={() => onTotal(k)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={clsx("min-w-0 rounded-lg px-3 py-2 text-start focus-visible:outline-2 focus-visible:outline-accent", total === k ? "bg-accent-soft" : "hover:bg-surface-2")}
          >
            <span className="mb-1.5 flex items-baseline justify-between gap-2">
              <span className={clsx("text-xs", total === k ? "font-semibold text-accent" : "text-fg-muted")}>{t(`total_${k}`)}</span>
              <span className={clsx("text-sm font-semibold tabular-nums", level === "normal" ? "text-fg" : alarmStyle(level).text)}>{t("valueMm", { v: mm(v) })}</span>
            </span>
            {marks && <ThresholdTrack value={v ?? 0} marks={marks} />}
            <span id={`${id}-${k}`} hidden>
              {marks ? t("thresholdValueText", { value: mm(v), watch: marks.watch, warning: marks.warning, unit: t("unitMm") }) : t("valueMm", { v: mm(v) })}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Comparison({ d, now, selected, onPick }: { d: LaharData; now: number; selected: string | null; onPick: (id: string) => void }) {
  const t = useLT();
  const end = Math.floor(now / HOUR) * HOUR;
  const from = end - 48 * HOUR;
  const [query, setQuery] = useState("");
  const { rows: gauges, pager } = usePaged(d.gauges.filter((g) => textMatches(query, `${g.display_name} ${g.siteName ?? ""}`)), query);
  const qs = useQueries({
    queries: gauges.map((g) => {
      const p = { gauge: g.id, from: new Date(from).toISOString(), to: new Date(end).toISOString(), step: 3600 };
      return { queryKey: lk.rain(p), queryFn: () => apiFetch(`${LAHAR_API}/rain/series?${new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)]))}`, rainSeriesSchema), staleTime: 60_000 };
    }),
  });
  const rows = gauges.map((g, i) => ({ id: g.id, label: g.display_name, values: qs[i]?.data?.values ?? [] }));
  const riverNames = (ids: string[]) => ids.map((id) => d.rivers.find((r) => r.id === id)?.display_name).filter(Boolean).join(", ");
  return (
    <>
      <ListFilter count={d.gauges.length} value={query} onChange={setQuery} className="mb-3" />
      {qs.some((x) => x.isPending) ? <Loading /> : <RainMatrix rows={rows} from={from} onPick={onPick} selected={selected} />}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <caption className="sr-only">{t("compareTable")}</caption>
          <thead className="text-left text-xs text-fg-muted">
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pe-3 font-medium">{t("gauge")}</th>
              <th scope="col" className="py-2 pe-3 font-medium">{t("rivers")}</th>
              <th scope="col" className="py-2 pe-3 font-medium">{t("state")}</th>
              <th scope="col" className="py-2 pe-3 text-right font-medium">{t("intensityNow")} (mm/h)</th>
              <th scope="col" className="py-2 pe-3 text-right font-medium">{t("rain1h")} (mm)</th>
              <th scope="col" className="py-2 pe-3 text-right font-medium">{t("rain3h")} (mm)</th>
              <th scope="col" className="py-2 pe-3 text-right font-medium">{t("rain24h")} (mm)</th>
              <th scope="col" className="py-2 pe-3 text-right font-medium">{t("antecedent7d")} (mm)</th>
              <th scope="col" className="py-2 text-right font-medium">{t("complete24h")}</th>
            </tr>
          </thead>
          <tbody>
            {gauges.map((g) => {
              const s = d.overview.gauges.find((x) => x.gauge_id === g.id);
              return (
                <tr key={g.id} className="border-b border-line last:border-0">
                  <td className="py-2 pe-3">
                    <button type="button" onClick={() => onPick(g.id)} className="text-start font-medium text-link hover:underline">{g.display_name}</button>
                    <div className="text-xs text-fg-muted">{g.inRegistry ? (g.site_id ? <Link to={`/network/sites/${g.site_id}`} className="hover:underline">{g.siteName ?? g.site_id}</Link> : null) : t("notInRegistry")}</div>
                  </td>
                  <td className="py-2 pe-3 text-fg-muted">{riverNames(g.river_ids) || t("unassigned")}</td>
                  <td className="py-2 pe-3">{s && <GaugeStateText state={s.state} />}{s?.last_at && s.state !== "reporting" && <div className="text-xs text-fg-muted">{formatRelative(s.last_at, now)}</div>}</td>
                  <td className="py-2 pe-3 text-right tabular-nums">{mm(s?.intensity_mm_h)}</td>
                  <td className="py-2 pe-3 text-right tabular-nums">{mm(s?.r1h)}</td>
                  <td className="py-2 pe-3 text-right tabular-nums">{mm(s?.r3h)}</td>
                  <td className="py-2 pe-3 text-right tabular-nums">{mm(s?.r24h)}</td>
                  <td className="py-2 pe-3 text-right tabular-nums">{mm(s?.antecedent_7d)}</td>
                  <td className="py-2 text-right tabular-nums">{s ? `${formatNumber(s.completeness_24h * 100, { maximumFractionDigits: 0 })}%` : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {d.gauges.length > 25 && <Pager {...pager} noun={t("gaugesNoun")} />}
    </>
  );
}
