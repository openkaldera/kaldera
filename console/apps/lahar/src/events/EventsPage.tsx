import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Images, Plus } from "lucide-react";
import { formatDateTime, useNotify } from "@openkaldera/app-sdk";
import { Badge, Button, ConfirmDialog, DataTable, Drawer, EmptyState, ErrorState, FigureStrip, Loading, Select, type Column } from "@openkaldera/ui";
import { useDeleteLahar, useLahars } from "../api/client";
import { IMPACT_SEVERITIES, type ImpactSeverity, type Lahar } from "../api/schemas";
import { galleryHref, nearestCamera, useCameras } from "../shared/cameras";
import { useWidth } from "../shared/charts";
import { LaharPage, useLaharPermissions, useLT } from "../shared/frame";
import { km, mm, useMinutesText, volume } from "../shared/ui";
import { useLaharData, type LaharData } from "../shared/useLaharData";
import { LaharDialog, type LaharDraft } from "./LaharDialog";

const SEV_TONE = { none: "neutral", minor: "info", moderate: "warn", severe: "bad" } as const;
const SEV_FILL: Record<ImpactSeverity, string> = { none: "var(--c-fg-subtle)", minor: "var(--c-info)", moderate: "var(--c-warn)", severe: "var(--c-bad)" };

const clock = (iso: string) => formatDateTime(iso, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function EventsPage() {
  const t = useLT();
  const q = useLaharData();
  if (!q.noVolcano && !q.error && q.data) return <Events d={q.data} />;
  return (
    <LaharPage title={t("eventsTitle")}>
      {q.noVolcano ? (
        <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.refetch} />
      ) : (
        <Loading label={t("loading")} />
      )}
    </LaharPage>
  );
}

function Events({ d }: { d: LaharData }) {
  const t = useLT();
  const perms = useLaharPermissions();
  const [params, setParams] = useSearchParams();
  const all = useLahars({});
  const seasons = all.data?.seasons ?? [];
  const season = params.get("season") ?? seasons[0] ?? "";
  const riverFilter = params.get("river") ?? "";
  const [dialog, setDialog] = useState<LaharDraft | null>(null);
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    p.delete("record");
    setParams(p, { replace: true });
  };
  const riverIds = new Set(d.rivers.map((r) => r.id));
  const known = (all.data?.lahars ?? []).filter((l) => riverIds.has(l.river_id));
  const list = known.filter((l) => (season === "all" || l.season === season) && (!riverFilter || l.river_id === riverFilter));
  const open = known.find((l) => l.id === params.get("open")) ?? null;

  // From a confirmed detection: the dialog opens prefilled with what the detection and the alarm know.
  const record = params.get("record");
  useEffect(() => {
    if (!record || !perms.can("lahar.lahars.update")) return;
    const e = d.events.find((x) => x.id === record);
    if (!e || e.lahar_id) return;
    const rain = d.overview.rivers.find((r) => r.river_id === e.river_id)?.rain;
    const alarm = d.overview.alarms.find((a) => a.river_id === e.river_id);
    const onset = [...e.stations].sort((a, b) => a.onset.localeCompare(b.onset))[0]?.onset ?? e.detected_at;
    const furthest = Math.max(...e.stations.map((s) => d.detectors.find((x) => x.id === s.detector_id)?.distance_km ?? 0));
    setDialog({
      river_id: e.river_id,
      flow_event_id: e.id,
      started_at: onset,
      detected_at: e.detected_at,
      furthest_km: furthest || null,
      rain: { event_mm: rain?.event_mm ?? null, peak_mm_h: null, antecedent_7d_mm: rain?.antecedent_7d ?? null },
      warnings: (alarm?.warnings ?? []).filter((w) => w.at >= onset).map((w) => ({ at: w.at, summary: w.title, broadcast_id: w.broadcast_id })),
      impact: { severity: "none", kinds: [], summary: "" },
    });
  }, [record, d, perms]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (s: ImpactSeverity) => list.filter((l) => l.impact.severity === s).length;
  const warned = list.filter((l) => l.warnings.length > 0).length;
  const detected = list.filter((l) => l.detected_at).length;

  return (
    <LaharPage
      title={t("eventsTitle")}
      actions={
        <>
          <Select aria-label={t("season")} width="auto" value={season} onChange={(e) => set("season", e.target.value)} options={[...seasons.map((s) => ({ value: s, label: t("seasonLabel", { s }) })), { value: "all", label: t("allSeasons") }]} />
          <Select aria-label={t("river")} width="auto" value={riverFilter} onChange={(e) => set("river", e.target.value)} options={[{ value: "", label: t("allRivers") }, ...d.rivers.map((r) => ({ value: r.id, label: r.display_name }))]} />
          {perms.can("lahar.lahars.update") && d.rivers.length > 0 && (
            <Button variant="primary" onClick={() => setDialog({ river_id: riverFilter || d.rivers[0]!.id, started_at: new Date().toISOString(), impact: { severity: "none", kinds: [], summary: "" } })}>
              <Plus aria-hidden className="size-4" />
              {t("recordLahar")}
            </Button>
          )}
        </>
      }
    >
      {all.error ? (
        <ErrorState error={all.error} onRetry={() => all.refetch()} />
      ) : !all.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <EmptyState title={t("noLahars")} description={t("noLaharsBody")} headingLevel={2} />
      ) : (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <FigureStrip
            label={t("seasonSummary")}
            items={[
              { label: t("tileLahars"), value: list.length, lead: true },
              { label: t("tileSevere"), value: count("severe") + count("moderate"), hint: t("tileSevereHint", { severe: count("severe"), moderate: count("moderate") }), tone: count("severe") ? "bad" : count("moderate") ? "warn" : "neutral" },
              { label: t("tileDetected"), value: `${detected}/${list.length}` },
              { label: t("tileWarned"), value: `${warned}/${list.length}`, tone: warned < list.length ? "warn" : "neutral" },
            ]}
          />
          {season !== "all" && <SeasonStrip d={d} lahars={list} season={season} startMonth={all.data.season_start_month} />}
          <LaharTable d={d} lahars={list} onOpen={(id) => set("open", id)} />
        </div>
      )}
      {open && <LaharDetail key={open.id} d={d} l={open} onClose={() => set("open", "")} onEdit={() => setDialog(open)} />}
      <LaharDialog open={dialog !== null} initial={dialog} rivers={d.rivers} onClose={() => { setDialog(null); if (record) set("record", ""); }} />
    </LaharPage>
  );
}

