import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Plus, Trash2 } from "lucide-react";
import { formatNumber, useInputZone, useLocale, useNotify } from "@openkaldera/app-sdk";
import { ALERT_LEVELS, type AlertLevel } from "@openkaldera/registry";
import { Alert, Button, Checkbox, ErrorNote, ErrorState, Field, IconButton, Input, linkButtonClass, Loading, PageHeader, Panel, Select, Textarea, Toggle } from "@openkaldera/ui";
import { ACTIONS, COLOURS, PLUMES, QUAKES, STEP_KINDS, useSaveScenario, useScenarios, WINDS, type Expectation, type Scenario, type Step } from "../api";
import { useET, type ET } from "../messages";
import { draftOf, EMPTY, FIELDS, newExpectation, newStep, readDraft, says, type Draft, type DraftExpectation, type DraftStep, type Problem, type Problems } from "../model";
import { levelName } from "../runs/Decisions";
import { Allowed, useRights } from "../shared";
import { scenarioPath } from "./ScenariosPage";

export function ScenarioPage() {
  const t = useET();
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const rights = useRights();
  return <Allowed ok={rights.scenarios} pending={rights.pending} title={t("scenario")} why={t("noScenariosBody")}>{() => <Loaded key={`${id}?${params}`} id={id} copy={params.get("copy")} edit={rights.edit} />}</Allowed>;
}

function Loaded({ id, copy, edit }: { id: string; copy: string | null; edit: boolean }) {
  const t = useET();
  const language = useLocale();
  const q = useScenarios(true);
  if (!q.data) return <><PageHeader title={t("scenario")} />{q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Loading label={t("loading")} />}</>;
  const source = q.data.scenarios.find((x) => x.id === (id === "new" ? copy : id));
  if (!source && (id !== "new" || copy)) return <><PageHeader title={t("scenario")} /><Alert type="warning">{t("scenarioGone")}</Alert></>;
  if (id === "new") return <Editor was={null} start={source ? { ...draftOf(source), title: t("copyTitle", { title: source.title }) } : { ...EMPTY, language }} edit={edit} />;
  return <Editor was={source!} start={draftOf(source!)} edit={edit && !source!.built_in} mayCopy={edit} />;
}

const say = (t: ET, p: Problem | undefined) => (!p ? null : typeof p === "object" ? t("errRange", { low: formatNumber(p[0]), high: formatNumber(p[1]) }) : t(p === "nothing" ? "errNothing" : "errRequired"));

