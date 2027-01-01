import { useState } from "react";
import { X } from "lucide-react";
import { formatNumber, useDisplayZone, useNotify } from "@openkaldera/app-sdk";
import { readPlaces, typedNumber } from "@openkaldera/registry";
import { Alert, Button, ConfirmDialog, Dialog, download, ErrorNote, FormField, IconButton, Input, Panel, parseCsv, Textarea, toCsv, Toggle } from "@openkaldera/ui";
import { useSaveSettings, useSaveValidation, type Place, type Settings, type Volcano } from "./api";
import { useAT } from "./messages";
import { HEIGHT } from "./model";
import { validationText, when } from "./texts";

const MODEL = ["diffusion_m2s", "fall_time_s", "eddy_m2s", "lithic_kgm3", "pumice_kgm3", "alpha", "beta", "mass_spread"] as const;
const LIMITS: Record<(typeof MODEL)[number], [number, number]> = {
  diffusion_m2s: [1, 100_000], fall_time_s: [1, 1_000_000], eddy_m2s: [0.001, 10], lithic_kgm3: [500, 4000], pumice_kgm3: [200, 4000], alpha: [0.1, 20], beta: [0.1, 20], mass_spread: [0, 1],
};
const PLACE_COLUMNS = ["name", "lat", "lon", "elevation_m"];
type Form = { levels: string; half: string; members: string; enabled: boolean; days: string; every: string; model: Record<(typeof MODEL)[number], string>; places: Place[] };

const formOf = (s: Settings): Form => ({
  levels: s.levels.join("; "), half: String(s.half_km), members: String(s.members), enabled: s.outlook.enabled, days: String(s.outlook.days), every: String(s.outlook.every_h),
  model: Object.fromEntries(MODEL.map((k) => [k, String(s.model[k])])) as Form["model"], places: s.places,
});

function within(v: string, [low, high]: [number, number], whole = false): number | null {
  const x = typedNumber(v);
  return x === null || x < low || x > high || (whole && !Number.isInteger(x)) ? null : x;
}

function levelsOf(v: string): number[] | null {
  const xs = v.split(/[;\s]+/).filter(Boolean).map(typedNumber);
  return xs.length < 1 || xs.length > 4 || xs.some((x, i) => x === null || x < 0.01 || x > 10_000 || (i > 0 && x <= xs[i - 1]!)) ? null : (xs as number[]);
}

