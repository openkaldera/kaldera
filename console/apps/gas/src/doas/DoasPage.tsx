import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { formatDateTime, formatRelative, useNotify } from "@openkaldera/app-sdk";
import { Button, ChartStack, ConfirmDialog, EmptyState, ErrorState, Field, KeyValuePairs, Loading, Pager, SegmentedControl, Select, Textarea, useNow, usePaged, type StackedChart } from "@openkaldera/ui";
import { useDailyFlux, useDeleteTraverse, useInstruments, useReviewScan, useScan, useScans, useThresholds, useTraverse, useTraverses } from "../api/client";
import { QUALITIES, type Quality, type Traverse } from "../api/schemas";
import { FormDialog } from "../shared/FormDialog";
import { GasWorkspace, useGasPermissions, useGT, useVolcano } from "../shared/frame";
import { bearingText, num, QualityBadge, SampleBadge, useWidth } from "../shared/ui";
import { ScanFan } from "../visual/ScanFan";
import { ScanKey, ScanSeries } from "../visual/ScanSeries";
import { TimeStack } from "../visual/TimeStack";
import { TraversePath } from "../visual/TraversePath";

type Tab = "scans" | "traverses";

export function DoasPage() {
  const [params] = useSearchParams();
  return params.get("tab") === "traverses" ? <Traverses /> : <Scans />;
}

/** Scans or traverses, kept in the address. */
function SourceSwitch({ value }: { value: Tab }) {
  const t = useGT();
  const [params, setParams] = useSearchParams();
  const set = (v: Tab) => {
    const p = new URLSearchParams(params);
    p.set("tab", v);
    setParams(p, { replace: true });
  };
  return <SegmentedControl<Tab> label={t("doasTabs")} value={value} onChange={set} options={[{ value: "scans", label: t("tabScans") }, { value: "traverses", label: t("tabTraverses") }]} />;
}

const PERIODS = [14, 30, 90];

function Scans() {
  const t = useGT();
  const { volcano } = useVolcano();
  const [params, setParams] = useSearchParams();
  const ins = useInstruments(volcano?.id ?? null);
  const scanners = (ins.data ?? []).filter((i) => i.kind === "scanning_doas");
  const instrument = scanners.find((i) => i.id === params.get("instrument")) ?? scanners[0] ?? null;
  const now = useNow(60_000);
  const from = useMemo(() => new Date(Math.floor(now / 600_000) * 600_000 - 24 * 3600_000).toISOString(), [now]);
  const scans = useScans(instrument?.id ?? null, from);
  const chosen = params.get("scan") ?? scans.data?.[0]?.id ?? null;
  const days = PERIODS.find((d) => String(d) === params.get("days")) ?? null;
  const [enlarged, setEnlarged] = useState<string | null>(null);
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v === null) p.delete(k);
    else p.set(k, v);
    if (k === "instrument") p.delete("scan");
    setParams(p, { replace: true });
  };
  const scan = useScanChart(days === null ? chosen : null, now);
  const body = (() => {
    if (ins.error) return <ErrorState error={ins.error} onRetry={() => void ins.refetch()} />;
    if (!ins.data || !volcano) return <Loading label={t("loading")} />;
    if (days !== null)
      return (
        <ChartStack enlarged={null} onEnlarge={() => undefined} charts={[{
          id: "daily", title: t("dailyTitle"), minHeight: 400, fallback: 440, render: (h) => <Daily volcano={volcano.id} days={days} height={h} />,
        }]} />
      );
    if (!instrument) return <EmptyState title={t("noScanners")} description={t("noScannersBody")} headingLevel={2} />;
    if (scans.error) return <ErrorState error={scans.error} onRetry={() => void scans.refetch()} />;
    if (!scans.data) return <Loading label={t("loading")} />;
    if (scans.data.length === 0) return <EmptyState title={t("noScans")} description={t("noScansBody")} headingLevel={2} action={<Button onClick={() => set("days", "30")}>{t("showDaily")}</Button>} />;
    const list = scans.data;
    const series: StackedChart = {
      id: "strip", title: t("stripTitle"), weight: 0.8, minHeight: 170, fallback: 200, actions: <ScanKey scans={list} />,
      render: (h) => <ScanSeries scans={list} chosen={chosen} onChoose={(id) => set("scan", id)} height={h} />,
    };
    return <ChartStack charts={scan ? [series, scan] : [series]} enlarged={enlarged} onEnlarge={setEnlarged} />;
  })();
  return (
    <GasWorkspace
      title={t("doasTitle")}
      about={{ question: t("doasQuestion"), body: t("fluxMethod") }}
      controls={
        <>
          <SourceSwitch value="scans" />
          <Select aria-label={t("period")} width="auto" value={days === null ? "" : String(days)} onChange={(e) => set("days", e.target.value || null)} options={[{ value: "", label: t("last24h") }, ...PERIODS.map((n) => ({ value: String(n), label: t("lastDays", { n }) }))]} />
          {instrument && days === null && <Select aria-label={t("instrument")} width="auto" value={instrument.id} onChange={(e) => set("instrument", e.target.value)} options={scanners.map((s) => ({ value: s.id, label: s.display_name }))} />}
        </>
      }
      actions={instrument?.origin === "sample" ? <SampleBadge /> : undefined}
    >
      {body}
    </GasWorkspace>
  );
}