function Editor({ was, start, edit, mayCopy }: { was: Scenario | null; start: Draft; edit: boolean; mayCopy?: boolean }) {
  const t = useET();
  const notify = useNotify();
  const navigate = useNavigate();
  const zone = useInputZone();
  const save = useSaveScenario(was?.id ?? null);
  const [d, setD] = useState(start);
  const [tried, setTried] = useState(false);
  const { input, problems: found } = readDraft(d);
  const problems = tried ? found : {};
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const submit = () => {
    setTried(true);
    if (input) save.mutate(was ? { ...input, version: was.version } : input, { onSuccess: () => { notify({ type: "success", header: t("scenarioSaved") }); navigate("/exercises/scenarios"); } });
  };
  return (
    <>
      <PageHeader
        title={was ? was.title : t("newScenario")}
        actions={edit ? <Button variant="primary" loading={save.isPending} onClick={submit}>{t("save")}</Button> : was && mayCopy && <Link to={`${scenarioPath("new")}?copy=${encodeURIComponent(was.id)}`} className={linkButtonClass("primary")}>{t("copy")}</Link>}
      />
      <div className="flex flex-col gap-[var(--d-gap)]">
        {was?.built_in && <Alert type="info" announce={false}>{t("builtInNote")}</Alert>}
        {tried && !input && <Alert type="error">{t("errFix")}</Alert>}
        <ErrorNote error={save.error} />
        <fieldset disabled={!edit} className="contents">
          <Panel title={t("scenario")}>
            <div className="flex flex-col gap-4 px-4 pb-4 pt-1">
              <Field label={t("title")} error={say(t, problems.title)}><Input value={d.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></Field>
              <Field label={t("description")}><Textarea value={d.description} maxLength={4000} onChange={(e) => set({ description: e.target.value })} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("duration")} error={say(t, problems.duration_min)}><Input inputMode="decimal" value={d.duration_min} onChange={(e) => set({ duration_min: e.target.value })} /></Field>
                <Field label={t("language")}><Select value={d.language} onChange={(e) => set({ language: e.target.value as Draft["language"] })} options={[{ value: "en", label: t("lang_en") }, { value: "id", label: t("lang_id") }]} /></Field>
              </div>
              <Toggle checked={d.replay} disabled={!edit} description={t("replayHint")} onChange={(replay) => set({ replay })}>{t("replay")}</Toggle>
              {d.replay && <Field label={t("replayFrom", { zone: zone.name })} error={say(t, problems.replay_from)}><Input type="datetime-local" defaultValue={zone.show(d.replay_from)} onChange={(e) => set({ replay_from: zone.iso(e.target.value) || null })} /></Field>}
            </div>
          </Panel>
          <Panel title={t("steps")} actions={edit && <Button size="sm" onClick={() => set({ steps: [...d.steps, newStep(d)] })}><Plus aria-hidden className="size-4" />{t("addStep")}</Button>}>
            {problems.steps && <p role="alert" className="px-4 pb-3 text-sm text-bad">{say(t, problems.steps)}</p>}
            <ol className="flex flex-col divide-y divide-line px-4">
              {d.steps.map((x) => (
                <StepRow key={x.id} x={x} problems={problems} edit={edit} onRemove={() => set({ steps: d.steps.filter((y) => y.id !== x.id) })} onChange={(patch) => set({ steps: d.steps.map((y) => (y.id === x.id ? { ...y, ...patch } : y)) })} />
              ))}
            </ol>
          </Panel>
          <Panel title={t("expectations")} actions={edit && <Button size="sm" onClick={() => set({ expectations: [...d.expectations, newExpectation(d)] })}><Plus aria-hidden className="size-4" />{t("addExpectation")}</Button>}>
            <ol className="flex flex-col divide-y divide-line px-4">
              {d.expectations.map((x) => (
                <ExpectationRow key={x.id} x={x} steps={d.steps} problems={problems} edit={edit} onRemove={() => set({ expectations: d.expectations.filter((y) => y.id !== x.id) })} onChange={(patch) => set({ expectations: d.expectations.map((y) => (y.id === x.id ? { ...y, ...patch } : y)) })} />
              ))}
            </ol>
          </Panel>
        </fieldset>
      </div>
    </>
  );
}

const ROW = "grid flex-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-4";
const LABEL = { duration_min: "lasts", per_hour: "perHour", depth_km: "depth", size: "size", so2_t_d: "so2", height_m: "height" } as const;

function Remove({ title, onRemove }: { title: string; onRemove: () => void }) {
  const t = useET();
  return <IconButton label={t("removeItem", { title: title || t("untitled") })} icon={Trash2} onClick={onRemove} />;
}

