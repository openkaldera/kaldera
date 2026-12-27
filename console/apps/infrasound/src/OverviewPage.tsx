import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { clsx } from "clsx";
import { formatDateTime, formatNumber } from "@openkaldera/i18n";
import { useT } from "@openkaldera/app-sdk";
import { useChosenVolcano, VolcanoMissing } from "@openkaldera/registry";
import { Badge, ChartStack, EmptyState, ErrorState, Flashbar, Loading, SegmentedControl, Select, Workspace, type StackedChart } from "@openkaldera/ui";
import { useAlarms, useArrays, useDetections, useWindows, type Alarm, type Detection } from "./api";
import { ArrayGeometry } from "./ArrayGeometry";
import { ArrayMap } from "./ArrayMap";
import { DetectionsTable } from "./DetectionsTable";
import { infrasoundMessages } from "./messages";
import { RANGES, span, windowPoints, type RangeH } from "./model";
import { CorrLegend, PmccPlot } from "./PmccPlot";

/** The arrays of a volcano: where they are, what arrives from where, and what was detected. */
export function OverviewPage() {
  const t = useT(infrasoundMessages);
  const [params, setParams] = useSearchParams();
  const arrays = useArrays();
  const [hours, setHours] = useState<RangeH>(6);
  const [now] = useState(() => Date.now());
  const { from, to } = useMemo(() => span(hours, now), [hours, now]);
  const vols = arrays.data?.volcanoes ?? [];
  const { volcano: chosen, missing } = useChosenVolcano(vols);
  const volcano = chosen?.id ?? null;
  const mine = (arrays.data?.arrays ?? []).filter((a) => a.volcano === volcano);
  const arr = mine.find((a) => a.id === params.get("array")) ?? mine[0] ?? null;
  const windows = useWindows(arr?.id ?? null, from, to);
  const detections = useDetections(volcano, from, to);
  const alarms = useAlarms(volcano);
  const points = useMemo(() => windowPoints(windows.data), [windows.data]);
  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set(k, v);
        return n;
      },
      { replace: true },
    );

  if (arrays.isPending) return <Loading label={t("loading")} />;
  if (arrays.isError)
    return (
      <Workspace title={t("overviewTitle")}>
        <ErrorState error={arrays.error} onRetry={() => arrays.refetch()} />
      </Workspace>
    );
  if (missing)
    return (
      <Workspace title={t("overviewTitle")}>
        <VolcanoMissing volcano={missing} app={t("appName")} />
      </Workspace>
    );
  if (!volcano || !arr)
    return (
      <Workspace title={t("overviewTitle")}>
        <EmptyState title={t("noArrays")} description={t("noArraysHint")} />
      </Workspace>
    );

  const names = new Map((arrays.data?.arrays ?? []).map((a) => [a.id, a.label]));
  const dets = detections.data ?? [];
  const lastExp = mine.map((a) => a.last_detection).filter((d) => d?.kind === "explosion")[0] ?? dets.find((d) => d.kind === "explosion");
  const counts = mine.reduce((s, a) => ({ explosion: s.explosion + a.counts_24h.explosion, degassing: s.degassing + a.counts_24h.degassing }), { explosion: 0, degassing: 0 });
  const shown = dets.filter((d) => d.array_id === arr.id);
  const geo = arr.elements.map((e) => ({ sid: e.sid, x: e.x_m, y: e.y_m }));

  const pmcc: StackedChart = {
    id: "pmcc",
    title: t("pmccTitle"),
    minHeight: 220,
    fallback: 320,
    actions: arr.simulated && <Badge tone="info">{t("simulated")}</Badge>,
    footer: (points.length > 0 || shown.length > 0) && <CorrLegend tolerance={arr.vent && arr.processing.baz_tolerance_deg} kinds={new Set(shown.map((d) => d.kind))} />,
    render: (h) =>
      windows.isError ? (
        <ErrorState error={windows.error} onRetry={() => windows.refetch()} />
      ) : windows.isPending ? (
        <Loading label={t("loading")} />
      ) : points.length === 0 && shown.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("noWindows")}</p>
      ) : (
        <PmccPlot
          points={points}
          from={Date.parse(from)}
          to={Date.parse(to)}
          vent={arr.vent?.azimuth_deg ?? null}
          tolerance={arr.processing.baz_tolerance_deg}
          detections={shown}
          height={h}
        />
      ),
  };

  return (
    <Workspace
      title={t("overviewTitle")}
      controls={
        <>
          {mine.length > 1 && <Select aria-label={t("array")} width="auto" value={arr.id} onChange={(e) => set("array", e.target.value)} options={mine.map((a) => ({ value: a.id, label: a.label }))} />}
          <SegmentedControl
            label={t("range")}
            value={String(hours)}
            onChange={(h) => setHours(Number(h) as RangeH)}
            options={RANGES.map((h) => ({ value: String(h), label: t(`range${h}`) }))}
          />
        </>
      }
      side={{
        label: t("array"),
        storageKey: "infrasound.array",
        children: (
          <div className="flex flex-col gap-[var(--d-gap)]">
            <section>
              <h2 className="mb-[var(--d-gap-s)] text-sm font-semibold text-fg">{t("mapTitle")}</h2>
              <ArrayMap data={{ volcanoes: vols.filter((v) => v.id === volcano), arrays: mine }} detections={dets} selected={arr.id} onSelect={(id) => set("array", id)} />
            </section>
            <section>
              <h2 className="text-sm font-semibold text-fg">{arr.label}</h2>
              <p className="text-xs text-fg-muted">{t("arrayLine", { channel: arr.channel, n: arr.elements.length, aperture: formatNumber(Math.round(arr.aperture_m)) })}</p>
              <p className="mb-[var(--d-gap-s)] text-xs tabular-nums text-fg-muted">{t("processedTo", { time: arr.processed_to ? formatDateTime(arr.processed_to, { timeStyle: "medium" }) : "—" })}</p>
              <ArrayGeometry elements={geo} vent={arr.vent} label={t("geometryLabel", { array: arr.label })} />
              <details className="mt-[var(--d-gap-s)] text-xs">
                <summary className="cursor-pointer text-fg-muted">{t("section_processing")}</summary>
                <dl className="mt-1.5 grid grid-cols-2 gap-x-[var(--d-gap)] gap-y-1">
                  <dt className="text-fg-muted">{t("band")}</dt>
                  <dd className="tabular-nums">{t("bandValue", { lo: formatNumber(arr.processing.band_hz[0]), hi: formatNumber(arr.processing.band_hz[1]) })}</dd>
                  <dt className="text-fg-muted">{t("windowStep")}</dt>
                  <dd className="tabular-nums">{t("windowStepValue", { w: formatNumber(arr.processing.window_s), s: formatNumber(arr.processing.step_s) })}</dd>
                  <dt className="text-fg-muted">{t("velocityRange")}</dt>
                  <dd className="tabular-nums">{t("velocityValue", { lo: formatNumber(arr.processing.velocity_m_s[0]), hi: formatNumber(arr.processing.velocity_m_s[1]) })}</dd>
                  <dt className="text-fg-muted">{t("seismicChannel")}</dt>
                  <dd className="break-all">{arr.seismic ?? "—"}</dd>
                </dl>
              </details>
            </section>
          </div>
        ),
      }}
      bottom={{
        label: t("detectionsTitle"),
        storageKey: "infrasound.detections",
        children: detections.isError ? (
          <ErrorState error={detections.error} onRetry={() => detections.refetch()} />
        ) : dets.length === 0 ? (
          <p className="text-sm text-fg-muted">{t("noDetections")}</p>
        ) : (
          <DetectionsTable rows={dets} arrays={mine.length > 1 ? names : null} resetKey={`${volcano}:${hours}`} />
        ),
      }}
    >
      {(arr.error || arr.missing.length > 0) && (
        <div className="shrink-0 lg:p-2">
          <Flashbar tone="warn" title={t("arrayProblem", { array: arr.label })}>
            {arr.error || t("missingElements", { list: arr.missing.join(", ") })}
          </Flashbar>
        </div>
      )}
      <StatusStrip alarms={alarms.data} failed={alarms.isError} latest={lastExp ?? null} counts={counts} />
      <ChartStack charts={[pmcc]} enlarged={null} onEnlarge={() => undefined} />
    </Workspace>
  );
}