/** The chosen scan as a chart: its fan and profile beside its numbers. */
function useScanChart(id: string | null, now: number): StackedChart | null {
  const t = useGT();
  const q = useScan(id);
  const perms = useGasPermissions();
  const [review, setReview] = useState(false);
  if (!id) return null;
  const base = { id: "scan", weight: 2, minHeight: 360, fallback: 452 };
  if (q.error) return { ...base, title: t("scan"), render: () => <ErrorState error={q.error} onRetry={() => void q.refetch()} /> };
  if (!q.data) return { ...base, title: t("scan"), render: () => <Loading label={t("loading")} /> };
  const { scan, profile, geometry } = q.data;
  const across = geometry ? crossing(scan.plume_direction_deg, geometry.plane_bearing_deg) : null;
  return {
    ...base,
    title: t("scanTitle", { time: formatDateTime(scan.started_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) }),
    actions: (
      <div className="flex flex-wrap items-center gap-2">
        <QualityBadge q={scan.quality} />
        {perms.can("gas.data.review") && <Button size="sm" onClick={() => setReview(true)}>{t("reviewQuality")}</Button>}
      </div>
    ),
    render: (h) => (
      <div className="grid gap-x-8 gap-y-[var(--d-gap)] lg:grid-cols-[minmax(0,1fr)_18rem]">
        {scan.has_profile ? <ScanFan height={h} scan={scan} profile={profile} geometry={geometry} /> : <p className="text-sm text-fg-muted">{t("noProfile")}</p>}
        <div style={{ maxHeight: h }} className="flex flex-col gap-3 overflow-y-auto">
          <p>
            <span className="type-figure block text-2xl text-fg">{`${num(scan.flux_t_d)} ± ${num(scan.flux_err_t_d)}`} <span className="text-sm font-normal text-fg-muted">t/d</span></span>
            <span className="text-xs text-fg-muted">{`${num(scan.flux_kg_s, 2)} kg/s`}</span>
          </p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <Row label={t("completeness")} value={`${num(scan.completeness * 100)} %`} />
            {across !== null && <Row label={t("crossingAngle")} value={`${num(across)}°`} warn={across < 30} />}
            <Row label={t("plumeSpeed")} value={`${num(scan.plume_speed_ms, 1)} m/s, ${t(`ss_${scan.speed_source}` as "ss_wind_model")}`} />
            <Row label={t("plumeTo")} value={bearingText(scan.plume_direction_deg)} />
            <Row label={t("plumeHeight")} value={`${num(scan.plume_height_m)} m`} />
            <Row label={t("peakColumn")} value={scan.peak_column_ppmm === null ? "—" : `${num(scan.peak_column_ppmm)} ppm·m`} />
            {geometry && <Row label={t("scanAngles")} value={t("scanAnglesValue", { from: num(geometry.min_angle_deg), to: num(geometry.max_angle_deg), step: num(geometry.step_deg, 1) })} />}
            {scan.auto_quality !== scan.quality && <Row label={t("autoQuality")} value={t(`q_${scan.auto_quality}`)} />}
          </dl>
          {scan.review && <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-fg">{t("reviewedBy", { by: scan.review.by, when: formatRelative(scan.review.at, now), note: scan.review.note || "—" })}</p>}
        </div>
        {review && <ReviewDialog open onClose={() => setReview(false)} id={scan.id} current={scan.quality} />}
      </div>
    ),
  };
}

/** The angle at which the scan plane cuts the plume: near 0 the plume runs along it and the flux is unreliable. */
const crossing = (plume: number, plane: number) => (Math.asin(Math.min(1, Math.abs(Math.sin(((plume - plane) * Math.PI) / 180)))) * 180) / Math.PI;

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <>
      <dt className="text-fg-muted">{label}</dt>
      <dd className={`text-end tabular-nums ${warn ? "font-medium text-warn" : "text-fg"}`}>{value}</dd>
    </>
  );
}

