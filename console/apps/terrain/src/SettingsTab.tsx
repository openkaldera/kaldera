import { useState } from "react";
import { X } from "lucide-react";
import { formatNumber, useDisplayZone, useNotify } from "@openkaldera/app-sdk";
import { readPlaces, typedNumber } from "@openkaldera/registry";
import { Alert, Button, ConfirmDialog, Dialog, download, ErrorNote, FormField, IconButton, Input, Panel, parseCsv, Select, Textarea, toCsv } from "@openkaldera/ui";
import { useSaveSettings, useSaveValidation, useSurveys, type Place, type Settings, type Volcano } from "./api";
import { useTT } from "./messages";
import { PEOPLE } from "./model";
import { Pair } from "./Pair";
import { day, validationText, when, whole } from "./texts";

const KINDS = ["pyroclastic", "lahar"] as const;
type Kind = (typeof KINDS)[number];
const COLUMNS = ["name", "lat", "lon", "population"];
const LIMITS = { half: [2, 30], members: [10, 200], terrain: [0, 50], spread: [0, 1], section: [0.005, 1], planimetric: [1, 1000], speed: [0.5, 200], margin: [0, 500], alike: [1, 500] } as const;
type Values = { section: string; planimetric: string; slow: string; fast: string };
type Form = { half: string; members: string; terrain: string; spread: string; pyroclastic: Values; lahar: Values; margin: string; alike: string; reference: string; places: Place[] };

const valuesOf = (v: Settings["flow"][Kind]): Values => ({ section: String(v.section), planimetric: String(v.planimetric), slow: String(v.speed_ms[0]), fast: String(v.speed_ms[1]) });
const formOf = (s: Settings): Form => ({
  half: String(s.flow.half_km), members: String(s.flow.members), terrain: String(s.flow.terrain_error_m), spread: String(s.flow.spread), pyroclastic: valuesOf(s.flow.pyroclastic), lahar: valuesOf(s.flow.lahar),
  margin: String(s.dome.margin_m), alike: String(s.dome.alike_m), reference: s.dome.reference, places: s.places,
});

function within(v: string, [low, high]: readonly [number, number], whole = false): number | null {
  const x = typedNumber(v);
  return x === null || x < low || x > high || (whole && !Number.isInteger(x)) ? null : x;
}

/** The form's numbers; null for each that cannot be used. */
function read(f: Form) {
  const of = (v: Values) => ({ section: within(v.section, LIMITS.section), planimetric: within(v.planimetric, LIMITS.planimetric), slow: within(v.slow, LIMITS.speed), fast: within(v.fast, LIMITS.speed) });
  return { half: within(f.half, LIMITS.half), members: within(f.members, LIMITS.members, true), terrain: within(f.terrain, LIMITS.terrain), spread: within(f.spread, LIMITS.spread), margin: within(f.margin, LIMITS.margin), alike: within(f.alike, LIMITS.alike), pyroclastic: of(f.pyroclastic), lahar: of(f.lahar) };
}
type Read = ReturnType<typeof read>;

const kindOk = (v: Read[Kind]) => v.section !== null && v.planimetric !== null && v.slow !== null && v.fast !== null && v.slow <= v.fast;

function settingsOf(r: Read, f: Form, was: Settings): Settings | null {
  if (r.half === null || r.members === null || r.terrain === null || r.spread === null || r.margin === null || r.alike === null || !KINDS.every((k) => kindOk(r[k]))) return null;
  const kind = (k: Kind) => ({ section: r[k].section!, planimetric: r[k].planimetric!, speed_ms: [r[k].slow!, r[k].fast!] as [number, number] });
  return {
    flow: { half_km: r.half, members: r.members, terrain_error_m: r.terrain, spread: r.spread, pyroclastic: kind("pyroclastic"), lahar: kind("lahar") },
    dome: { ...was.dome, margin_m: r.margin, alike_m: r.alike, reference: f.reference }, places: f.places,
  };
}

