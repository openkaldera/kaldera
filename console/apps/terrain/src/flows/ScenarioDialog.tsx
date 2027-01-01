import { useState } from "react";
import { formatNumber, useDisplayZone, useNotify } from "@openkaldera/app-sdk";
import { Button, Checkbox, Dialog, ErrorNote, FormField, Input, SegmentedControl, Select, Textarea } from "@openkaldera/ui";
import { useGrowth, useSaveScenario, useSurveys, type Scenario, type Volcano } from "../api";
import { useTT } from "../messages";
import { draftOf, EMPTY, LIMITS, readDraft, type Draft, type DraftProblem, type DraftProblems } from "../model";
import { Pair } from "../Pair";
import { day, volumeText } from "../texts";

export function ScenarioDialog({ v, was, rivers, onClose, onSaved }: { v: Volcano; was: Scenario | null; rivers: { id: string; display_name: string }[]; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useTT();
  const notify = useNotify();
  const save = useSaveScenario(v.id, was);
  const [title, setTitle] = useState(was?.title ?? "");
  const [reason, setReason] = useState(was?.reason ?? "");
  const [draft, setDraft] = useState<Draft>(was ? draftOf(was.flow) : EMPTY);
  const [tried, setTried] = useState(false);
  const { flow, problems } = readDraft(draft);
  const submit = () => {
    setTried(true);
    if (!title.trim() || !reason.trim() || !flow) return;
    save.mutate({ title: title.trim(), reason: reason.trim(), flow }, { onSuccess: (s) => { notify({ type: "success", header: t("draftSaved") }); onSaved(s.id); } });
  };
  return (
    <Dialog
      open title={was ? t("editTitle", { title: was.title }) : t("newScenario")} description={t(was?.state === "approved" ? "editApproved" : "draftBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={save.isPending} onClick={submit}>{t("saveDraft")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <FormField label={t("titleField")} constraintText={t("titleHint")} errorText={tried && !title.trim() ? t("errRequired") : null}>
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </FormField>
        <FlowFields v={v} rivers={rivers} d={draft} onChange={setDraft} problems={tried ? problems : {}} />
        <FormField label={t("reason")} constraintText={t("reasonHint")} errorText={tried && !reason.trim() ? t("errRequired") : null}>
          <Textarea value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
        </FormField>
        <ErrorNote error={save.error} />
      </div>
    </Dialog>
  );
}

function FlowFields({ v, rivers, d, onChange, problems }: { v: Volcano; rivers: { id: string; display_name: string }[]; d: Draft; onChange: (d: Draft) => void; problems: DraftProblems }) {
  const t = useTT();
  const set = (patch: Partial<Draft>) => onChange({ ...d, ...patch });
  const say = (p: DraftProblem | undefined, [low, high]: readonly [number, number]) =>
    !p ? null : p === "number" ? t("errNumber") : p === "order" ? t("errOrder") : p === "required" ? t("errRequired") : t("errRange", { low: formatNumber(low), high: formatNumber(high) });
  const known = rivers.some((r) => r.id === d.river);
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-fg">{t("kindField")}</span>
        <div><SegmentedControl label={t("kindField")} value={d.kind} onChange={(kind) => set({ kind, from: kind === "lahar" ? "river" : "sector" })} options={[{ value: "pyroclastic", label: t("kind_pyroclastic") }, { value: "lahar", label: t("kind_lahar") }]} /></div>
      </div>
      <div className="flex flex-col gap-1">
        <Pair label={t("volumeField")} error={say(problems.volume, LIMITS.volume)} lo={d.volLo} hi={d.volHi} onLo={(volLo) => set({ volLo })} onHi={(volHi) => set({ volHi })} />
        {d.kind === "pyroclastic" && <DomeVolume v={v} />}
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-fg">{t("startField")}</span>
        <div><SegmentedControl label={t("startField")} value={d.from} onChange={(from) => set({ from })} options={[{ value: "sector", label: t("fromSummit") }, { value: "river", label: t("fromRiver") }]} /></div>
      </div>
      {d.from === "sector" ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label={t("azimuthField")} constraintText={t("azimuthHint")} errorText={say(problems.azimuth, LIMITS.azimuth)}><Input inputMode="decimal" value={d.azimuth} onChange={(e) => set({ azimuth: e.target.value })} /></FormField>
          <FormField label={t("spreadField")} constraintText={t("spreadHint")} errorText={say(problems.spread, LIMITS.spread)}><Input inputMode="decimal" value={d.spread} onChange={(e) => set({ spread: e.target.value })} /></FormField>
          <FormField label={t("distanceField")} constraintText={t("distanceHint")} errorText={say(problems.distance, LIMITS.distance)}><Input inputMode="decimal" value={d.distance} onChange={(e) => set({ distance: e.target.value })} /></FormField>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("riverField")} constraintText={rivers.length === 0 ? t("noRivers") : undefined} errorText={say(problems.river, [0, 0])}>
            <Select value={d.river} onChange={(e) => set({ river: e.target.value })} options={[{ value: "", label: t("chooseRiver") }, ...(d.river && !known ? [{ value: d.river, label: d.river }] : []), ...rivers.map((r) => ({ value: r.id, label: r.display_name }))]} />
          </FormField>
          <FormField label={t("kmField")} constraintText={t("kmHint")} errorText={say(problems.km, LIMITS.km)}><Input inputMode="decimal" value={d.km} onChange={(e) => set({ km: e.target.value })} /></FormField>
        </div>
      )}
      {d.kind === "pyroclastic" && (
        <div className="flex flex-col gap-2">
          <Checkbox checked={d.cloud} onChange={(cloud) => set({ cloud })}>{t("cloudField")}</Checkbox>
          {d.cloud && <Pair label={t("lineField")} hint={t("lineHint")} error={say(problems.line, LIMITS.line)} lo={d.lineLo} hi={d.lineHi} onLo={(lineLo) => set({ lineLo })} onHi={(lineHi) => set({ lineHi })} />}
        </div>
      )}
    </>
  );
}

/** What the surveys say the dome holds, beside the volume someone is about to choose. */
function DomeVolume({ v }: { v: Volcano }) {
  const t = useTT();
  const zone = useDisplayZone();
  const growth = useGrowth(v.id).data;
  const surveys = useSurveys(v.id).data?.surveys;
  const last = growth?.surveys.at(-1);
  const from = surveys?.find((s) => s.id === growth?.reference);
  const m3 = last?.since_reference?.volume_m3;
  if (!last || !from || m3 === null || m3 === undefined) return null;
  return <p className="text-xs text-fg-muted">{t("domeVolume", { volume: volumeText(t, m3), at: day(last.at, zone), since: day(from.surveyed_at, zone) })}</p>;
}