/** The explosion alarms standing now, else that there are none, and the last day's counts. */
function StatusStrip({ alarms, failed, latest, counts }: { alarms: Alarm[] | undefined; failed: boolean; latest: Detection | null; counts: { explosion: number; degassing: number } }) {
  const t = useT(infrasoundMessages);
  const ground = alarms?.some((a) => a.level === "warning") ? "bg-bad-soft" : alarms?.length || failed ? "bg-warn-soft" : "bg-surface";
  return (
    <div className={clsx("flex shrink-0 flex-wrap items-center justify-between gap-x-[var(--d-gap-l)] gap-y-1 px-[min(1rem,var(--d-pad))] py-2 text-sm text-fg max-lg:mb-[var(--d-gap-s)] max-lg:rounded-xl lg:border-b lg:border-line", ground)}>
      <div role="status" className="grid min-w-0 gap-1">
        {alarms?.map((a) => (
          <p key={a.id} className="flex flex-wrap items-center gap-x-2">
            <Badge tone={a.level === "warning" ? "bad" : "warn"}>{t(`level_${a.level}`)}</Badge>
            <span>{t("alarmLine", { detail: a.detail })}</span>
          </p>
        ))}
        {failed && <p>{t("alarmUnknown")}</p>}
        {!failed && alarms?.length === 0 && (
          <p>
            {t("alarmNone")}{" "}
            {latest && (
              <span className="tabular-nums text-fg-muted">
                {t("latestExplosion", { pa: formatNumber(latest.reduced_pa, { maximumFractionDigits: 1 }), time: formatDateTime(latest.onset, { dateStyle: "short", timeStyle: "short" }) })}
              </span>
            )}
          </p>
        )}
      </div>
      <p className="text-fg-muted">{t("counts24h", counts)}</p>
    </div>
  );
}
