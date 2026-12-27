import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Calculator, Save, Trash2, TrendingUp, X } from "lucide-react";
import clsx from "clsx";
import { useNotify } from "@openkaldera/app-sdk";
import { Button, Checkbox, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, FigureButton, FillHeight, IconButton, Input, Loading, MultiSelect, Select, Textarea } from "@openkaldera/ui";
import { useCriteriaInputs, useDeleteFit, useFfmInputs, useFit, useFits, usePreview, useSaveFit, useTiltStations, type FitBody } from "../api/client";
import type { Result, StoredFit, Volcano } from "../api/schemas";
import { DecisionNotice, FcWorkspace, FITS, fromLocalInput, num, RULES_READ, short, shortInZone, toLocalInput, useFcPermissions, useFT, useVolcano, when } from "../shared/frame";
import { kindText } from "../shared/text";
import { METHOD_COLOR } from "../visual/WindowBars";
import { InversePlot, MIN_INVERSE, plotHeight } from "./InversePlot";

const H = 3600_000;

type Form = { kind: string; station: string; types: string[]; start: string; end: string; bin_h: string; linear: boolean; mle: boolean; pFixed: boolean; p: string; fit_start: string; observed_tf: string };

function initialForm(): Form {
  const end = Math.floor(Date.now() / H) * H;
  return { kind: "event_rate", station: "", types: [], start: toLocalInput(new Date(end - 30 * 24 * H).toISOString()), end: toLocalInput(new Date(end).toISOString()), bin_h: "6", linear: true, mle: true, pFixed: false, p: "1", fit_start: "", observed_tf: "" };
}

function bodyOf(volcano: string, f: Form): FitBody {
  const input: FitBody["input"] = { kind: f.kind };
  if (f.station) input.station = f.station;
  if (f.kind === "event_rate" && f.types.length) input.types = f.types;
  return {
    volcano,
    input,
    start: fromLocalInput(f.start) || undefined,
    end: fromLocalInput(f.end) || undefined,
    bin_h: Number(f.bin_h),
    methods: [...(f.linear ? ["linear"] : []), ...(f.mle ? ["mle"] : [])],
    p: f.pFixed ? Number(f.p) : null,
    fit_start: fromLocalInput(f.fit_start) || null,
    observed_tf: fromLocalInput(f.observed_tf) || null,
  };
}

function fitHref(params: URLSearchParams, id: string) {
  const p = new URLSearchParams(params);
  p.set("fit", id);
  return `?${p.toString()}`;
}

export function FfmPage() {
  const t = useFT();
  const { volcano } = useVolcano();
  // Without a volcano the frame says why, so its panes are never drawn empty.
  if (!volcano) return <FcWorkspace title={t("ffmTitle")} side={{ label: t("ffmFormTitle"), children: null }}>{null}</FcWorkspace>;
  return <Ffm key={volcano.id} volcano={volcano} />;
}