function StepRow({ x, problems, edit, onChange, onRemove }: { x: DraftStep; problems: Problems; edit: boolean; onChange: (p: Partial<DraftStep>) => void; onRemove: () => void }) {
  const t = useET();
  const error = (f: string) => say(t, problems[`${x.id}.${f}`]);
  return (
    <li className="flex items-start gap-2 py-4">
      <div className={ROW}>
        <Field label={t("atMin")} error={error("at_min")}><Input inputMode="decimal" value={x.at_min} onChange={(e) => onChange({ at_min: e.target.value })} /></Field>
        <Field label={t("kind")}><Select value={x.kind} onChange={(e) => onChange({ kind: e.target.value as Step["kind"] })} options={STEP_KINDS.map((k) => ({ value: k, label: t(`kind_${k}`) }))} /></Field>
        <div className="sm:col-span-2"><Field label={t("title")} error={error("title")}><Input value={x.title} maxLength={160} onChange={(e) => onChange({ title: e.target.value })} /></Field></div>
        {x.kind === "quakes" && <Field label={t("quake")}><Select value={x.quake} onChange={(e) => onChange({ quake: e.target.value })} options={QUAKES.map((k) => ({ value: k, label: t(`quake_${k}`) }))} /></Field>}
        {FIELDS[x.kind].map((f) => <Field key={f} label={t(LABEL[f as keyof typeof LABEL])} error={error(f)}><Input inputMode="decimal" value={x[f]} onChange={(e) => onChange({ [f]: e.target.value })} /></Field>)}
        {x.kind === "observation" && (
          <>
            <Field label={t("drift")}><Select value={x.drift} onChange={(e) => onChange({ drift: e.target.value })} options={[{ value: "", label: t("unset") }, ...WINDS.map((w) => ({ value: w, label: w === "vertical" ? t("dir_vertical") : w }))]} /></Field>
            <Field label={t("cloudColour")}><Select value={x.colour} onChange={(e) => onChange({ colour: e.target.value })} options={[{ value: "", label: t("unset") }, ...PLUMES.map((c) => ({ value: c, label: t(`plume_${c}`) }))]} /></Field>
          </>
        )}
        {says(x.kind) && (
          <>
            <Field label={t("saidBy")} error={error("from")}><Input value={x.from} maxLength={120} onChange={(e) => onChange({ from: e.target.value })} /></Field>
            <div className="sm:col-span-2 lg:col-span-4"><Field label={t("text")} error={error("text")}><Textarea value={x.text} maxLength={2000} onChange={(e) => onChange({ text: e.target.value })} /></Field></div>
          </>
        )}
      </div>
      {edit && <Remove title={x.title} onRemove={onRemove} />}
    </li>
  );
}

function ExpectationRow({ x, steps, problems, edit, onChange, onRemove }: { x: DraftExpectation; steps: DraftStep[]; problems: Problems; edit: boolean; onChange: (p: Partial<DraftExpectation>) => void; onRemove: () => void }) {
  const t = useET();
  const error = (f: string) => say(t, problems[`${x.id}.${f}`]);
  return (
    <li className="flex items-start gap-2 py-4">
      <div className={ROW}>
        <div className="sm:col-span-2"><Field label={t("title")} error={error("title")}><Input value={x.title} maxLength={200} onChange={(e) => onChange({ title: e.target.value })} /></Field></div>
        <Field label={t("countsFrom")}><Select value={x.after_step} onChange={(e) => onChange({ after_step: e.target.value })} options={[{ value: "", label: t("fromStart") }, ...steps.map((s) => ({ value: s.id, label: s.title || t("untitled") }))]} /></Field>
        <Field label={t("withinMin")} error={error("within_min")}><Input inputMode="decimal" value={x.within_min} onChange={(e) => onChange({ within_min: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label={t("action")}><Select value={x.action} onChange={(e) => onChange({ action: e.target.value as Expectation["action"] })} options={ACTIONS.map((a) => ({ value: a, label: t(`action_${a}`) }))} /></Field></div>
        {x.action === "level" && <Field label={t("level")}><Select value={x.level} onChange={(e) => onChange({ level: e.target.value })} options={(Object.keys(ALERT_LEVELS) as AlertLevel[]).map((l) => ({ value: l, label: levelName(l) }))} /></Field>}
        {x.action === "aviation" && <Field label={t("aviationColour")}><Select value={x.colour} onChange={(e) => onChange({ colour: e.target.value })} options={[{ value: "", label: t("anyColour") }, ...COLOURS.map((c) => ({ value: c, label: t(`colour_${c}`) }))]} /></Field>}
        <div className="self-end pb-1"><Checkbox checked={x.avoid} disabled={!edit} onChange={(avoid) => onChange({ avoid })}>{t("avoid")}</Checkbox></div>
      </div>
      {edit && <Remove title={x.title} onRemove={onRemove} />}
    </li>
  );
}
