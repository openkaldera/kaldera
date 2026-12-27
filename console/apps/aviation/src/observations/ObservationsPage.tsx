import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Plus, Trash2 } from "lucide-react";
import { useNotify } from "@openkaldera/app-sdk";
import { useChosenVolcano, VolcanoMissing } from "@openkaldera/registry";
import { Button, ConfirmDialog, Container, DataTable, ErrorState, IconButton, Loading, PageHeader, Select, useNow, type Column } from "@openkaldera/ui";
import { useDeleteObservation, useNotices, useObservations } from "../api/hooks";
import { useRegistryVolcanoes, useRsam, useSeismicRate } from "../api/platform";
import type { Observation } from "../api/schemas";
import { usePerms } from "../shared/perms";
import { fmt, useAT } from "../text";
import { ActivityChart } from "./ActivityChart";
import { ObservationDialog, Thumb } from "./ObservationDialog";

const H = 3_600_000;
const RANGES = [{ id: "24h", ms: 24 * H, bin: "hour" }, { id: "3d", ms: 72 * H, bin: "hour" }, { id: "7d", ms: 168 * H, bin: "hour" }, { id: "30d", ms: 720 * H, bin: "day" }, { id: "90d", ms: 2160 * H, bin: "day" }] as const;

export function ObservationsPage() {
  const t = useAT();
  const perms = usePerms();
  const notify = useNotify();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const vols = useRegistryVolcanoes();
  const { volcano: v, missing } = useChosenVolcano(vols.data);
  const volcano = v?.id ?? "";
  const range = RANGES.find((r) => r.id === params.get("range")) ?? RANGES[2];
  const end = Math.ceil(now / H) * H;
  const start = end - range.ms;
  const obs = useObservations({ volcano, from: new Date(start).toISOString(), to: new Date(end).toISOString() });
  const rate = useSeismicRate(volcano || null, start, end, range.bin);
  const stations = useMemo(() => vols.stations.filter((s) => s.monitors.includes(volcano)).map((s) => s.code ?? "").filter(Boolean), [vols.stations, volcano]);
  const rsam = useRsam(stations, start, end);
  const notices = useNotices({ volcano });
  const del = useDeleteObservation();
  const [dialog, setDialog] = useState<{ editing: Observation | null } | null>(null);
  const [deleting, setDeleting] = useState<Observation | null>(null);
  const canEdit = perms.can("aviation.observations.update");

  const setParam = (k: string, val: string) => {
    const next = new URLSearchParams(params);
    next.set(k, val);
    setParams(next, { replace: true });
  };

  const columns = useMemo<Column<Observation>[]>(
    () => [
      {
        id: "time",
        header: t("colObserved"),
        sortValue: (o) => Date.parse(o.observed_at),
        cell: (o) =>
          canEdit ? (
            <button type="button" title={t("editObservation")} onClick={() => setDialog({ editing: o })} className="whitespace-nowrap text-start font-medium text-link hover:underline">
              {fmt.dateTime(o.observed_at)}
            </button>
          ) : (
            <span className="whitespace-nowrap">{fmt.dateTime(o.observed_at)}</span>
          ),
      },
      {
        id: "height",
        header: t("colHeightM"),
        align: "right",
        sortValue: (o) => o.height_m ?? -1,
        cell: (o) =>
          o.height_m === null ? (
            <span className="text-fg-muted">{t("obsNoHeight")}</span>
          ) : (
            <span className="whitespace-nowrap">
              {fmt.num(o.height_m)}
              {(o.height_ref !== "amsl" || o.top_obscured) && <span className="block text-xs text-fg-muted">{[o.height_ref !== "amsl" && t(`ref_${o.height_ref}`), o.top_obscured && t("obscuredShort")].filter(Boolean).join(", ")}</span>}
            </span>
          ),
      },
      { id: "dir", header: t("colDirection"), cell: (o) => t(`dir_${o.direction}`) },
      { id: "colour", header: t("colColour"), cell: (o) => t(`colour_${o.colour}`) },
      { id: "source", header: t("colSource"), sortValue: (o) => o.source, cell: (o) => t(`src_${o.source}`) },
      {
        id: "notes",
        header: t("colNotes"),
        cell: (o) => (
          <span className="flex min-w-40 max-w-md flex-col gap-1 text-fg-muted">
            {o.notes && <span className="line-clamp-2">{o.notes}</span>}
            {o.frames.length > 0 && <span className="flex gap-1">{o.frames.slice(0, 2).map((f) => <Thumb key={f.sha256} sid={f.sid} sha={f.sha256} label={t("frameAlt", { station: f.station || f.sid, time: fmt.dateTime(f.start) })} />)}</span>}
          </span>
        ),
      },
      ...(canEdit
        ? [
            {
              id: "actions",
              header: <span className="sr-only">{t("colActions")}</span>,
              cell: (o: Observation) => <IconButton label={`${t("deleteObservation")}, ${fmt.dateTime(o.observed_at)}`} icon={Trash2} onClick={() => setDeleting(o)} />,
            },
          ]
        : []),
    ],
    [t, canEdit],
  );

  if (vols.isPending) return <Loading label={t("loading")} />;
  if (vols.isError) return <ErrorState error={vols.error} onRetry={() => vols.refetch()} />;
  if (missing) return <VolcanoMissing volcano={missing} app={t("appName")} headingLevel={1} />;

  return (
    <>
      <PageHeader
        title={t("obsTitle")}
        actions={
          <>
            <Select width="auto" aria-label={t("chartRange")} value={range.id} onChange={(e) => setParam("range", e.target.value)} options={RANGES.map((r) => ({ value: r.id, label: t(`range_${r.id}`) }))} />
            {canEdit && (
              <Button variant="primary" onClick={() => setDialog({ editing: null })} disabled={!volcano}>
                <Plus aria-hidden className="size-4" />
                {t("recordObservation")}
              </Button>
            )}
          </>
        }
      />
      <Container title={t("chartTitle")} className="mb-[var(--d-gap)]">
        {obs.isError ? (
          <ErrorState error={obs.error} onRetry={() => obs.refetch()} />
        ) : (
          <>
            <ActivityChart from={start} to={end} bin={range.bin} observations={obs.data ?? []} rate={rate.data} rsam={rsam.series} notices={notices.data ?? []} summitM={v?.elevation_m ?? null} onPick={canEdit ? (o) => setDialog({ editing: o }) : undefined} />
            {(rate.isError || rsam.error) && <p className="mt-2 text-xs text-fg-muted">{t("chartPartial")}</p>}
          </>
        )}
      </Container>
      <DataTable
        label={t("obsTable")}
        title={t("obsTable")}
        items={obs.data ?? []}
        columns={columns}
        trackBy={(o) => o.id}
        loading={obs.isPending}
        loadingText={t("loading")}
        filterPlaceholder={t("searchObservations")}
        filterValue={(o) => `${o.notes} ${o.source} ${o.direction}`}
        defaultSort={{ columnId: "time", descending: true }}
        empty={<p className="px-5 py-8 text-center text-sm text-fg-muted">{t("noObservations")}</p>}
      />
      {dialog && <ObservationDialog open volcano={volcano} editing={dialog.editing} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={!!deleting}
        title={t("deleteObservationTitle")}
        description={t("deleteObservationBody")}
        confirmLabel={t("deleteObservation")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => (setDeleting(null), del.reset())}
        onConfirm={() =>
          deleting &&
          del.mutate(deleting.id, {
            onSuccess: () => {
              setDeleting(null);
              notify({ type: "success", header: t("obsDeleted") });
            },
          })
        }
      />
    </>
  );
}