function Ffm({ volcano }: { volcano: Volcano }) {
  const t = useFT();
  const notify = useNotify();
  const perms = useFcPermissions();
  const [params, setParams] = useSearchParams();
  const fitId = params.get("fit");
  const stored = useFit(fitId);
  const latest = useFits(volcano.id).data?.[0];
  const [form, setForm] = useState<Form>(initialForm);
  const preview = usePreview();
  const save = useSaveFit();
  const [saving, setSaving] = useState(false);
  const body = bodyOf(volcano.id, form);
  const closeFit = () => {
    const p = new URLSearchParams(params);
    p.delete("fit");
    setParams(p, { replace: true });
  };
  const compute = () => {
    if (fitId) closeFit();
    preview.mutate(body);
  };
  const shown: { result: Result; title: string; stored?: StoredFit } | null = fitId
    ? stored.data
      ? { result: stored.data.result, title: stored.data.label, stored: stored.data }
      : null
    : preview.data
      ? { result: preview.data.result, title: t("previewTitle") }
      : null;
  return (
    <FcWorkspace
      title={t("ffmTitle")}
      side={{
        label: t("ffmFormTitle"),
        storageKey: "forecast.ffm.form",
        children: <FfmForm volcano={volcano} form={form} setForm={setForm} onSubmit={compute} busy={preview.isPending} onSave={() => setSaving(true)} canSave={perms.can(FITS)} canReadInputs={perms.can(RULES_READ)} />,
      }}
      bottom={{ label: t("fitsTitle"), storageKey: "forecast.ffm.fits", children: <FitsList volcano={volcano} /> }}
    >
      <div className="flex min-w-0 flex-col gap-[var(--d-gap)] bg-surface p-[min(1rem,var(--d-pad))] max-lg:rounded-xl lg:grow">
        <DecisionNotice text={shown?.result.label} />
        <div className={clsx("flex flex-wrap items-center justify-between gap-2", !shown && "sr-only")}>
          <h2 className="type-heading text-fg">{shown?.title ?? t("ffmPlotTitle")}</h2>
          {shown?.stored && (
            <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
              <span>{t("storedBy", { who: shown.stored.created_by, when: shortInZone(shown.stored.created_at) })}</span>
              <Button size="sm" variant="ghost" onClick={closeFit}>
                <X aria-hidden className="size-4" />
                {t("closeFit")}
              </Button>
            </span>
          )}
        </div>
        {fitId && stored.error ? (
          <ErrorState error={stored.error} onRetry={() => void stored.refetch()} />
        ) : fitId && !stored.data ? (
          <Loading label={t("loading")} />
        ) : preview.error && !fitId ? (
          <ErrorState error={preview.error} onRetry={compute} />
        ) : preview.isPending ? (
          <Loading label={t("computing")} />
        ) : shown ? (
          <ResultView r={shown.result} stored={shown.stored} />
        ) : (
          <div className="grid grow place-items-center">
            <EmptyState
              icon={TrendingUp}
              title={t("ffmStartTitle")}
              description={t("ffmStartBody")}
              headingLevel={3}
              action={latest && <Link to={fitHref(params, latest.id)} className="text-sm text-link hover:underline">{t("openLatestFit")}</Link>}
            />
          </div>
        )}
      </div>
      <Dialog
        open={saving}
        title={t("saveFitTitle")}
        description={t("saveFitBody")}
        onClose={() => {
          setSaving(false);
          save.reset();
        }}
        footer={
          <>
            <Button onClick={() => setSaving(false)}>{t("cancel")}</Button>
            <Button form="fc-save-fit" type="submit" variant="primary" loading={save.isPending}>
              {t("saveFit")}
            </Button>
          </>
        }
      >
        <SaveFitForm
          onSave={(label, note) =>
            save.mutate(
              { ...body, label, note },
              {
                onSuccess: (f) => {
                  notify({ type: "success", header: t("fitSaved", { label: f.label }) });
                  setSaving(false);
                  const p = new URLSearchParams(params);
                  p.set("fit", f.id);
                  setParams(p, { replace: true });
                },
              },
            )
          }
        />
        {save.error ? (
          <div className="mt-[var(--d-gap-s)]">
            <ErrorState error={save.error} />
          </div>
        ) : null}
      </Dialog>
    </FcWorkspace>
  );
}

