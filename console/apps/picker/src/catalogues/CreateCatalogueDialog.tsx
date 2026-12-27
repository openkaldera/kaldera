/** Making a catalogue: what it is for first, since that decides the rest. */
import { useState } from "react";
import clsx from "clsx";
import { useNavigate } from "react-router";
import { useT } from "@openkaldera/app-sdk";
import { Button, Dialog, ErrorState, Field, Input, MultiSelect, Select, Textarea } from "@openkaldera/ui";
import { DEFAULT_TOLERANCE, sourceInput, useCreateCatalogue, type CatalogueInput, type ExternalSource, type Volcano } from "../api";
import { pickerMessages } from "../messages";
import { KIND_ICON } from "./CatalogueSwitcher";
import { parseTolerance, toleranceForm } from "./matchData";
import { fdsnwsOk, SourceFields, ToleranceFields } from "./SourceFields";
import { useAppBase } from "./useCurrentCatalogue";

const KINDS = ["training", "research", "external"] as const;

export function CreateCatalogueDialog({ open, onClose, volcanoes }: { open: boolean; onClose: () => void; volcanoes: Volcano[] }) {
  const t = useT(pickerMessages);
  const navigate = useNavigate();
  const base = useAppBase();
  const create = useCreateCatalogue();
  const empty: CatalogueInput = { id: "", display_name: "", kind: "training", volcanoes: [], description: "", visibility: "members", settings: { automatic: [] } };
  const [form, setForm] = useState<CatalogueInput>(empty);
  const emptySource: ExternalSource = { agency: "", fdsnws: "", description: "" };
  const [source, setSource] = useState(emptySource);
  const [tolerance, setTolerance] = useState(() => toleranceForm(DEFAULT_TOLERANCE));
  const external = form.kind === "external";
  const match = parseTolerance(tolerance);
  const externalOk = !external || (!!source.agency.trim() && fdsnwsOk(source.fdsnws) && !!match);
  const close = () => {
    setForm(empty);
    setSource(emptySource);
    setTolerance(toleranceForm(DEFAULT_TOLERANCE));
    create.reset();
    onClose();
  };
  const idOk = !form.id || /^[a-z0-9][a-z0-9-]{0,62}$/.test(form.id);
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("createCatalogueTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>{t("cancel")}</Button>
          <Button
            variant="primary"
            form="create-catalogue"
            type="submit"
            loading={create.isPending}
            disabled={!form.display_name.trim() || !idOk || !externalOk}
          >
            {t("create")}
          </Button>
        </>
      }
    >
      <form
        id="create-catalogue"
        className="grid gap-[var(--d-gap)] sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const settings = external && match ? { automatic: [], source: sourceInput(source), match } : form.settings;
          create.mutate({ ...form, id: form.id || undefined, display_name: form.display_name.trim(), settings }, { onSuccess: (c) => { close(); navigate(`${base}/catalogues/${encodeURIComponent(c.id)}`); } });
        }}
      >
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-xs font-medium text-fg">{t("catalogueKind")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {KINDS.map((k) => {
              const Icon = KIND_ICON[k];
              const on = form.kind === k;
              return (
                <label key={k} className={clsx("flex cursor-pointer flex-col gap-1 rounded-lg p-3 has-focus-visible:outline-2 has-focus-visible:outline-accent", on ? "bg-accent-soft" : "bg-surface-2 hover:bg-tonal-hover")}>
                  <span className={clsx("flex items-center gap-2 text-sm font-semibold", on ? "text-accent" : "text-fg")}>
                    <Icon aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1">{t(`kind_${k}`)}</span>
                    <input type="radio" name="catalogue-kind" value={k} checked={on} onChange={() => setForm({ ...form, kind: k })} className="size-4 accent-accent" />
                  </span>
                  <span className="text-xs text-fg-muted">{t(`kindWhat_${k}`)}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <Field label={t("catalogueName")}>
          <Input value={form.display_name} required maxLength={200} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
        </Field>
        <Field label={t("catalogueId")} hint={t("catalogueIdHint")} error={idOk ? null : t("catalogueIdHint")}>
          <Input value={form.id} maxLength={63} onChange={(e) => setForm({ ...form, id: e.target.value.toLowerCase() })} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("visibility")}>
            <Select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value as CatalogueInput["visibility"] })} options={(["members", "platform"] as const).map((v) => ({ value: v, label: t(`visibility_${v}`) }))} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={t("catalogueVolcanoes")}>
            <MultiSelect label={t("catalogueVolcanoes")} options={volcanoes.map((v) => ({ value: v.id, label: v.display_name }))} value={form.volcanoes} onChange={(ids) => setForm({ ...form, volcanoes: ids })} empty={t("allVolcanoes")} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={t("catalogueDescription")}>
            <Textarea value={form.description} maxLength={4000} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </div>
        {external && (
          <fieldset className="grid gap-[var(--d-gap)] rounded-lg bg-surface-2 p-[min(0.75rem,var(--d-pad))] sm:col-span-2 sm:grid-cols-2">
            <legend className="float-start text-xs font-semibold text-fg sm:col-span-2">{t("extSourceTitle")}</legend>
            <p className="text-xs text-fg-muted sm:col-span-2">{t("extCreateNote")}</p>
            <SourceFields value={source} onChange={setSource} />
            <div className="sm:col-span-2">
              <ToleranceFields value={tolerance} onChange={setTolerance} />
            </div>
          </fieldset>
        )}
        {create.isError && <div className="sm:col-span-2"><ErrorState error={create.error} /></div>}
      </form>
    </Dialog>
  );
}