/** How long before or after the detection the first warning went out. */
function useWarningText() {
  const t = useLT();
  const minutes = useMinutesText();
  return (l: Lahar) => {
    const first = l.warnings[0];
    if (!first) return t("notWarned");
    if (!l.detected_at) return t("warnedAt", { time: clock(first.at) });
    const ms = Date.parse(first.at) - Date.parse(l.detected_at);
    return t(ms >= 0 ? "warnedAfter" : "warnedBefore", { time: minutes(ms) });
  };
}

function LaharTable({ d, lahars, onOpen }: { d: LaharData; lahars: Lahar[]; onOpen: (id: string) => void }) {
  const t = useLT();
  const warning = useWarningText();
  const riverName = (l: Lahar) => d.rivers.find((r) => r.id === l.river_id)?.display_name ?? l.river_id;
  const columns: Column<Lahar>[] = [
    {
      id: "started",
      header: t("startedAt"),
      sortValue: (l) => Date.parse(l.started_at),
      cell: (l) => (
        <button type="button" onClick={() => onOpen(l.id)} className="text-start font-medium text-link hover:underline">
          {formatDateTime(l.started_at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
        </button>
      ),
    },
    { id: "river", header: t("river"), sortValue: riverName, cell: riverName },
    {
      id: "impact",
      header: t("impactSummary"),
      width: "28%",
      sortValue: (l) => IMPACT_SEVERITIES.indexOf(l.impact.severity),
      cell: (l) => (
        <div className="flex min-w-40 flex-col items-start gap-1">
          <Badge tone={SEV_TONE[l.impact.severity]}>{t(`severity_${l.impact.severity}`)}</Badge>
          {l.impact.summary && <span className="line-clamp-2 text-xs text-fg-muted">{l.impact.summary}</span>}
        </div>
      ),
    },
    { id: "storm", header: t("stormMm"), align: "right", sortValue: (l) => l.rain.event_mm ?? -1, cell: (l) => mm(l.rain.event_mm) },
    { id: "peak", header: t("peakMmH"), align: "right", sortValue: (l) => l.rain.peak_mm_h ?? -1, cell: (l) => mm(l.rain.peak_mm_h) },
    { id: "reach", header: t("reachKm"), align: "right", sortValue: (l) => l.furthest_km ?? -1, cell: (l) => km(l.furthest_km) },
    { id: "volume", header: t("volumeM3"), align: "right", sortValue: (l) => l.volume_m3 ?? -1, cell: (l) => volume(l.volume_m3) },
    {
      id: "response",
      header: t("response"),
      cell: (l) => (
        <>
          <div>{l.detected_at ? t("detectedTime", { time: clock(l.detected_at) }) : t("notDetected")}</div>
          <div className="text-xs text-fg-muted">{warning(l)}</div>
        </>
      ),
    },
  ];
  return (
    <DataTable
      items={lahars}
      columns={columns}
      trackBy={(l) => l.id}
      label={t("tileLahars")}
      filterPlaceholder={t("findLahar")}
      filterValue={(l) => [riverName(l), l.impact.summary, l.notes, ...l.impact.kinds.map((k) => t(`impact_${k}`))].join(" ")}
      defaultSort={{ columnId: "started", descending: true }}
    />
  );
}

/** The season month by month, one row per river, each lahar a dot by severity. */
function SeasonStrip({ d, lahars, season, startMonth }: { d: LaharData; lahars: Lahar[]; season: string; startMonth: number }) {
  const t = useLT();
  const [ref, w] = useWidth<HTMLDivElement>();
  const year = Number(season.slice(0, 4));
  const from = Date.UTC(year, startMonth <= 1 ? 0 : startMonth - 1, 1);
  const to = Date.UTC(year + 1, startMonth <= 1 ? 0 : startMonth - 1, 1);
  const rivers = d.rivers.filter((r) => lahars.some((l) => l.river_id === r.id));
  const labelW = Math.min(110, w * 0.25);
  const x = (ms: number) => labelW + ((ms - from) / (to - from)) * (w - labelW - 10);
  const rh = 28;
  const h = rivers.length * rh + 24;
  return (
    <section aria-labelledby="lh-strip" className="min-w-0 rounded-xl bg-surface p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="lh-strip" className="type-heading text-fg">{t("stripTitle", { s: season })}</h2>
        <span className="flex flex-wrap gap-x-3 text-xs text-fg-muted">
          {IMPACT_SEVERITIES.filter((s) => lahars.some((l) => l.impact.severity === s)).map((s) => (
            <span key={s} className="inline-flex items-center gap-1"><span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: SEV_FILL[s] }} />{t(`severity_${s}`)}</span>
          ))}
        </span>
      </div>
      <div ref={ref}>
        {w > 0 && (
          <svg width={w} height={h} role="img" aria-label={t("stripLabel", { n: lahars.length, s: season })} className="block">
            {Array.from({ length: 12 }, (_, i) => Date.UTC(year, (startMonth <= 1 ? 0 : startMonth - 1) + i, 1)).map((m, i) => (
              <g key={m}>
                <line x1={x(m)} x2={x(m)} y1={0} y2={h - 18} stroke="var(--c-line)" />
                {(w > 560 || i % 2 === 0) && <text x={x(m) + 3} y={h - 4} fontSize={12} fill="var(--c-fg-muted)">{formatDateTime(m, { month: "short", timeZone: "UTC" })}</text>}
              </g>
            ))}
            {rivers.map((r, ri) => (
              <g key={r.id}>
                <text x={0} y={ri * rh + 18} fontSize={12} fill="var(--c-fg)">{r.display_name}</text>
                <line x1={labelW} x2={w - 10} y1={ri * rh + 14} y2={ri * rh + 14} stroke="var(--c-line)" strokeDasharray="2 3" />
                {lahars.filter((l) => l.river_id === r.id).map((l) => (
                  <circle key={l.id} cx={x(Date.parse(l.started_at))} cy={ri * rh + 14} r={7} fill={SEV_FILL[l.impact.severity]} stroke="var(--c-surface)" strokeWidth={2}>
                    <title>{`${r.display_name}, ${formatDateTime(l.started_at, { day: "numeric", month: "short" })}: ${t(`severity_${l.impact.severity}`)}`}</title>
                  </circle>
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>
    </section>
  );
}

/** One lahar in full, beside the table. */
function LaharDetail({ d, l, onClose, onEdit }: { d: LaharData; l: Lahar; onClose: () => void; onEdit: () => void }) {
  const t = useLT();
  const perms = useLaharPermissions();
  const notify = useNotify();
  const del = useDeleteLahar();
  const cams = useCameras();
  const warning = useWarningText();
  const [confirm, setConfirm] = useState(false);
  const river = d.rivers.find((r) => r.id === l.river_id);
  const lowest = d.detectors.filter((x) => x.river_id === l.river_id).sort((a, b) => b.distance_km - a.distance_km)[0];
  const cam = l.camera ? { key: l.camera } : lowest ? nearestCamera(cams, lowest) : null;
  const canEdit = perms.can("lahar.lahars.update");
  const facts: [string, string][] = [
    [t("stormMm"), mm(l.rain.event_mm)],
    [t("peakMmH"), mm(l.rain.peak_mm_h)],
    [t("antecedentMm"), mm(l.rain.antecedent_7d_mm)],
    [t("furthestKm"), km(l.furthest_km)],
    [t("volumeM3"), volume(l.volume_m3)],
    ...(l.ended_at ? [[t("endedAt"), formatDateTime(l.ended_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })] as [string, string]] : []),
  ];
  return (
    <>
      <Drawer
        open
        title={t("laharHeading", { river: river?.display_name ?? l.river_id, when: formatDateTime(l.started_at, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) })}
        description={t("seasonLabel", { s: l.season })}
        onClose={onClose}
        footer={
          canEdit ? (
            <>
              <Button variant="danger" onClick={() => setConfirm(true)}>{t("deleteLahar")}</Button>
              <Button onClick={onEdit}>{t("editLahar")}</Button>
            </>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-5 px-5 py-4 text-sm">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={SEV_TONE[l.impact.severity]}>{t(`severity_${l.impact.severity}`)}</Badge>
              {l.impact.kinds.map((k) => <Badge key={k}>{t(`impact_${k}`)}</Badge>)}
            </div>
            {l.impact.summary && <p className="mt-2 text-fg">{l.impact.summary}</p>}
            {l.notes && <p className="mt-1 text-fg-muted">{l.notes}</p>}
          </div>
          <dl className="divide-y divide-line">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 py-2">
                <dt className="text-fg-muted">{label}</dt>
                <dd className="tabular-nums text-fg">{value}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h3 className="font-semibold text-fg">{t("response")}</h3>
            <p className="mt-1 text-fg">
              {!l.detected_at ? t("notDetected") : l.flow_event_id ? <Link to={`/lahar/flow/events/${l.flow_event_id}`} className="text-link hover:underline">{t("detectedTime", { time: clock(l.detected_at) })}</Link> : t("detectedTime", { time: clock(l.detected_at) })}
              <span className="text-fg-muted"> · {warning(l)}</span>
            </p>
            {l.warnings.length > 0 && (
              <ul className="mt-1 flex flex-col gap-1 text-fg-muted">
                {l.warnings.map((w) => (
                  <li key={w.at}>
                    {clock(w.at)} · {w.broadcast_id && perms.can("broadcast.messages.list") ? <Link to={`/broadcast/broadcasts/${encodeURIComponent(w.broadcast_id)}`} className="text-link hover:underline">{w.summary}</Link> : w.summary}
                  </li>
                ))}
              </ul>
            )}
            <Link to={galleryHref(l.started_at, cam?.key)} className="mt-3 inline-flex items-center gap-1 text-link hover:underline">
              <Images aria-hidden className="size-4" />
              {t("photosAround")}
            </Link>
          </section>
        </div>
      </Drawer>
      <ConfirmDialog
        open={confirm}
        title={t("deleteLaharTitle")}
        description={t("deleteLaharBody")}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate(l.id, { onSuccess: () => { setConfirm(false); onClose(); notify({ type: "success", header: t("laharDeleted") }); } })}
      />
    </>
  );
}