function ReviewDialog({ open, onClose, id, current }: { open: boolean; onClose: () => void; id: string; current: Quality }) {
  const t = useGT();
  const notify = useNotify();
  const m = useReviewScan();
  const [q, setQ] = useState<Quality>(current);
  const [note, setNote] = useState("");
  return (
    <FormDialog open={open} title={t("reviewQuality")} description={t("reviewScanBody")} submitLabel={t("save")} pending={m.isPending} error={m.error}
      onClose={() => { m.reset(); onClose(); }}
      onSubmit={() => m.mutate({ id, quality: q, note }, { onSuccess: () => { notify({ type: "success", header: t("reviewSaved") }); onClose(); } })}>
      <Field label={t("quality")}><Select value={q} onChange={(e) => setQ(e.target.value as Quality)} options={QUALITIES.map((x) => ({ value: x, label: t(`q_${x}`) }))} /></Field>
      <Field label={t("note")} hint={t("reviewNoteHint")}><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} /></Field>
    </FormDialog>
  );
}

function Daily({ volcano, days, height }: { volcano: string; days: number; height: number }) {
  const t = useGT();
  const d = useDailyFlux(volcano, days);
  const th = useThresholds(volcano);
  if (d.error) return <ErrorState error={d.error} onRetry={() => void d.refetch()} />;
  if (!d.data) return <Loading label={t("loading")} />;
  return (
    <TimeStack height={height} label={t("dailyTitle")} days={d.data.map((x) => x.day)} panels={[
          { id: "flux", kind: "bars", size: 280, label: t("so2Flux"), unit: "t/d", color: "var(--gs-so2)", values: d.data.map((x) => x.mean_t_d), err: d.data.map((x) => x.err_t_d), dots: d.data.map((x) => x.traverse_t_d),
            thresholds: th.data ? [{ value: th.data.flux_watch_t_d, label: t("level_watch"), tone: "warn" }, { value: th.data.flux_warning_t_d, label: t("level_warning"), tone: "bad" }] : [] },
          { id: "n", kind: "bars", size: 110, label: t("scansUsed"), unit: "", color: "var(--c-fg-subtle)", values: d.data.map((x) => x.used) },
        ]} />
  );
}