export function SettingsTab({ v, canEdit, canValidate }: { v: Volcano; canEdit: boolean; canValidate: boolean }) {
  const t = useAT();
  const zone = useDisplayZone();
  const notify = useNotify();
  const save = useSaveSettings(v.id);
  const [base, setBase] = useState({ version: v.settings_version, settings: v.settings });
  const [form, setForm] = useState(() => formOf(v.settings));
  const [importing, setImporting] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(base.settings));
  const load = (from: Volcano) => {
    setBase({ version: from.settings_version, settings: from.settings });
    setForm(formOf(from.settings));
  };
  const moved = v.settings_version > base.version;
  if (moved && !dirty) load(v);

  const levels = levelsOf(form.levels);
  const half = within(form.half, [20, 150]);
  const members = within(form.members, [10, 100], true);
  const days = within(form.days, [1, 5], true);
  const every = within(form.every, [1, 24], true);
  const model = Object.fromEntries(MODEL.map((k) => [k, within(form.model[k], LIMITS[k])])) as Record<(typeof MODEL)[number], number | null>;
  const valid = levels && half !== null && members !== null && days !== null && every !== null && MODEL.every((k) => model[k] !== null);
  const range = (low: number, high: number) => t("errRange", { low: formatNumber(low), high: formatNumber(high) });
  const submit = () => {
    if (!valid) return;
    save.mutate(
      { version: base.version, settings: { levels, half_km: half, members, outlook: { enabled: form.enabled, days, every_h: every }, model: model as Settings["model"], places: form.places } },
      { onSuccess: (saved) => { load(saved); notify({ type: "success", header: t("settingsSaved") }); } },
    );
  };
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {moved && dirty && <Alert type="warning" header={t("movedTitle")} action={<Button size="sm" onClick={() => { save.reset(); load(v); }}>{t("reload")}</Button>}>{t("movedBody")}</Alert>}
      <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-2">
        <Panel title={t("runSettings")}>
          <fieldset disabled={!canEdit} className="grid gap-4 px-4 pb-4 pt-2 sm:grid-cols-2">
            <FormField label={t("levelsField")} constraintText={t("levelsHint")} errorText={levels ? null : t("errLevels")}>
              <Input value={form.levels} onChange={(e) => set({ levels: e.target.value })} />
            </FormField>
            <FormField label={t("halfField")} constraintText={t("halfHint")} errorText={half === null ? range(20, 150) : null}>
              <Input inputMode="decimal" value={form.half} onChange={(e) => set({ half: e.target.value })} />
            </FormField>
            <FormField label={t("membersField")} constraintText={t("membersHint")} errorText={members === null ? range(10, 100) : null}>
              <Input inputMode="numeric" value={form.members} onChange={(e) => set({ members: e.target.value })} />
            </FormField>
            <div className="self-center"><Toggle checked={form.enabled} disabled={!canEdit} onChange={(enabled) => set({ enabled })}>{t("outlookField")}</Toggle></div>
            <FormField label={t("daysField")} errorText={days === null ? range(1, 5) : null}>
              <Input inputMode="numeric" value={form.days} onChange={(e) => set({ days: e.target.value })} />
            </FormField>
            <FormField label={t("everyField")} errorText={every === null ? range(1, 24) : null}>
              <Input inputMode="numeric" value={form.every} onChange={(e) => set({ every: e.target.value })} />
            </FormField>
            <details className="sm:col-span-2" open={MODEL.some((k) => model[k] === null) || undefined}>
              <summary className="cursor-pointer text-sm font-semibold text-fg">{t("modelValues")}</summary>
              <p className="mt-1 text-xs text-fg-muted">{t("modelHint")}</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {MODEL.map((k) => (
                  <FormField key={k} label={t(`model_${k}`)} errorText={model[k] === null ? range(...LIMITS[k]) : null}>
                    <Input inputMode="decimal" value={form.model[k]} onChange={(e) => set({ model: { ...form.model, [k]: e.target.value } })} />
                  </FormField>
                ))}
              </div>
            </details>
          </fieldset>
        </Panel>
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          <Panel
            title={t("placesField", { n: form.places.length })}
            actions={<>
              {form.places.length > 0 && <Button size="sm" variant="ghost" onClick={() => download(`${t("filePlaces")}-${v.id}.csv`, toCsv([[...PLACE_COLUMNS], ...form.places.map((p) => [p.name, p.lat, p.lon, p.elevation_m ?? ""])]))}>{t("export")}</Button>}
              {canEdit && <Button size="sm" onClick={() => setImporting(true)}>{t("import")}</Button>}
            </>}
          >
            {form.places.length === 0 ? <p className="px-4 pb-4 pt-1 text-sm text-fg-muted">{t("placesEmpty")}</p> : (
              <div role="region" aria-label={t("placesTitle")} tabIndex={0} className="max-h-96 overflow-auto pb-2">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("placesTitle")}</caption>
                  <thead className="sticky top-0 bg-surface text-xs text-fg-muted">
                    <tr>
                      <th scope="col" className="px-4 py-1.5 text-left font-medium">{t("place")}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("lat")}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("lon")}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("elevation")}</th>
                      {canEdit && <td />}
                    </tr>
                  </thead>
                  <tbody>
                    {form.places.map((p) => (
                      <tr key={p.id} className="border-t border-line tabular-nums">
                        <th scope="row" className="px-4 py-1 text-left font-medium">{p.name}</th>
                        <td className="px-2 py-1 text-right">{p.lat.toFixed(4)}</td>
                        <td className="px-2 py-1 text-right">{p.lon.toFixed(4)}</td>
                        <td className="px-2 py-1 text-right">{p.elevation_m ?? t("fromMap")}</td>
                        {canEdit && <td className="py-1 pe-2 text-right"><IconButton icon={X} label={t("removePlace", { name: p.name })} onClick={() => set({ places: form.places.filter((x) => x.id !== p.id) })} /></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Validation v={v} canValidate={canValidate} />
        </div>
      </div>
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap items-center gap-3">
        {canEdit && <Button variant="primary" loading={save.isPending} disabled={!dirty || !valid} onClick={submit}>{t("save")}</Button>}
        {canEdit && dirty && <Button variant="ghost" onClick={() => { save.reset(); load(v); }}>{t("discard")}</Button>}
        <p className="text-xs text-fg-muted">{v.settings_updated_at ? t("changedBy", { who: v.settings_updated_by, when: when(v.settings_updated_at, zone) }) : t("defaults")}{!canEdit && ` ${t("readOnly")}`}</p>
      </div>
      {importing && <ImportDialog existing={form.places} onClose={() => setImporting(false)} onDone={(places) => { set({ places }); setImporting(false); }} />}
    </div>
  );
}

function ImportDialog({ existing, onClose, onDone }: { existing: Place[]; onClose: () => void; onDone: (p: Place[]) => void }) {
  const t = useAT();
  const [text, setText] = useState("");
  const read = text.trim() ? readPlaces(parseCsv(text), existing, HEIGHT) : null;
  const many = (read?.places.length ?? 0) > 500;
  return (
    <Dialog
      open title={t("importTitle")} description={t("importBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" disabled={!read || read.places.length === 0 || read.bad.length > 0 || many} onClick={() => read && onDone(read.places.map(({ more, ...p }) => ({ ...p, elevation_m: more })))}>{t("useList")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <FormField label={t("importFile")}>
          <Input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(setText); }} />
        </FormField>
        <FormField label={t("importPaste")} stretch>
          <Textarea className="font-mono text-xs" rows={8} value={text} placeholder={PLACE_COLUMNS.join(",")} onChange={(e) => setText(e.target.value)} />
        </FormField>
        <p role="status" className="text-sm text-fg-muted">
          {!text.trim() ? "" : !read ? t("importHeader") : many ? t("importMany") : read.bad.length ? t("importBad", { lines: read.bad.slice(0, 10).join(", ") }) : t("importReady", { n: read.places.length, was: existing.length })}
        </p>
      </div>
    </Dialog>
  );
}

function Validation({ v, canValidate }: { v: Volcano; canValidate: boolean }) {
  const t = useAT();
  const zone = useDisplayZone();
  const notify = useNotify();
  const save = useSaveValidation(v.id);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const next = !v.validation.validated;
  return (
    <Panel title={t("validationTitle")}>
      <div className="flex flex-col items-start gap-2 px-4 pb-4 pt-1 text-sm">
        <p className="font-medium text-fg">{validationText(t, v, zone)}</p>
        {v.validation.note && <p className="whitespace-pre-line break-words text-fg-muted">{v.validation.note}</p>}
        <p className="text-fg-muted">{t("validationHint")}</p>
        {canValidate && <Button size="sm" onClick={() => { save.reset(); setNote(""); setOpen(true); }}>{t(next ? "validate" : "unvalidate")}</Button>}
      </div>
      <ConfirmDialog
        open={open} tone={next ? "primary" : "destructive"} title={t(next ? "validateTitle" : "unvalidateTitle", { volcano: v.display_name })} description={t(next ? "validateBody" : "unvalidateBody")}
        confirmLabel={t(next ? "validate" : "unvalidate")} confirmDisabledReason={note.trim() ? undefined : t("errRequired")} busy={save.isPending} error={save.error} onCancel={() => setOpen(false)}
        onConfirm={() => save.mutate({ validated: next, note: note.trim() }, { onSuccess: () => { notify({ type: "success", header: t("validationSaved") }); setOpen(false); } })}
      >
        <FormField label={t(next ? "validationNote" : "unvalidateNote")} stretch>
          <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </Panel>
  );
}