export function SettingsTab({ v, canEdit, canValidate }: { v: Volcano; canEdit: boolean; canValidate: boolean }) {
  const t = useTT();
  const zone = useDisplayZone();
  const notify = useNotify();
  const save = useSaveSettings(v.id);
  const dome = (useSurveys(v.id).data?.surveys ?? []).filter((s) => s.kind === "dome" && !s.excluded);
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

  const r = read(form);
  const settings = settingsOf(r, form, base.settings);
  const range = ([low, high]: readonly [number, number]) => t("errRange", { low: formatNumber(low), high: formatNumber(high) });
  const submit = () => settings && save.mutate({ version: base.version, settings }, { onSuccess: (saved) => { load(saved); notify({ type: "success", header: t("settingsSaved") }); } });
  const field = (k: "half" | "members" | "terrain" | "spread" | "margin" | "alike", hint?: string) => (
    <FormField label={t(`set_${k}`)} constraintText={hint} errorText={r[k] === null ? range(LIMITS[k]) : null}>
      <Input inputMode="decimal" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} />
    </FormField>
  );
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {moved && dirty && <Alert type="warning" header={t("movedTitle")} action={<Button size="sm" onClick={() => { save.reset(); load(v); }}>{t("reload")}</Button>}>{t("movedBody")}</Alert>}
      <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          <Panel title={t("flowSettings")}>
            <fieldset disabled={!canEdit} className="grid gap-4 px-4 pb-4 pt-2 sm:grid-cols-2">
              {field("half", t("halfHint"))}
              {field("members", t("membersHint"))}
              {field("terrain", t("terrainHint"))}
              {field("spread", t("spreadOfHint"))}
              <details className="sm:col-span-2" open={KINDS.some((k) => !kindOk(r[k])) || undefined}>
                <summary className="cursor-pointer text-sm font-semibold text-fg">{t("modelValues")}</summary>
                <p className="type-measure mt-1 text-xs text-fg-muted">{t("modelHint")}</p>
                {KINDS.map((k) => {
                  const change = (patch: Partial<Values>) => set({ [k]: { ...form[k], ...patch } });
                  return (
                    <fieldset key={k} className="mt-4 grid gap-4 sm:grid-cols-2">
                      <legend className="mb-2 text-sm font-semibold text-fg">{t(`kind_${k}`)}</legend>
                      <FormField label={t("sectionField")} errorText={r[k].section === null ? range(LIMITS.section) : null}><Input inputMode="decimal" value={form[k].section} onChange={(e) => change({ section: e.target.value })} /></FormField>
                      <FormField label={t("planField")} errorText={r[k].planimetric === null ? range(LIMITS.planimetric) : null}><Input inputMode="decimal" value={form[k].planimetric} onChange={(e) => change({ planimetric: e.target.value })} /></FormField>
                      <div className="sm:col-span-2">
                        <Pair label={t("speedField")} error={r[k].slow === null || r[k].fast === null ? range(LIMITS.speed) : r[k].slow! > r[k].fast! ? t("errOrder") : null} lo={form[k].slow} hi={form[k].fast} onLo={(slow) => change({ slow })} onHi={(fast) => change({ fast })} />
                      </div>
                    </fieldset>
                  );
                })}
              </details>
            </fieldset>
          </Panel>
          <Panel title={t("domeSettings")}>
            <fieldset disabled={!canEdit} className="grid gap-4 px-4 pb-4 pt-2 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FormField label={t("referenceField")} constraintText={t("referenceHint")}>
                  <Select value={form.reference} onChange={(e) => set({ reference: e.target.value })} options={[{ value: "", label: t("referenceOldest") }, ...dome.map((s) => ({ value: s.id, label: `${day(s.surveyed_at, zone)} · ${s.title}` }))]} />
                </FormField>
              </div>
              {field("margin", t("marginHint"))}
              {field("alike", t("alikeHint"))}
            </fieldset>
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          <Panel
            title={t("placesField", { n: form.places.length })}
            actions={<>
              {form.places.length > 0 && <Button size="sm" variant="ghost" onClick={() => download(`${t("filePlaces")}-${v.id}.csv`, toCsv([[...COLUMNS], ...form.places.map((p) => [p.name, p.lat, p.lon, p.population ?? ""])]))}>{t("export")}</Button>}
              {canEdit && <Button size="sm" onClick={() => setImporting(true)}>{t("import")}</Button>}
            </>}
          >
            <p className="px-4 pb-2 text-sm text-fg-muted">{t("placesHint")}</p>
            {form.places.length > 0 && (
              <div role="region" aria-label={t("placesTitle")} tabIndex={0} className="max-h-96 overflow-auto pb-2">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("placesTitle")}</caption>
                  <thead className="sticky top-0 bg-surface text-xs text-fg-muted">
                    <tr>
                      <th scope="col" className="px-4 py-1.5 text-left font-medium">{t("place")}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("lat")}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("lon")}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t("population")}</th>
                      {canEdit && <td />}
                    </tr>
                  </thead>
                  <tbody>
                    {form.places.map((p) => (
                      <tr key={p.id} className="border-t border-line tabular-nums">
                        <th scope="row" className="px-4 py-1 text-left font-medium">{p.name}</th>
                        <td className="px-2 py-1 text-right">{p.lat.toFixed(4)}</td>
                        <td className="px-2 py-1 text-right">{p.lon.toFixed(4)}</td>
                        <td className="px-2 py-1 text-right">{p.population === null ? "—" : whole(p.population)}</td>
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
        {canEdit && <Button variant="primary" loading={save.isPending} disabled={!dirty || !settings} onClick={submit}>{t("save")}</Button>}
        {canEdit && dirty && <Button variant="ghost" onClick={() => { save.reset(); load(v); }}>{t("discard")}</Button>}
        <p className="text-xs text-fg-muted">{v.settings_updated_at ? t("changedBy", { who: v.settings_updated_by, when: when(v.settings_updated_at, zone) }) : t("defaults")}{!canEdit && ` ${t("readOnly")}`}</p>
      </div>
      {importing && <ImportDialog existing={form.places} onClose={() => setImporting(false)} onDone={(places) => { set({ places }); setImporting(false); }} />}
    </div>
  );
}

function ImportDialog({ existing, onClose, onDone }: { existing: Place[]; onClose: () => void; onDone: (p: Place[]) => void }) {
  const t = useTT();
  const [text, setText] = useState("");
  const list = text.trim() ? readPlaces(parseCsv(text), existing, PEOPLE) : null;
  const many = (list?.places.length ?? 0) > 500;
  return (
    <Dialog
      open title={t("importTitle")} description={t("importBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" disabled={!list || list.places.length === 0 || list.bad.length > 0 || many} onClick={() => list && onDone(list.places.map(({ more, ...p }) => ({ ...p, population: more })))}>{t("useList")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <FormField label={t("importFile")}><Input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(setText); }} /></FormField>
        <FormField label={t("importPaste")} stretch><Textarea className="font-mono text-xs" rows={8} value={text} placeholder={COLUMNS.join(",")} onChange={(e) => setText(e.target.value)} /></FormField>
        <p role="status" className="text-sm text-fg-muted">
          {!text.trim() ? "" : !list ? t("importHeader") : many ? t("importMany") : list.bad.length ? t("importBad", { lines: list.bad.slice(0, 10).join(", ") }) : t("importReady", { n: list.places.length, was: existing.length })}
        </p>
      </div>
    </Dialog>
  );
}

function Validation({ v, canValidate }: { v: Volcano; canValidate: boolean }) {
  const t = useTT();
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
        <FormField label={t(next ? "validationNote" : "unvalidateNote")} stretch><Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></FormField>
      </ConfirmDialog>
    </Panel>
  );
}
