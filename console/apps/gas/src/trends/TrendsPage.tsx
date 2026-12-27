import { useState } from "react";
import { useSearchParams } from "react-router";
import { ChartStack, ErrorState, Loading, Select } from "@openkaldera/ui";
import { useThresholds, useTrends } from "../api/client";
import { ALARM_KINDS, type Part, type Trends } from "../api/schemas";
import { GasWorkspace, useGT, useVolcano, type GT } from "../shared/frame";
import { TimeStack, type StackMarker, type StackPanel } from "../visual/TimeStack";
import { linkedDays } from "./deepLink";

const DAYS = [30, 90, 180] as const;
const QUAKE_COLORS = ["var(--c-accent)", "var(--c-teal)", "var(--gs-quake-3)", "var(--gs-quake-4)"];
const LEVEL_COLOR: Record<string, string> = { normal: "var(--c-ok)", advisory: "var(--c-warn)", watch: "var(--c-warn)", warning: "var(--c-bad)" };

export function TrendsPage() {
  const t = useGT();
  const { volcano } = useVolcano();
  const [params, setParams] = useSearchParams();
  const [now] = useState(Date.now);
  const days = linkedDays(params, now, DAYS) ?? 90;
  const q = useTrends(volcano?.id ?? null, days);
  const th = useThresholds(volcano?.id ?? null);
  const setDays = (d: string) => { const p = new URLSearchParams(params); p.set("days", d); p.delete("start"); p.delete("end"); setParams(p, { replace: true }); };
  const body = (() => {
    if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
    if (!q.data) return <Loading label={t("loading")} />;
    const tr = q.data;
    const panels = buildPanels(t, tr, th.data ? { watch: th.data.flux_watch_t_d, warning: th.data.flux_warning_t_d } : null);
    const markers = buildMarkers(t, tr);
    const gaps = (["seismicity", "rsam", "tilt"] as const).filter((k) => (k === "seismicity" ? tr[k].state !== "ok" || !tr[k].counts : !hasValues(tr[k])));
    return (
      <ChartStack
        enlarged={null}
        onEnlarge={() => undefined}
        charts={[{
          id: "trends",
          title: t("trendsHead"),
          minHeight: 600,
          fallback: 760,
          footer: gaps.length > 0 ? gaps.map((g) => `${t(`part_${g}`)}: ${missing(t, tr[g])}`).join(" ") : undefined,
          render: (h) => <TimeStack height={h} label={t("trendsPanel", { n: days })} days={tr.days} panels={panels} markers={markers} />,
        }]}
      />
    );
  })();
  return (
    <GasWorkspace title={t("trendsTitle")} controls={
      <Select aria-label={t("span")} width="auto" value={String(days)} onChange={(e) => setDays(e.target.value)} options={DAYS.map((d) => ({ value: String(d), label: t("daysShort", { n: d }) }))} />
    }>{body}</GasWorkspace>
  );
}

function missing(t: GT, p: Part): string {
  if (p.state === "ok") return t("partNoData");
  return p.state === "not_configured" ? t("partNotConfigured") : t("partUnavailable", { error: p.error ?? "" });
}
const hasValues = (p: Part) => p.state === "ok" && !!p.values?.some((v) => v !== null);

function buildPanels(t: GT, tr: Trends, th: { watch: number; warning: number } | null): StackPanel[] {
  const r = tr.ratios;
  const out: StackPanel[] = [
    { id: "flux", kind: "bars", size: 200, label: t("so2Flux"), unit: "t/d", color: "var(--gs-so2)", values: tr.flux.map((d) => d.mean_t_d), err: tr.flux.map((d) => d.err_t_d), dots: tr.flux.map((d) => d.traverse_t_d),
      thresholds: th ? [{ value: th.watch, label: t("level_watch"), tone: "warn" }, { value: th.warning, label: t("level_warning"), tone: "bad" }] : undefined },
    { id: "co2", kind: "line", label: "CO₂/SO₂", unit: "", color: "var(--gs-co2)", values: r.co2_so2.map((d) => d.median), lo: r.co2_so2.map((d) => d.min), hi: r.co2_so2.map((d) => d.max), digits: 1 },
    { id: "h2s", kind: "line", label: "H₂S/SO₂", unit: "", color: "var(--gs-h2s)", values: r.h2s_so2.map((d) => d.median), lo: r.h2s_so2.map((d) => d.min), hi: r.h2s_so2.map((d) => d.max), digits: 2 },
  ];
  const s = tr.seismicity;
  if (s.state === "ok" && s.counts) out.push({ id: "quakes", kind: "stack", label: t("part_seismicity"), unit: t("perDay"), series: quakeSeries(t, tr.days.length, s.counts, s.types ?? []) });
  const rs = tr.rsam;
  if (hasValues(rs) && rs.values) out.push({ id: "rsam", kind: "line", label: rs.station ? t("rsamAt", { station: rs.station }) : t("part_rsam"), unit: rs.unit ?? "", color: "var(--c-teal)", values: rs.values });
  const ti = tr.tilt;
  if (hasValues(ti) && ti.values) out.push({ id: "tilt", kind: "line", label: ti.station ? t("tiltAt", { station: ti.station }) : t("part_tilt"), unit: ti.unit ?? "µrad", color: "var(--c-accent)", values: ti.values, digits: 1 });
  return out;
}

/** The most frequent event types on their own, the others added up. */
function quakeSeries(t: GT, n: number, counts: Record<string, number[]>, order: string[]) {
  const total = (ty: string) => (counts[ty] ?? []).reduce((a, v) => a + v, 0);
  const types = Object.keys(counts).sort((a, b) => total(b) - total(a) || a.localeCompare(b));
  const top = types.slice(0, types.length > QUAKE_COLORS.length ? QUAKE_COLORS.length - 1 : QUAKE_COLORS.length);
  const rest = types.slice(top.length);
  const own = top.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return [
    ...own.map((ty, i) => ({ label: ty, color: QUAKE_COLORS[i]!, values: counts[ty] ?? [] })),
    ...(rest.length ? [{ label: t("otherTypes", { n: rest.length }), color: "var(--c-fg-subtle)", values: Array.from({ length: n }, (_, d) => rest.reduce((a, ty) => a + (counts[ty]?.[d] ?? 0), 0)) }] : []),
  ];
}

function buildMarkers(t: GT, tr: Trends): StackMarker[] {
  const idx = new Map(tr.days.map((d, i) => [d, i]));
  return tr.markers.flatMap((m) => {
    const day = idx.get(m.at.slice(0, 10));
    if (day === undefined) return [];
    const color = m.kind === "campaign" ? "var(--c-info)" : m.kind === "gas_alarm" ? (m.level === "warning" ? "var(--c-bad)" : "var(--c-warn)") : (LEVEL_COLOR[m.level ?? ""] ?? "var(--c-fg-muted)");
    const what = m.kind === "gas_alarm" && (ALARM_KINDS as readonly string[]).includes(m.label) ? t(`ak_${m.label as (typeof ALARM_KINDS)[number]}`) : m.label;
    return [{ day, color, kind: t(`mk_${m.kind}`), label: what }];
  });
}