function FfmForm({ volcano, form, setForm, onSubmit, busy, onSave, canSave, canReadInputs }: {
  volcano: Volcano;
  form: Form;
  setForm: (f: Form) => void;
  onSubmit: () => void;
  busy: boolean;
  onSave: () => void;
  canSave: boolean;
  canReadInputs: boolean;
}) {
  const t = useFT();
  const listId = useId();
  const kinds = useFfmInputs();
  const ci = useCriteriaInputs(canReadInputs ? volcano.id : null);
  const tilt = useTiltStations(form.kind === "tilt_rate" ? volcano.id : null);
  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  const kind = kinds.data?.kinds.find((k) => k.kind === form.kind);
  const stations = form.kind === "tilt_rate" ? (tilt.data ?? []) : (ci.data?.stations ?? []);
  const methodsOk = form.linear || form.mle;
  const binOk = Number(form.bin_h) >= 0.25 && Number(form.bin_h) <= 48;
  const pOk = !form.pFixed || (Number(form.p) >= 0.5 && Number(form.p) <= 2);
  const stationOk = kind?.station !== "required" || /^[A-Z0-9]{1,8}\.[A-Z0-9-]{1,8}$/.test(form.station);
  const rangeOk = !!form.start && !!form.end && fromLocalInput(form.start) < fromLocalInput(form.end);
  const why = !stationOk ? t("ffmNeedStation") : !rangeOk ? t("ffmRangeBad") : !binOk ? t("ffmBinBad") : !methodsOk ? t("ffmNeedMethod") : !pOk ? t("ffmPBad") : undefined;
  if (kinds.error) return <ErrorState error={kinds.error} onRetry={() => void kinds.refetch()} />;
  return (
    <form
      className="flex flex-col gap-[var(--d-gap-s)]"
      onSubmit={(e) => {
        e.preventDefault();
        if (!why) onSubmit();
      }}
    >
      <div className="grid grid-cols-2 gap-[var(--d-gap-s)]">
        <Field label={t("ffmInput")}>
          <Select
            value={form.kind}
            onChange={(e) => set({ kind: e.target.value, station: "", types: [], bin_h: e.target.value === "tilt_rate" ? "24" : form.bin_h === "24" ? "6" : form.bin_h })}
            options={(kinds.data?.kinds ?? [{ kind: "event_rate", unit: "", counts: true, station: "none" as const }]).map((k) => ({ value: k.kind, label: kindText(t, k.kind) }))}
          />
        </Field>
        {kind && kind.station !== "none" ? (
          <Field label={kind.station === "required" ? t("station") : t("stationOptional")} error={form.station && !stationOk ? t("problem_station") : undefined}>
            {form.kind === "tilt_rate" ? (
              <Select value={form.station} onChange={(e) => set({ station: e.target.value })} options={[{ value: "", label: t("firstStation") }, ...stations.map((s) => ({ value: s, label: s }))]} />
            ) : (
              <Input value={form.station} list={listId} placeholder="NET.STA" className="font-mono" onChange={(e) => set({ station: e.target.value.toUpperCase().trim() })} />
            )}
          </Field>
        ) : (
          <Field label={t("binH")} error={binOk ? undefined : t("ffmBinBad")}>
            <Input type="number" min={0.25} max={48} step="any" value={form.bin_h} onChange={(e) => set({ bin_h: e.target.value })} />
          </Field>
        )}
      </div>
      <datalist id={listId}>
        {stations.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {form.kind === "event_rate" && (ci.data?.event_types.length ?? 0) > 0 && (
        <MultiSelect label={t("eventTypes")} empty={t("eventTypesAll")} options={ci.data!.event_types.map((ty) => ({ value: ty, label: ty }))} value={form.types} onChange={(v) => set({ types: [...v].sort() })} />
      )}
      <div className="grid grid-cols-2 gap-[var(--d-gap-s)]">
        <Field label={t("startUtc")}>
          <Input type="datetime-local" value={form.start} onChange={(e) => set({ start: e.target.value })} />
        </Field>
        <Field label={t("endUtc")}>
          <Input type="datetime-local" value={form.end} onChange={(e) => set({ end: e.target.value })} />
        </Field>
        {kind && kind.station !== "none" && (
          <Field label={t("binH")} error={binOk ? undefined : t("ffmBinBad")}>
            <Input type="number" min={0.25} max={48} step="any" value={form.bin_h} onChange={(e) => set({ bin_h: e.target.value })} />
          </Field>
        )}
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-xs font-medium text-fg">{t("methods")}</legend>
        <Checkbox checked={form.linear} onChange={(v) => set({ linear: v })}>
          {t("method_linear")}
        </Checkbox>
        <Checkbox checked={form.mle} onChange={(v) => set({ mle: v })}>
          {t("method_mle")}
        </Checkbox>
      </fieldset>
      <details>
        <summary className="cursor-pointer rounded text-xs font-medium text-link">{t("moreChoices")}</summary>
        <div className="mt-2 grid grid-cols-2 items-start gap-[var(--d-gap-s)]">
          <Field label={t("fitStartUtc")} hint={t("fitStartHint")}>
            <Input type="datetime-local" value={form.fit_start} onChange={(e) => set({ fit_start: e.target.value })} />
          </Field>
          <Field label={t("observedUtc")} hint={t("observedHint")}>
            <Input type="datetime-local" value={form.observed_tf} onChange={(e) => set({ observed_tf: e.target.value })} />
          </Field>
          {form.mle && (
            <Field label={t("pMode")}>
              <Select value={form.pFixed ? "fixed" : "fit"} onChange={(e) => set({ pFixed: e.target.value === "fixed" })} options={[{ value: "fit", label: t("pFit") }, { value: "fixed", label: t("pFixed") }]} />
            </Field>
          )}
          {form.mle && form.pFixed && (
            <Field label={t("pValue")} error={pOk ? undefined : t("ffmPBad")}>
              <Input type="number" min={0.5} max={2} step={0.05} value={form.p} onChange={(e) => set({ p: e.target.value })} />
            </Field>
          )}
        </div>
      </details>
      <div className="flex flex-wrap gap-2 bg-surface py-2 lg:sticky lg:bottom-0 lg:border-t lg:border-line">
        <Button type="submit" variant="primary" loading={busy} disabled={!!why} disabledReason={why}>
          <Calculator aria-hidden className="size-4" />
          {t("compute")}
        </Button>
        {canSave && (
          <Button onClick={onSave} disabled={!!why} disabledReason={why}>
            <Save aria-hidden className="size-4" />
            {t("saveFit")}
          </Button>
        )}
      </div>
    </form>
  );
}

function ResultView({ r, stored }: { r: Result; stored?: StoredFit }) {
  const t = useFT();
  return (
    <div data-figure-root className="relative flex min-w-0 flex-col gap-[var(--d-gap)] lg:min-h-0 lg:flex-1">
      {r.warnings.length > 0 && (
        <ul className="shrink-0 rounded-lg bg-warn-soft px-3 py-2 text-sm text-fg" aria-label={t("warnings")}>
          {r.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <FitTable r={r} />
      {r.bins ? (
        <div className="relative flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
          <span className="absolute end-0 top-0 z-10">
            <FigureButton title={t("ffmTitle")} />
          </span>
          <FillHeight min={plotHeight(r, MIN_INVERSE)} fallback={plotHeight(r, 300)}>
            {(h) => <InversePlot r={r} height={h} />}
          </FillHeight>
        </div>
      ) : (
        <p className="text-sm text-fg-muted">{t("noSeries")}</p>
      )}
      {stored?.note && <p className="shrink-0 text-sm text-fg-muted">“{stored.note}”</p>}
    </div>
  );
}

/** Each method's answer first, then how good the fit is and how it did on the past. */
function FitTable({ r }: { r: Result }) {
  const t = useFT();
  const fits = Object.values(r.fits);
  const scored = fits.map((f) => r.skill[f.method]).filter((s) => s !== undefined);
  const hours = (v: number | null | undefined) => (v === null || v === undefined ? "—" : num(v, v < 10 ? 1 : 0));
  const numeric = [t("pExp"), t("goodness"), t("binsUsed"), ...(scored.length ? [t("coverage"), t("medianError"), t("spread"), t("firstHitLead")] : [])];
  return (
    <div className="shrink-0 overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{t("fitsCompared")}</caption>
        <thead className="text-xs text-fg-muted">
          <tr className="align-bottom">
            <th scope="col" className="py-1 pe-4 text-start font-medium">{t("methods")}</th>
            <th scope="col" className="py-1 pe-4 text-start font-medium">{t("forecastCol")}</th>
            {numeric.map((h) => (
              <th key={h} scope="col" className="px-2 py-1 text-right font-medium last:pe-0">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fits.map((f) => {
            const s = r.skill[f.method];
            return (
              <tr key={f.method} className="border-t border-line align-top">
                <th scope="row" className="py-2 pe-4 text-start font-medium text-fg">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-0.5 w-4 shrink-0 rounded-full" style={{ background: METHOD_COLOR[f.method] }} />
                    {t(f.method === "mle" ? "method_mle" : "method_linear")}
                  </span>
                </th>
                <td className="py-2 pe-4">
                  {f.ok ? (
                    <>
                      <span className="block whitespace-nowrap font-semibold text-fg">{when(f.tf)}</span>
                      <span className="block text-xs text-fg-muted">{t("windowText", { lo: when(f.lo), hi: f.hi ? when(f.hi) : t("openEnded") })}</span>
                    </>
                  ) : (
                    <span className="font-medium text-warn">{t("fitNotOk")}</span>
                  )}
                  {f.reason && <span className="block text-xs text-fg-muted">{f.reason}</span>}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{num(f.p, 2)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{f.method === "linear" ? t("r2Value", { v: num(f.r2, 3) }) : t("logLikValue", { v: num(f.loglik, 1) })}</td>
                <td className="px-2 py-2 text-right tabular-nums last:pe-0">{num(f.n)}</td>
                {scored.length > 0 && (
                  <>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{s && s.coverage !== null ? `${num(s.coverage * 100)} %` : "—"}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{hours(s?.median_error_h)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{hours(s?.spread_h)}</td>
                    <td className="py-2 ps-2 text-right tabular-nums">{hours(s?.first_hit_lead_h)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {scored.length > 0 && <p className="mt-1 text-xs text-fg-muted">{t("skillRef", { what: t(scored[0]!.reference === "observed" ? "refObserved" : "refFinal") })}</p>}
    </div>
  );
}

function SaveFitForm({ onSave }: { onSave: (label: string, note: string) => void }) {
  const t = useFT();
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  return (
    <form
      id="fc-save-fit"
      className="flex flex-col gap-[var(--d-gap-s)]"
      onSubmit={(e) => {
        e.preventDefault();
        if (label.trim()) onSave(label.trim(), note.trim());
      }}
    >
      <Field label={t("fitLabel")}>
        <Input value={label} maxLength={120} required onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field label={t("fitNote")}>
        <Textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </form>
  );
}

function FitsList({ volcano }: { volcano: Volcano }) {
  const t = useFT();
  const notify = useNotify();
  const perms = useFcPermissions();
  const q = useFits(volcano.id);
  const del = useDeleteFit();
  const [doomed, setDoomed] = useState<StoredFit | null>(null);
  const [params, setParams] = useSearchParams();
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  if (q.data.length === 0) return <p className="text-sm text-fg-muted">{t("noFits")}</p>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t("fitsTable", { n: q.data.length })}</caption>
          <thead className="text-xs text-fg-muted">
            <tr>
              <th scope="col" className="px-2 py-1 text-start">{t("fitLabel")}</th>
              <th scope="col" className="px-2 py-1 text-start">{t("ffmInput")}</th>
              <th scope="col" className="px-2 py-1 text-start">{t("forecastCol")}</th>
              <th scope="col" className="px-2 py-1 text-start">{t("savedCol")}</th>
              <th scope="col" className="px-2 py-1 text-end">
                <span className="sr-only">{t("actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((f) => (
              <tr key={f.id} className={clsx("border-t border-line", params.get("fit") === f.id && "bg-accent-soft")}>
                <td className="px-2 py-1.5">
                  <Link to={fitHref(params, f.id)} className="font-medium text-link hover:underline">
                    {f.label}
                  </Link>
                </td>
                <td className="px-2 py-1.5 text-fg-muted">
                  {kindText(t, f.input.kind)}
                  {f.input.station ? ` ${f.input.station}` : ""}
                  {f.input.types?.length ? ` (${f.input.types.join(", ")})` : ""}
                </td>
                <td className="px-2 py-1.5">
                  <span className="flex flex-wrap gap-x-[var(--d-gap-s)] gap-y-0.5 text-xs">
                    {Object.values(f.result.fits).map((x) => (
                      <span key={x.method} className={x.ok ? "text-fg" : "text-fg-muted"}>
                        <span aria-hidden className="me-1 inline-block size-2 rounded-sm" style={{ background: METHOD_COLOR[x.method] }} />
                        <span className="sr-only">{t(x.method === "mle" ? "method_mle" : "method_linear")} </span>
                        {x.ok ? short(x.tf) : t("fitNotOk")}
                      </span>
                    ))}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-xs text-fg-muted">
                  {f.created_by} · {short(f.created_at)}
                </td>
                <td className="px-2 py-1.5 text-end">
                  {perms.can(FITS) && <IconButton label={t("deleteFit", { label: f.label })} icon={Trash2} onClick={() => setDoomed(f)} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={!!doomed}
        title={t("deleteFitTitle", { label: doomed?.label ?? "" })}
        description={t("deleteFitBody")}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => {
          setDoomed(null);
          del.reset();
        }}
        onConfirm={() =>
          doomed &&
          del.mutate(doomed.id, {
            onSuccess: () => {
              notify({ type: "success", header: t("fitDeleted", { label: doomed.label }) });
              if (params.get("fit") === doomed.id) {
                const p = new URLSearchParams(params);
                p.delete("fit");
                setParams(p, { replace: true });
              }
              setDoomed(null);
            },
          })
        }
      />
    </>
  );
}
