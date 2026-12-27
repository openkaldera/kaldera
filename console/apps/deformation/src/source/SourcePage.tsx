/**
 * Where is the pressure source, how deep, and how fast is it growing? Model runs of the service (a Mogi point
 * source fitted to the velocities of a window): observed against modelled vectors on the map, the parameters with
 * their uncertainties, residuals per station. Analysts run models; a reviewer chooses the one the overview quotes.
 */
import { useState } from "react";
import { Pencil, Play, Star, Trash2 } from "lucide-react";
import { displayZone, inputZone, useNotify, zoneLabel } from "@openkaldera/app-sdk";
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Input, KeyValuePairs, ListFilter, Loading, MultiSelect, Pager, PanelSection, Select, Table, Td, Textarea, textMatches, Th, usePaged } from "@openkaldera/ui";
import { useDeleteModel, useModels, usePatchModel, usePreferModel, useRunModel } from "../api/client";
import { REFERENCE_GLOBAL, type ModelRun } from "../api/schemas";
import { day, dayTime, isoDay, plain, pm, signed, volume } from "../shared/format";
import { DfmWorkspace, ExportMenu, useDfmPermissions, useDT } from "../shared/frame";
import { FormDialog } from "../shared/FormDialog";
import { downloadCsv } from "../shared/csv";
import { useDfmNetwork } from "../shared/useNetwork";
import { useWorkspace } from "../shared/useWorkspace";
import { VectorMap } from "../shared/VectorMap";

