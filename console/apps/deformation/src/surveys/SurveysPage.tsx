/**
 * Are the EDM lines shortening? Each line from its benchmark at a post to a reflector on the summit, its rate over
 * the window, and its measurements by campaign, including the field readings the service takes from the registry.
 */
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { displayZone, useInputZone, useNotify, zoneLabel, zoneName } from "@openkaldera/app-sdk";
import { Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, GeoMap, IconButton, Input, ListFilter, Loading, Pager, Table, Td, textMatches, Th, usePaged, type MapLink, type MapPoint } from "@openkaldera/ui";
import { useAddMeasurement, useDeleteMeasurement, useEdmLines, useEdmMeasurements } from "../api/client";
import type { EdmLine, EdmMeasurement } from "../api/schemas";
import { dayTime, plain, signed } from "../shared/format";
import { DfmPage, ExportMenu, RangeControl, useDfmPermissions, useDT } from "../shared/frame";
import { FormDialog } from "../shared/FormDialog";
import { downloadCsv } from "../shared/csv";
import { TimePanels } from "../shared/TimePanels";
import { useWorkspace } from "../shared/useWorkspace";

export function SurveysPage() {
  const t = useDT();
  const ws = useWorkspace();
  const canRecord = useDfmPermissions().can("deformation.surveys.record");
  const lines = useEdmLines(ws.win);
  const list = lines.data?.lines ?? [];
  const line = list.find((l) => l.id === ws.params.get("line")) ?? list[0] ?? null;
  const meas = useEdmMeasurements(line?.id ?? null, ws.win);
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState(false);
  const [deleting, setDeleting] = useState<EdmMeasurement | null>(null);
  const del = useDeleteMeasurement();
  const notify = useNotify();
  const start = Date.parse(ws.range.from);
  const end = Date.parse(ws.range.to);

  const tableRows = useMemo(() => [...(meas.data ?? [])].reverse(), [meas.data]);
  const { rows, pager } = usePaged(tableRows, line?.id ?? "");

  const base = meas.data?.[0]?.distance_m ?? null;
  const panels = base === null ? [] : [
    {
      id: "d",
      label: t("lengthChange"),
      unit: t("unitMm"),
      series: [
        { id: "svc", label: t("edmService"), color: "var(--dfm-s1)", t: meas.data!.map((m) => Date.parse(m.measured_at)), y: meas.data!.map((m) => (m.distance_m - base) * 1000), sigma: meas.data!.map((m) => m.sigma_mm) },
      ],
    },
  ];

  const actions = (
    <>
      <ExportMenu
        items={[
          { label: t("exportLinesCsv"), disabled: !list.length, run: () => downloadCsv("edm-lines.csv", [["line", "title", "benchmark", "reflector", "length_m", "change_mm", "rate_mm_per_day", "measurements", "last_measured_at"], ...list.map((l) => [l.id, l.title, l.benchmark.name, l.reflector.name, l.length_m, l.change_mm, l.rate_mm_per_day, l.measurements, l.last_measured_at])]) },
          { label: t("exportSeriesCsv"), disabled: !meas.data, run: () => meas.data && downloadCsv(`edm-${line?.id}.csv`, [["measured_at", "line", "distance_m", "sigma_mm", "temperature_c", "pressure_hpa", "campaign", "recorded_by", "source"], ...meas.data.map((m) => [m.measured_at, m.line_id, m.distance_m, m.sigma_mm, m.temperature_c, m.pressure_hpa, m.campaign, m.recorded_by, m.source])]) },
        ]}
      />
      {canRecord && line && (
        <Button size="sm" variant="primary" onClick={() => setRecording(true)}>
          <Plus aria-hidden className="size-4" />
          {t("recordMeasurement")}
        </Button>
      )}
    </>
  );

  return (
    <DfmPage title={t("surveysTitle")} controls={<RangeControl />} actions={actions}>
      {lines.isPending ? (
        <Loading label={t("loading")} />
      ) : lines.isError ? (
        <ErrorState error={lines.error} onRetry={() => lines.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title={t("noLines")} description={t("noLinesHint")} />
      ) : (
        <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="flex min-w-0 flex-col gap-[var(--d-gap-l)]">
            <Card>
              <CardHeader title={t("linesTitle")} actions={<ListFilter count={list.length} value={query} onChange={setQuery} className="w-36" />} />
              <ul className="max-h-[50dvh] overflow-y-auto pb-2">
                {list.filter((l) => textMatches(query, `${l.title} ${l.benchmark.name} ${l.reflector.name}`)).map((l) => (
                  <li key={l.id}>
                    <button type="button" aria-pressed={line?.id === l.id} onClick={() => ws.set({ line: l.id })} className={`flex w-full items-center justify-between gap-[var(--d-gap)] px-[min(1rem,var(--d-pad))] py-2 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${line?.id === l.id ? "bg-accent-soft" : "hover:bg-surface-2"}`}>
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-medium text-fg">{l.title}</span>
                        <span className="block text-xs text-fg-muted">{t("lineMeta", { length: plain(l.length_m / 1000, 3), count: l.measurements })}</span>
                      </span>
                      <LineRate rate={l.rate_mm_per_day} />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <CardHeader title={t("linesMapTitle")} />
              <div className="px-[min(1rem,var(--d-pad))] pb-[min(1rem,var(--d-pad))]">
                <LinesMap lines={list} selected={line?.id ?? null} onSelect={(id) => ws.set({ line: id })} />
              </div>
            </Card>
          </div>
          {line && (
            <Card>
              <CardHeader title={line.title} description={meas.data?.some((m) => m.source === "simulation") ? t("edmSimulated") : undefined} />
              <div className="px-[min(1rem,var(--d-pad))] pb-[min(1rem,var(--d-pad))]">
                {meas.isError ? (
                  <ErrorState error={meas.error} onRetry={() => meas.refetch()} />
                ) : !meas.data ? (
                  <Loading label={t("loading")} />
                ) : meas.data.length === 0 ? (
                  <EmptyState title={t("noMeasurements")} description={line.last_measured_at ? t("lineLast", { date: dayTime(line.last_measured_at), zone: zoneLabel(displayZone(), Date.parse(line.last_measured_at)) }) : t("noMeasurementsHint")} />
                ) : (
                  <TimePanels title={t("lineChartTitle", { line: line.title })} panels={panels} start={start} end={end} onZoom={ws.setSpan} panelHeight={300} />
                )}
              </div>
              {rows.length > 0 && (
                <>
                  <Table label={t("lineMeasurements", { line: line.title })}>
                    <thead>
                      <tr>
                        <Th>{t("colMeasured", { zone: zoneName(displayZone()) })}</Th>
                        <Th align="right">{t("colDistance")}</Th>
                        <Th align="right">{t("colSigma")}</Th>
                        <Th>{t("colCampaign")}</Th>
                        <Th>{t("colConditions")}</Th>
                        {canRecord && <Th><span className="sr-only">{t("colActions")}</span></Th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((m) => (
                        <tr key={m.id}>
                          <Td className="whitespace-nowrap">{dayTime(m.measured_at)}</Td>
                          <Td align="right">{plain(m.distance_m, 4)}</Td>
                          <Td align="right">{plain(m.sigma_mm)}</Td>
                          <Td>
                            {m.campaign}
                            {m.source === "registry" && <span className="block text-xs text-fg-muted">{t("edmRegistry")}</span>}
                          </Td>
                          <Td><span className="text-fg-muted">{m.temperature_c !== null ? t("conditions", { temp: plain(m.temperature_c), pressure: plain(m.pressure_hpa ?? 0, 0) }) : "—"}</span></Td>
                          {canRecord && (
                            <Td align="right">
                              <IconButton icon={Trash2} label={t("deleteMeasurement", { date: dayTime(m.measured_at) })} onClick={() => setDeleting(m)} />
                            </Td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                  {tableRows.length > 25 && <Pager {...pager} noun={t("measurementsNoun")} />}
                </>
              )}
            </Card>
          )}
        </div>
      )}
      {recording && line && <RecordDialog line={line} onClose={() => setRecording(false)} />}
      <ConfirmDialog
        open={!!deleting}
        title={t("deleteMeasurementTitle")}
        description={deleting ? t("deleteMeasurementBody", { date: dayTime(deleting.measured_at), distance: plain(deleting.distance_m, 4) }) : undefined}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting && line &&
          del.mutate({ line: line.id, id: deleting.id }, { onSuccess: () => { setDeleting(null); notify({ type: "success", header: t("measurementDeleted") }); } })
        }
      />
    </DfmPage>
  );
}

function LineRate({ rate }: { rate: number | null }) {
  const t = useDT();
  if (rate === null) return <span className="shrink-0 text-xs text-fg-muted">{t("rateUnknown")}</span>;
  return (
    <span className="shrink-0 text-end">
      <span className="block text-sm font-semibold tabular-nums text-fg">{t("ratePerDay", { value: signed(rate, 2) })}</span>
      <span className="block text-xs text-fg-muted">{t(rate < 0 ? "shortening" : "lengthening")}</span>
    </span>
  );
}

function LinesMap({ lines, selected, onSelect }: { lines: EdmLine[]; selected: string | null; onSelect: (id: string) => void }) {
  const t = useDT();
  const points: MapPoint[] = [];
  const links: MapLink[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    if (!seen.has(l.benchmark.site_id)) points.push({ id: l.benchmark.site_id, name: l.benchmark.name, kind: "post", status: "facility", lon: l.benchmark.lon, lat: l.benchmark.lat });
    seen.add(l.benchmark.site_id);
    points.push({ id: `line:${l.id}`, name: l.reflector.name, kind: "station", status: "planned", lon: l.reflector.lon, lat: l.reflector.lat, detail: l.title });
    links.push({ id: l.id, fromId: l.benchmark.site_id, toId: `line:${l.id}`, kind: t("edmLink"), status: l.id === selected ? "ok" : undefined, detail: l.title });
  }
  return (
    <GeoMap label={t("linesMapTitle")} points={points} links={links} hiddenCount={0} selectedId={selected ? `line:${selected}` : null} onSelect={(id) => id.startsWith("line:") && onSelect(id.slice(5))} />
  );
}

function RecordDialog({ line, onClose }: { line: EdmLine; onClose: () => void }) {
  const t = useDT();
  const notify = useNotify();
  const add = useAddMeasurement();
  const zone = useInputZone();
  const [at, setAt] = useState(() => zone.show(Date.now()));
  const [distance, setDistance] = useState("");
  const [sigma, setSigma] = useState("3");
  const [temp, setTemp] = useState("");
  const [pressure, setPressure] = useState("");
  const [campaign, setCampaign] = useState("");
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);
  const d = Number(distance.replace(",", "."));
  const distErr = touched && !(d > 0) ? t("errDistance") : null;
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  const submit = () => {
    setTouched(true);
    if (!(d > 0) || !zone.iso(at)) return;
    add.mutate(
      { line: line.id, body: { measured_at: zone.iso(at), distance_m: d, sigma_mm: Number(sigma.replace(",", ".")) || 3, temperature_c: num(temp), pressure_hpa: num(pressure), campaign: campaign || undefined, notes } },
      { onSuccess: () => { notify({ type: "success", header: t("measurementAdded", { line: line.title }) }); onClose(); } },
    );
  };
  return (
    <FormDialog open title={t("recordMeasurement")} description={t("recordHelp", { line: line.title, length: plain(line.length_m, 3) })} submitLabel={t("record")} pending={add.isPending} error={add.error} onClose={onClose} onSubmit={submit}>
      <div className="grid gap-[var(--d-gap)] sm:grid-cols-2">
        <Field label={t("colMeasured", { zone: zone.name })}>
          <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        </Field>
        <Field label={t("distanceM")} error={distErr} hint={t("distanceHint")}>
          <Input inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} invalid={!!distErr} />
        </Field>
        <Field label={t("sigmaMm")}>
          <Input inputMode="decimal" value={sigma} onChange={(e) => setSigma(e.target.value)} />
        </Field>
        <Field label={t("campaign")} hint={t("campaignHint")}>
          <Input value={campaign} onChange={(e) => setCampaign(e.target.value)} />
        </Field>
        <Field label={t("temperatureC")}>
          <Input inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} />
        </Field>
        <Field label={t("pressureHpa")}>
          <Input inputMode="decimal" value={pressure} onChange={(e) => setPressure(e.target.value)} />
        </Field>
      </div>
      <Field label={t("eventNotes")}>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
