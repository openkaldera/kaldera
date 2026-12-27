import { clsx } from "clsx";
import { Plus, Trash2 } from "lucide-react";
import { Button, Field, IconButton, Input, MultiSelect, Select, Textarea, Toggle } from "@openkaldera/ui";
import { MATCHES, OPS, SEVERITIES, type Condition, type CriteriaInputs, type Criterion, type DrWave, type Match, type Measure, type Op, type Severity } from "../api/schemas";
import { hoursText, useFT } from "../shared/frame";
import { MAX_CONDITIONS, measuresFor, newCondition, withKind, type Kind, type Problem } from "../shared/rules";
import { kindText, opText } from "../shared/text";

const numOr = (v: string, fallback: number) => (v === "" || !Number.isFinite(Number(v)) ? fallback : Number(v));

/** The rule's fields and its conditions, one row each. */
export function RuleEditor({ rule, onChange, inputs, pairs, idEditable, problems }: {
  rule: Criterion;
  onChange: (r: Criterion) => void;
  inputs: CriteriaInputs;
  pairs: string[];
  idEditable: boolean;
  problems: Problem[];
}) {
  const t = useFT();
  const set = (p: Partial<Criterion>) => onChange({ ...rule, ...p });
  const setCond = (i: number, c: Condition) => set({ conditions: rule.conditions.map((x, j) => (j === i ? c : x)) });
  const has = (key: Problem["key"], n?: number) => problems.some((p) => p.key === key && (n === undefined || ("n" in p && p.n === n)));
  return (
    <div className="flex flex-col gap-4 @container">
      <div className="grid items-start gap-3 @2xl:grid-cols-[minmax(0,1fr)_12rem_12rem]">
        <Field label={t("ruleName")} error={has("name") ? t("problem_name") : undefined}>
          <Input value={rule.display_name} maxLength={120} onChange={(e) => set({ display_name: e.target.value })} />
        </Field>
        <Field label={t("severity")}>
          <Select value={rule.severity} onChange={(e) => set({ severity: e.target.value as Severity })} options={SEVERITIES.map((s) => ({ value: s, label: t(`sev_${s}`) }))} />
        </Field>
        <div className="flex min-h-[var(--d-control)] items-center @2xl:mt-5">
          <Toggle checked={rule.enabled} onChange={(v) => set({ enabled: v })}>
            {t("ruleEnabled")}
          </Toggle>
        </div>
      </div>
      <div className="grid items-start gap-3 @md:grid-cols-2 @2xl:grid-cols-[minmax(0,1fr)_12rem_12rem]">
        <Field label={t("match")}>
          <Select
            value={rule.match}
            onChange={(e) => {
              const m = e.target.value as Match;
              set({ match: m, at_least: m === "at_least" ? Math.min(2, rule.conditions.length) : undefined });
            }}
            options={MATCHES.map((m) => ({ value: m, label: t(`match_${m}`) }))}
          />
        </Field>
        {rule.match === "at_least" && (
          <Field label={t("atLeast")} error={has("atLeast") ? t("problem_atLeast", { n: rule.conditions.length }) : undefined}>
            <Input type="number" min={1} max={rule.conditions.length} step={1} value={rule.at_least ?? ""} onChange={(e) => set({ at_least: e.target.value === "" ? undefined : Math.round(Number(e.target.value)) })} />
          </Field>
        )}
        <Field label={t("holdH")} error={has("hold") ? t("problem_hold") : undefined}>
          <Input type="number" min={0} max={72} step="any" value={rule.hold_h} onChange={(e) => set({ hold_h: numOr(e.target.value, 0) })} />
        </Field>
      </div>
      <ol className="flex flex-col gap-2" aria-label={t("conditionsN", { n: rule.conditions.length })}>
        {rule.conditions.map((c, i) => (
          <li key={i}>
            <ConditionRow
              n={i + 1}
              c={c}
              inputs={inputs}
              pairs={pairs}
              onChange={(x) => setCond(i, x)}
              onRemove={rule.conditions.length > 1 ? () => set({ conditions: rule.conditions.filter((_, j) => j !== i), at_least: rule.match === "at_least" ? Math.min(rule.at_least ?? 1, rule.conditions.length - 1) : rule.at_least }) : undefined}
              invalid={(k) => has(k, i + 1)}
            />
          </li>
        ))}
      </ol>
      <div>
        <Button size="sm" onClick={() => set({ conditions: [...rule.conditions, newCondition(inputs.kinds)] })} disabled={rule.conditions.length >= MAX_CONDITIONS} disabledReason={rule.conditions.length >= MAX_CONDITIONS ? t("maxConditions", { n: MAX_CONDITIONS }) : undefined}>
          <Plus aria-hidden className="size-4" />
          {t("addCondition")}
        </Button>
      </div>
      <Field label={t("ruleDescription")}>
        <Textarea rows={2} maxLength={1000} value={rule.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      {idEditable ? (
        <div className="max-w-md">
          <Field label={t("ruleId")} hint={t("ruleIdHint")} error={has("id") ? t("problem_id") : has("idTaken") ? t("problem_idTaken") : undefined}>
            <Input value={rule.id} className="font-mono" onChange={(e) => set({ id: e.target.value.toLowerCase() })} />
          </Field>
        </div>
      ) : (
        <p className="text-xs text-fg-muted">
          {t("ruleId")} <span className="font-mono">{rule.id}</span>
        </p>
      )}
    </div>
  );
}

function ConditionRow({ n, c, inputs, pairs, onChange, onRemove, invalid }: {
  n: number;
  c: Condition;
  inputs: CriteriaInputs;
  pairs: string[];
  onChange: (c: Condition) => void;
  onRemove?: () => void;
  invalid: (k: Problem["key"]) => boolean;
}) {
  const t = useFT();
  const kind: Kind | undefined = inputs.kinds.find((k) => k.kind === c.input.kind);
  const setInput = (p: Partial<Condition["input"]>) => onChange({ ...c, input: { ...c.input, ...p } });
  const source = kind ? inputs.sources[kind.source] : undefined;
  const qualifiers = [kind && kind.station !== "none", kind && kind.waves.length > 0, c.input.kind === "family_rate", c.input.kind === "dvv", c.input.kind === "event_rate" && inputs.event_types.length > 0, c.measure === "ratio"];
  const fields = 5 + qualifiers.filter(Boolean).length;
  const stationList = c.input.kind === "tilt" ? inputs.tilt_stations : inputs.stations;
  return (
    <div role="group" aria-label={t("conditionN", { n })} className="min-w-0 rounded-lg bg-surface-2 px-3 pb-3 pt-2">
      <div className="mb-1 flex min-h-8 items-center justify-between gap-2 text-sm">
        <span className="font-medium text-fg">
          {t("conditionN", { n })}
          {source && source !== "ok" && <span className="ms-2 text-xs font-normal text-warn">{t(`source_${source === "not_configured" ? "not_configured" : "unavailable"}`)}</span>}
        </span>
        {onRemove && <IconButton label={t("removeCondition", { n })} icon={Trash2} onClick={onRemove} />}
      </div>
      <div className={clsx("grid items-start gap-3", fields > 6 ? "[grid-template-columns:repeat(auto-fill,minmax(min(100%,11rem),1fr))]" : "[grid-template-columns:repeat(auto-fill,minmax(min(100%,7.5rem),1fr))]")}>
        <Field label={t("input")}>
          <Select
            value={c.input.kind}
            onChange={(e) => {
              const k = inputs.kinds.find((x) => x.kind === e.target.value);
              if (k) onChange(withKind(c, k));
            }}
            options={inputs.kinds.map((k) => ({ value: k.kind, label: kindText(t, k.kind) }))}
          />
        </Field>
        {kind && kind.station !== "none" && (
          <Field label={t("station")} error={invalid("station") ? t("problem_station") : undefined}>
            <Select
              value={c.input.station ?? ""}
              onChange={(e) => setInput({ station: e.target.value || undefined })}
              placeholder={kind.station === "required" ? t("pickStation") : undefined}
              options={[...(kind.station === "optional" ? [{ value: "", label: t("firstStation") }] : []), ...stationList.map((s) => ({ value: s, label: s }))]}
            />
          </Field>
        )}
        {kind && kind.waves.length > 0 && (
          <Field label={t("drWave")}>
            <Select
              value={c.input.wave ?? kind.waves[0]!}
              onChange={(e) => setInput({ wave: e.target.value === kind.waves[0] ? undefined : (e.target.value as DrWave) })}
              options={kind.waves.map((w) => ({ value: w, label: t(`wave_${w}`) }))}
            />
          </Field>
        )}
        {c.input.kind === "family_rate" && (
          <Field label={t("family")}>
            <Select value={c.input.family ?? ""} onChange={(e) => setInput({ family: e.target.value || undefined })} options={[{ value: "", label: t("allFamilies") }, ...inputs.families.map((f) => ({ value: f, label: f }))]} />
          </Field>
        )}
        {c.input.kind === "dvv" && (
          <Field label={t("pair")}>
            <Select value={c.input.pair ?? ""} onChange={(e) => setInput({ pair: e.target.value || undefined })} options={[{ value: "", label: t("combinedPairs") }, ...pairs.map((p) => ({ value: p, label: p }))]} />
          </Field>
        )}
        {c.input.kind === "event_rate" && inputs.event_types.length > 0 && (
          <Field label={t("eventTypes")}>
            <MultiSelect label={t("eventTypes")} empty={t("eventTypesAll")} options={inputs.event_types.map((ty) => ({ value: ty, label: ty }))} value={c.input.types ?? []} onChange={(v) => setInput({ types: v.length ? [...v].sort() : undefined })} />
          </Field>
        )}
        <Field label={t("measure")} error={invalid("measure") ? t("problem_measure") : undefined}>
          <Select value={c.measure} onChange={(e) => onChange({ ...c, measure: e.target.value as Measure, baseline_h: e.target.value === "ratio" ? c.baseline_h : undefined })} options={measuresFor(kind).map((m) => ({ value: m, label: t(`measure_${m}`) }))} />
        </Field>
        <Field label={t("windowH")} error={invalid("window") ? t("problem_window") : undefined}>
          <Input type="number" min={0.25} max={2160} step="any" value={c.window_h} onChange={(e) => onChange({ ...c, window_h: numOr(e.target.value, 0) })} />
        </Field>
        {c.measure === "ratio" && (
          <Field label={t("baselineH")} error={invalid("baseline") ? t("problem_baseline") : undefined}>
            <Input type="number" min={c.window_h} max={8760} step="any" placeholder={String(c.window_h * 4)} value={c.baseline_h ?? ""} onChange={(e) => onChange({ ...c, baseline_h: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </Field>
        )}
        <Field label={t("op")}>
          <Select value={c.op} onChange={(e) => onChange({ ...c, op: e.target.value as Op })} options={OPS.map((o) => ({ value: o, label: `${opText(o)} ${t(`op_${o === ">" ? "gt" : o === ">=" ? "ge" : o === "<" ? "lt" : "le"}`)}` }))} />
        </Field>
        <Field label={c.measure === "count" ? t("valueEvents") : c.measure === "ratio" ? t("valueRatio") : kind?.unit ? t("valueUnit", { unit: c.measure === "rate" ? `${kind.unit}/${t("dayUnit")}` : kind.unit }) : t("value")} error={invalid("value") ? t("problem_value") : undefined}>
          <Input type="number" step="any" value={Number.isFinite(c.value) ? c.value : ""} onChange={(e) => onChange({ ...c, value: numOr(e.target.value, Number.NaN) })} />
        </Field>
      </div>
      {kind?.count && kind.bin_s > 0 && c.measure !== "count" && <p className="mt-2 text-xs text-fg-muted">{t("binHint", { bin: hoursText(t, kind.bin_s / 3600), unit: kind.unit })}</p>}
    </div>
  );
}