export function SourcePage() {
  const t = useDT();
  const ws = useWorkspace();
  const net = useDfmNetwork();
  const perms = useDfmPermissions();
  const models = useModels();
  const notify = useNotify();
  const prefer = usePreferModel();
  const del = useDeleteModel();
  const canRun = perms.can("deformation.models.run");
  const [running, setRunning] = useState(false);
  const [editing, setEditing] = useState<ModelRun | null>(null);
  const [deleting, setDeleting] = useState<ModelRun | null>(null);
  const list = models.data ?? [];
  const run = list.find((m) => m.id === ws.params.get("run")) ?? list.find((m) => m.preferred) ?? list[0] ?? null;

  const actions = (
    <>
      <ExportMenu items={[{ label: t("exportResidualsCsv"), disabled: !run, run: () => run && downloadCsv(`model-${run.id}.csv`, residualRows(run)) }]} />
      {canRun && (
        <Button size="sm" variant="primary" onClick={() => setRunning(true)}>
          <Play aria-hidden className="size-4" />
          {t("runModel")}
        </Button>
      )}
    </>
  );

  return (
    <DfmWorkspace title={t("navModel")} about={{ question: t("modelQuestion"), body: t("modelDescription") }} actions={actions} busy={models.isFetching}>
      {models.isPending || net.isPending ? (
        <Loading label={t("loading")} />
      ) : models.isError ? (
        <ErrorState error={models.error} onRetry={() => models.refetch()} />
      ) : !run || !net.data ? (
        <EmptyState title={t("noModels")} description={t("noModelsHint")} action={canRun ? <Button variant="primary" onClick={() => setRunning(true)}>{t("runModel")}</Button> : undefined} />
      ) : (
        <div className="grid gap-[var(--d-gap)] lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-0">
          <div className="flex min-w-0 flex-col gap-[var(--d-gap)] lg:min-h-0 lg:gap-0 lg:overflow-y-auto lg:bg-surface">
            <Card className="lg:rounded-none">
              <CardHeader title={t("modelMapTitle")} description={t("modelMapHint", { from: day(run.from), to: day(run.to), reference: run.reference })} />
              <div className="px-[min(1rem,var(--d-pad))] pb-[min(1rem,var(--d-pad))]">
                <VectorMap
                  label={t("modelMapTitle")}
                  volcano={net.data.volcano}
                  stations={net.data.stations.filter((s) => run.stations.includes(s.code) || s.code === run.reference)}
                  vectors={run.observed}
                  modelled={run.predicted.map((p) => ({ ...p, se: 0, sn: 0, su: 0 }))}
                  source={{ lon: run.source.lon, lat: run.source.lat, depth_km: run.source.depth_km, label: t("sourceLabel", { depth: plain(run.source.depth_km, 1) }) }}
                />
              </div>
            </Card>
            <Residuals run={run} />
          </div>
          <div className="min-w-0 rounded-xl bg-surface lg:min-h-0 lg:overflow-y-auto lg:rounded-none lg:border-s lg:border-line">
            <Card className="lg:rounded-none">
              <CardHeader
                title={run.title}
                description={t("runBy", { who: run.created_by, date: dayTime(run.created_at), zone: zoneLabel(displayZone(), Date.parse(run.created_at)) })}
                actions={
                  canRun && (
                    <>
                      <IconButton icon={Pencil} label={t("edit")} onClick={() => setEditing(run)} />
                      <IconButton icon={Trash2} label={t("delete")} disabled={run.preferred} disabledReason={run.preferred ? t("cannotDeletePreferred") : undefined} onClick={() => setDeleting(run)} />
                    </>
                  )
                }
              />
              <div className="flex flex-col gap-[var(--d-gap-l)] px-[min(1rem,var(--d-pad))] pb-[var(--d-gap-l)]">
                <div className="flex flex-wrap items-center gap-2">
                  {run.preferred ? (
                    <Badge tone="ok"><Star aria-hidden className="size-3" />{t("preferred")}</Badge>
                  ) : (
                    <Button size="sm" disabled={!perms.can("deformation.models.prefer")} disabledReason={perms.reason("deformation.models.prefer")} loading={prefer.isPending} onClick={() => prefer.mutate(run.id, { onSuccess: () => notify({ type: "success", header: t("preferredSet", { title: run.title }) }) })}>
                      <Star aria-hidden className="size-4" />
                      {t("makePreferred")}
                    </Button>
                  )}
                  {run.fit.variance_reduction <= 0.8 && <Badge tone={run.fit.variance_reduction > 0.5 ? "warn" : "bad"}>{t(run.fit.variance_reduction > 0.5 ? "partialFit" : "poorFit")}</Badge>}
                </div>
                <dl className="flex flex-col gap-[var(--d-gap)]">
                  <Lead label={t("depth")} value={pm(run.source.depth_km, run.source.sigma.depth_km, 2).replace("+", "")} unit={t("unitKm")} />
                  <Lead label={t("volumeRate")} value={`${volume(run.source.dv_m3_per_yr)} ± ${plain(run.source.sigma.dv_m3_per_yr / 1e6, 2)}`} unit={t("unitVolumeRate")} />
                </dl>
                <KeyValuePairs
                  columns={2}
                  items={[
                    { label: t("eastOfSummit"), value: t("kmValue", { value: pm(run.source.east_km, run.source.sigma.east_km, 2) }) },
                    { label: t("northOfSummit"), value: t("kmValue", { value: pm(run.source.north_km, run.source.sigma.north_km, 2) }) },
                    { label: t("motionExplained"), value: t("percent", { value: Math.round(run.fit.variance_reduction * 100) }) },
                    { label: t("chi2"), value: plain(run.fit.chi2r, 2) },
                    { label: t("wrms"), value: t("mmYrValue", { value: plain(run.fit.wrms_mm_yr) }) },
                  ]}
                />
                {run.notes && <p className="whitespace-pre-line break-words text-sm text-fg">{run.notes}</p>}
              </div>
            </Card>
            {list.length > 1 && <Runs list={list} chosen={run.id} onChoose={(id) => ws.set({ run: id })} />}
            <PanelSection title={t("methodTitle")} defaultOpen={false}>
              <p className="text-xs text-fg-muted">{run.method}</p>
            </PanelSection>
          </div>
        </div>
      )}
      {running && net.data && (
        <RunDialog
          stations={net.data.monitoring.map((s) => s.code)}
          references={net.data.stations.map((s) => s.code)}
          defaults={{ from: ws.range.from, to: ws.range.to, reference: ws.reference }}
          onClose={() => setRunning(false)}
          onDone={(m) => ws.set({ run: m.id })}
        />
      )}
      {editing && <EditDialog run={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        title={t("deleteRunTitle")}
        description={deleting ? t("deleteRunBody", { title: deleting.title }) : undefined}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => { notify({ type: "success", header: t("runDeleted", { title: deleting.title }) }); setDeleting(null); ws.set({ run: "" }); } })}
      />
    </DfmWorkspace>
  );
}

