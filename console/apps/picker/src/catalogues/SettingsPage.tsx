/** What a catalogue's owners set: one card a topic. */
import { useEffect, useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import { Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, Loading, MultiSelect, Select, Textarea, Toggle } from "@openkaldera/ui";
import { AUTOMATIC_TASKS, catalogueInput, DEFAULT_TOLERANCE, MAIN, settingsInput, sourceInput, useUpdateCatalogue, useVolcanoes, type Catalogue, type CatalogueInput } from "../api";
import { pickerMessages } from "../messages";
import { ArchiveDialog } from "./ArchiveDialog";
import { CatalogueRoute } from "./CatalogueFrame";
import { parseTolerance, toleranceForm } from "./matchData";
import { fdsnwsOk, SourceFields, ToleranceFields } from "./SourceFields";

export function SettingsPage() {
  const t = useT(pickerMessages);
  return (
    <CatalogueRoute section="settings">
      {(c, rights) =>
        rights.pending ? (
          <Loading label={t("loading")} />
        ) : c.id === MAIN || !rights.manage ? (
          <Card>
            <EmptyState headingLevel={2} title={t("settingsNone")} description={t(c.id === MAIN ? "mainIsOfficial" : "ownersOnly")} />
          </Card>
        ) : (
          <div className="flex max-w-4xl flex-col gap-[var(--d-gap)]">
            <Details c={c} />
            {c.kind === "external" ? <SourceSettings c={c} canEdit={!c.archived_at} /> : <Automatic c={c} />}
            {!c.archived_at && <Archive c={c} />}
          </div>
        )
      }
    </CatalogueRoute>
  );
}

function Archive({ c }: { c: Catalogue }) {
  const t = useT(pickerMessages);
  const [asking, setAsking] = useState(false);
  return (
    <Card>
      <CardHeader title={t("archiveCard")} description={t("archiveBody")} actions={<Button variant="danger" onClick={() => setAsking(true)}>{t("archive")}</Button>} />
      <ArchiveDialog c={c} open={asking} onClose={() => setAsking(false)} />
    </Card>
  );
}

function Details({ c }: { c: Catalogue }) {
  const t = useT(pickerMessages);
  const volcanoes = useVolcanoes();
  const update = useUpdateCatalogue(c.id);
  const [form, setForm] = useState<CatalogueInput>(() => catalogueInput(c));
  useEffect(() => setForm(catalogueInput(c)), [c]);
  return (
    <Card>
      <CardHeader title={t("detailsTitle")} />
      <form
        className="grid gap-[var(--d-gap)] p-[min(1rem,var(--d-pad))] sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate({ ...form, settings: settingsInput(c) });
        }}
      >
        <Field label={t("catalogueName")}>
          <Input value={form.display_name} required maxLength={200} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
        </Field>
        <Field label={t("visibility")}>
          <Select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value as CatalogueInput["visibility"] })} options={(["members", "platform"] as const).map((v) => ({ value: v, label: t(`visibility_${v}`) }))} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("catalogueVolcanoes")}>
            <MultiSelect label={t("catalogueVolcanoes")} options={(volcanoes.data ?? []).map((v) => ({ value: v.id, label: v.display_name }))} value={form.volcanoes} onChange={(ids) => setForm({ ...form, volcanoes: ids })} empty={t("allVolcanoes")} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={t("catalogueDescription")}>
            <Textarea value={form.description} maxLength={4000} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </div>
        <div className="flex items-center justify-end gap-[var(--d-gap-s)] sm:col-span-2">
          {update.isError && <ErrorState error={update.error} />}
          {update.isSuccess && <span role="status" className="text-sm text-ok">{t("saved")}</span>}
          <Button type="submit" loading={update.isPending}>{t("saveChanges")}</Button>
        </div>
      </form>
    </Card>
  );
}

function Automatic({ c }: { c: Catalogue }) {
  const t = useT(pickerMessages);
  const update = useUpdateCatalogue(c.id);
  const on = new Set(c.settings.automatic);
  return (
    <Card>
      <CardHeader title={t("settingsTitle")} description={t("settingsDescription")} />
      <div className="flex flex-col gap-[var(--d-gap-s)] p-[min(1rem,var(--d-pad))]">
        {AUTOMATIC_TASKS.map((task) => (
          <Toggle
            key={task}
            checked={on.has(task)}
            disabled={update.isPending}
            onChange={(v) => {
              const next = AUTOMATIC_TASKS.filter((x) => (x === task ? v : on.has(x)));
              update.mutate({ ...catalogueInput(c), settings: { automatic: next } });
            }}
          >
            {t(`automatic_${task}`)}
          </Toggle>
        ))}
        {update.isError && <ErrorState error={update.error} />}
      </div>
    </Card>
  );
}

function SourceSettings({ c, canEdit }: { c: Catalogue; canEdit: boolean }) {
  const t = useT(pickerMessages);
  const update = useUpdateCatalogue(c.id);
  const initial = () => ({ source: c.settings.source ?? { agency: "", fdsnws: "", description: "" }, tolerance: toleranceForm(c.settings.match ?? DEFAULT_TOLERANCE) });
  const [form, setForm] = useState(initial);
  useEffect(() => setForm(initial()), [c]); // eslint-disable-line react-hooks/exhaustive-deps
  const match = parseTolerance(form.tolerance);
  const ok = !!form.source.agency.trim() && fdsnwsOk(form.source.fdsnws) && !!match;
  return (
    <Card>
      <CardHeader title={t("extSourceTitle")} description={t("extSourceDescriptionCard")} />
      <form
        className="grid gap-[var(--d-gap)] p-[min(1rem,var(--d-pad))] sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (match) update.mutate({ ...catalogueInput(c), settings: { automatic: [], source: sourceInput(form.source), match } });
        }}
      >
        <SourceFields value={form.source} disabled={!canEdit} onChange={(source) => setForm((f) => ({ ...f, source }))} />
        <div className="sm:col-span-2">
          <ToleranceFields value={form.tolerance} disabled={!canEdit} onChange={(tolerance) => setForm((f) => ({ ...f, tolerance }))} />
        </div>
        {canEdit ? (
          <div className="flex items-center justify-end gap-[var(--d-gap-s)] sm:col-span-2">
            {update.isError && <ErrorState error={update.error} />}
            {update.isSuccess && <span role="status" className="text-sm text-ok">{t("saved")}</span>}
            <Button type="submit" loading={update.isPending} disabled={!ok}>{t("saveChanges")}</Button>
          </div>
        ) : (
          <p className="text-xs text-fg-muted sm:col-span-2">{t("ownersOnly")}</p>
        )}
      </form>
    </Card>
  );
}