function Traverses() {
  const t = useGT();
  const { volcano } = useVolcano();
  const list = useTraverses(volcano?.id ?? null);
  const [params, setParams] = useSearchParams();
  const chosen = params.get("traverse") ?? list.data?.[0]?.id ?? null;
  const paged = usePaged(list.data ?? [], "");
  const pick = (id: string) => {
    const p = new URLSearchParams(params);
    p.set("traverse", id);
    setParams(p, { replace: true });
  };
  return (
    <GasWorkspace
      title={t("doasTitle")}
      controls={<SourceSwitch value="traverses" />}
      side={list.data?.length ? {
        label: t("tabTraverses"),
        storageKey: "gas.doas.traverses",
        children: (
          <>
            <ul className="-mx-2 flex flex-col gap-0.5" aria-label={t("tabTraverses")}>
              {paged.rows.map((x) => (
                <li key={x.id}>
                  <button type="button" aria-pressed={chosen === x.id} onClick={() => pick(x.id)}
                    className={`flex w-full flex-wrap items-baseline justify-between gap-x-3 rounded-lg px-2 py-2 text-start text-sm focus-visible:outline-2 focus-visible:outline-accent ${chosen === x.id ? "bg-accent-soft" : "hover:bg-surface-2"}`}>
                    <span className="font-medium text-fg">{formatDateTime(x.started_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</span>
                    <span className="tabular-nums text-fg-muted">{`${num(x.flux_t_d)} ± ${num(x.flux_err_t_d)} t/d`}</span>
                  </button>
                </li>
              ))}
            </ul>
            {(list.data?.length ?? 0) > 25 && <Pager page={paged.pager.page} pageSize={paged.pager.pageSize} total={paged.pager.total} onPage={paged.pager.onPage} noun={t("traversesNoun")} />}
          </>
        ),
      } : undefined}
    >
      {list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : !list.data || !volcano ? <Loading label={t("loading")} /> : list.data.length === 0 ? (
        <EmptyState title={t("noTraverses")} description={t("noTraversesBody")} headingLevel={2} />
      ) : chosen && <TraverseDetail id={chosen} volcano={volcano} />}
    </GasWorkspace>
  );
}

function TraverseDetail({ id, volcano }: { id: string; volcano: { lon: number; lat: number; name: string } }) {
  const t = useGT();
  const q = useTraverse(id);
  const perms = useGasPermissions();
  const notify = useNotify();
  const del = useDeleteTraverse();
  const [confirm, setConfirm] = useState(false);
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const x: Traverse = q.data;
  return (
    <>
      <ChartStack
        enlarged={null}
        onEnlarge={() => undefined}
        charts={[{
          id: "traverse",
          title: t("traverseTitle", { flux: num(x.flux_t_d), err: num(x.flux_err_t_d) }),
          minHeight: 320,
          fallback: 448,
          actions: (
            <>
              {x.origin === "sample" && <SampleBadge />}
              {perms.can("gas.data.import") && <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>{t("delete")}</Button>}
            </>
          ),
          footer: (
            <>
              <KeyValuePairs columns={4} items={[
                { label: t("plumeSpeed"), value: `${num(x.plume_speed_ms, 1)} m/s` },
                { label: t("plumeTo"), value: bearingText(x.plume_direction_deg) },
                { label: t("length"), value: `${num(x.length_km, 1)} km` },
                { label: t("points"), value: String(x.points?.length ?? 0) },
              ]} />
              {x.notes && <p className="mt-2">{x.notes}</p>}
            </>
          ),
          render: (h) => <TraverseChart traverse={x} summit={volcano} height={h} />,
        }]}
      />
      <ConfirmDialog open={confirm} title={t("deleteTraverse")} description={t("deleteTraverseBody")} confirmLabel={t("delete")} busy={del.isPending} error={del.error}
        onCancel={() => setConfirm(false)} onConfirm={() => del.mutate(x.id, { onSuccess: () => { notify({ type: "success", header: t("deleted") }); setConfirm(false); } })} />
    </>
  );
}

function TraverseChart({ traverse, summit, height }: { traverse: Traverse; summit: { lon: number; lat: number; name: string }; height: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  return <div ref={ref}><TraversePath traverse={traverse} summit={summit} width={Math.max(300, w || 600)} height={height} /></div>;
}
