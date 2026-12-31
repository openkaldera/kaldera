import { useState } from "react";
import { useDisplayZone, useInputZone, useNotify } from "@openkaldera/app-sdk";
import { ApiError } from "@openkaldera/sdk";
import { Alert, Button, Checkbox, Dialog, EmptyState, ErrorNote, ErrorState, FormField, Input, Loading, Panel, Select, Status } from "@openkaldera/ui";
import { useCreateRun, useRuns, useScenarios, type Run, type Volcano } from "./api";
import { EruptionFields } from "./EruptionFields";
import { useAT } from "./messages";
import { draftFromHeight, draftOf, EMPTY, readDraft, type Draft } from "./model";
import { Result, type LevelChoice } from "./Result";
import { columnText, durationText, when } from "./texts";

const TONE = { queued: "pending", running: "pending", done: "ok", failed: "bad" } as const;

export function Eruptions({ v, now, level, onLevel, chosen, onChoose, onNew }: LevelChoice & { v: Volcano; now: number; chosen: string | null; onChoose: (id: string) => void; onNew?: () => void }) {
  const t = useAT();
  const q = useRuns(v.id);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const runs = q.data.runs;
  const id = chosen ?? runs[0]?.id;
  if (!id) return <EmptyState title={t("noRuns")} description={t("noRunsBody")} headingLevel={2} action={onNew && <Button variant="primary" onClick={onNew}>{t("newRun")}</Button>} />;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {runs.length > 0 && (
        <Panel title={t("runsTitle")}>
          <ul className="max-h-60 overflow-y-auto px-2 pb-2 pt-1">
            {runs.map((r) => <li key={r.id}><RunRow r={r} on={r.id === id} onChoose={onChoose} /></li>)}
          </ul>
        </Panel>
      )}
      <Result key={id} id={id} v={v} level={level} onLevel={onLevel} now={now} />
    </div>
  );
}

function RunRow({ r, on, onChoose }: { r: Run; on: boolean; onChoose: (id: string) => void }) {
  const t = useAT();
  const zone = useDisplayZone();
  return (
    <button type="button" aria-pressed={on} onClick={() => onChoose(r.id)} className={`flex w-full flex-wrap items-center gap-x-4 gap-y-0.5 rounded-md px-2 py-1.5 text-left text-sm ${on ? "bg-accent-soft" : "hover:bg-surface-2"}`}>
      <span className="min-w-36 font-medium tabular-nums text-fg">{when(r.start, zone)}</span>
      <span className="tabular-nums text-fg">{`${columnText(r.eruption.column_m)} · ${durationText(t, r.eruption.duration_h)}`}</span>
      <Status tone={TONE[r.status]}>{t(`status_${r.status}`)}</Status>
      <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">{[r.created_by, r.note].filter(Boolean).join(" · ")}</span>
    </button>
  );
}

export function RunDialog({ v, heightM, onClose, onDone }: { v: Volcano; heightM: number | null; onClose: () => void; onDone: (id: string) => void }) {
  const t = useAT();
  const notify = useNotify();
  const zone = useInputZone();
  const summit = v.elevation_m ?? 0;
  const scenarios = useScenarios(v.id);
  const approved = (scenarios.data?.scenarios ?? []).filter((s) => s.state === "approved");
  const [from, setFrom] = useState("");
  const [draft, setDraft] = useState<Draft>(() => (heightM === null ? EMPTY : draftFromHeight(heightM, summit)));
  const [start, setStart] = useState(() => zone.show(Date.now()));
  const [note, setNote] = useState("");
  const [oldWind, setOldWind] = useState(false);
  const [tried, setTried] = useState(false);
  const create = useCreateRun();
  const { eruption, problems } = readDraft(draft, summit);
  const at = zone.iso(start);
  const stale = v.wind.state === "stale" || (create.error instanceof ApiError && create.error.field === "confirm_old_wind");
  const submit = () => {
    setTried(true);
    if (!eruption || !at || (stale && !oldWind)) return;
    create.mutate(
      { volcano: v.id, start: at, eruption, note: note.trim(), confirm_old_wind: stale && oldWind },
      { onSuccess: (r) => { notify({ type: "success", header: t("runStarted") }); onDone(r.id); } },
    );
  };
  return (
    <Dialog
      open title={t("newRunTitle", { volcano: v.display_name })} description={t("newRunBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={create.isPending} disabledReason={v.elevation_m === null ? t("noSummit") : v.wind.state === "none" ? t("noWindTitle") : undefined} onClick={submit}>{t("run")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        {heightM !== null && !from && <Alert type="info" announce={false}>{t("fromObserved")}</Alert>}
        {approved.length > 0 && (
          <FormField label={t("startFrom")}>
            <Select
              value={from}
              onChange={(e) => {
                const s = approved.find((x) => x.id === e.target.value);
                setFrom(e.target.value);
                setDraft(s ? draftOf(s.eruption) : heightM === null ? EMPTY : draftFromHeight(heightM, summit));
              }}
              options={[{ value: "", label: t("ownValues") }, ...approved.map((s) => ({ value: s.id, label: s.title }))]}
            />
          </FormField>
        )}
        <FormField label={zone.label(t("startField"))} errorText={tried && !at ? t("errTime") : null}>
          <Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </FormField>
        <EruptionFields draft={draft} onChange={setDraft} problems={tried ? problems : {}} summitM={summit} />
        <FormField label={t("note")}>
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </FormField>
        {stale && (
          <Alert type="warning" header={t("staleTitle")} announce={false}>
            <Checkbox checked={oldWind} onChange={setOldWind}>{t("confirmOldWind")}</Checkbox>
            {tried && !oldWind && <p className="text-bad">{t("errOldWind")}</p>}
          </Alert>
        )}
        {!(stale && !oldWind) && <ErrorNote error={create.error} />}
      </div>
    </Dialog>
  );
}