function Runs({ list, chosen, onChoose }: { list: ModelRun[]; chosen: string; onChoose: (id: string) => void }) {
  const t = useDT();
  const [query, setQuery] = useState("");
  return (
    <section className="border-t border-line pb-2">
      <CardHeader title={t("runsTitle", { count: list.length })} actions={<ListFilter count={list.length} value={query} onChange={setQuery} className="w-36" />} />
      <ul className="max-h-80 overflow-y-auto">
        {list.filter((m) => textMatches(query, m.title)).map((m) => (
          <li key={m.id}>
            <button type="button" aria-pressed={m.id === chosen} onClick={() => onChoose(m.id)} className={`flex w-full items-center gap-2 px-[min(1rem,var(--d-pad))] py-2 text-start text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${m.id === chosen ? "bg-accent-soft" : "hover:bg-surface-2"}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-fg">{m.title}</span>
                <span className="block text-xs text-fg-muted">{t("runLine", { from: day(m.from), to: day(m.to), depth: plain(m.source.depth_km, 1), volume: volume(m.source.dv_m3_per_yr) })}</span>
              </span>
              {m.preferred && <Star aria-label={t("preferred")} className="size-4 shrink-0 text-ok" />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Observed minus modelled per station, the worst fitted first. */
function Residuals({ run }: { run: ModelRun }) {
  const t = useDT();
  const sorted = [...run.residuals].sort((a, b) => b.normalised - a.normalised);
  const { rows, pager } = usePaged(sorted, run.id);
  return (
    <Card className="lg:rounded-none">
      <CardHeader title={t("residualsTitle")} description={t("residualsHint")} />
      <Table label={t("residualsTitle")}>
        <thead>
          <tr>
            <Th>{t("colStation")}</Th>
            <Th align="right">{t("colEast")}</Th>
            <Th align="right">{t("colNorth")}</Th>
            <Th align="right">{t("colUp")}</Th>
            <Th align="right">{t("colMisfit")}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.station}>
              <Td><span className="font-medium">{r.station}</span></Td>
              <Td align="right">{signed(r.ve)}</Td>
              <Td align="right">{signed(r.vn)}</Td>
              <Td align="right">{signed(r.vu)}</Td>
              <Td align="right">
                <span className="inline-flex items-center gap-2">
                  {r.normalised > 2 && <Badge tone="warn">{t("poorFit")}</Badge>}
                  {plain(r.normalised, 2)}
                </span>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {sorted.length > 25 && <Pager {...pager} noun={t("stationsNoun")} />}
    </Card>
  );
}

function Lead({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-fg-muted">{label}</dt>
      <dd>
        <span className="type-figure text-2xl text-fg">{value}</span>
        <span className="text-sm text-fg-muted"> {unit}</span>
      </dd>
    </div>
  );
}

function residualRows(m: ModelRun): unknown[][] {
  return [
    ["model", "station", "obs_ve", "obs_vn", "obs_vu", "se", "sn", "su", "mod_ve", "mod_vn", "mod_vu", "res_ve", "res_vn", "res_vu", "normalised", "source_lon", "source_lat", "depth_km", "dv_m3_per_yr"],
    ...m.observed.map((o) => {
      const p = m.predicted.find((x) => x.station === o.station);
      const r = m.residuals.find((x) => x.station === o.station);
      return [m.id, o.station, o.ve, o.vn, o.vu, o.se, o.sn, o.su, p?.ve, p?.vn, p?.vu, r?.ve, r?.vn, r?.vu, r?.normalised, m.source.lon, m.source.lat, m.source.depth_km, m.source.dv_m3_per_yr];
    }),
  ];
}

function RunDialog({ stations, references, defaults, onClose, onDone }: { stations: string[]; references: string[]; defaults: { from: string; to: string; reference: string }; onClose: () => void; onDone: (m: ModelRun) => void }) {
  const t = useDT();
  const notify = useNotify();
  const runM = useRunModel();
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState(isoDay(defaults.from));
  const [to, setTo] = useState(isoDay(Date.parse(defaults.to) - 1));
  const [reference, setReference] = useState(defaults.reference);
  const [chosen, setChosen] = useState<string[]>(stations.filter((s) => s !== defaults.reference));
  const [dmin, setDmin] = useState("0.5");
  const [dmax, setDmax] = useState("10");
  const [notes, setNotes] = useState("");
  const tooFew = chosen.filter((s) => s !== reference).length < 3;
  const submit = () => {
    if (tooFew) return;
    runM.mutate(
      { title: title.trim() || undefined, notes, from: `${from}T00:00:00Z`, to: new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString(), reference, stations: chosen.filter((s) => s !== reference), depth_min_km: Number(dmin.replace(",", ".")), depth_max_km: Number(dmax.replace(",", ".")) },
      { onSuccess: (m) => { notify({ type: "success", header: t("runDone", { depth: plain(m.source.depth_km, 1), volume: volume(m.source.dv_m3_per_yr) }) }); onDone(m); onClose(); } },
    );
  };
  return (
    <FormDialog open title={t("runModel")} description={t("runHelp")} submitLabel={t("run")} pending={runM.isPending} error={runM.error ?? (tooFew ? t("errThree") : null)} onClose={onClose} onSubmit={submit}>
      <Field label={t("runTitle")} hint={t("runTitleHint")}>
        <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <div className="grid gap-[var(--d-gap)] sm:grid-cols-3">
        <Field label={inputZone("UTC").label(t("rangeFrom"))}>
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={inputZone("UTC").label(t("rangeTo"))}>
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label={t("reference")}>
          <Select value={reference} options={[...references.map((r) => ({ value: r, label: r })), { value: REFERENCE_GLOBAL, label: t("refGlobal") }]} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-col gap-1.5">
        <span aria-hidden className="text-xs font-medium text-fg">{t("runStations")}</span>
        <MultiSelect label={t("runStations")} options={stations.map((s) => ({ value: s, label: s, disabled: s === reference }))} value={chosen} onChange={setChosen} />
      </div>
      <div className="grid gap-[var(--d-gap)] sm:grid-cols-2">
        <Field label={t("depthMin")}>
          <Input inputMode="decimal" value={dmin} onChange={(e) => setDmin(e.target.value)} />
        </Field>
        <Field label={t("depthMax")}>
          <Input inputMode="decimal" value={dmax} onChange={(e) => setDmax(e.target.value)} />
        </Field>
      </div>
      <Field label={t("eventNotes")}>
        <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function EditDialog({ run, onClose }: { run: ModelRun; onClose: () => void }) {
  const t = useDT();
  const notify = useNotify();
  const patch = usePatchModel();
  const [title, setTitle] = useState(run.title);
  const [notes, setNotes] = useState(run.notes);
  return (
    <FormDialog open title={t("editRun")} submitLabel={t("save")} pending={patch.isPending} error={patch.error} onClose={onClose} onSubmit={() => patch.mutate({ id: run.id, patch: { title, notes } }, { onSuccess: () => { notify({ type: "success", header: t("runSaved") }); onClose(); } })}>
      <Field label={t("runTitle")}>
        <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t("eventNotes")}>
        <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
