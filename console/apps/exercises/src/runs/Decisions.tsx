import { useState } from "react";
import { useInputZone } from "@openkaldera/app-sdk";
import { ALERT_LEVELS, type AlertLevel } from "@openkaldera/registry";
import { Badge, Button, Dialog, ErrorNote, Field, Input, Panel, Select, Table, Td, Textarea, Th } from "@openkaldera/ui";
import { useJudge, type ExpectationState, type Judgement, type Run } from "../api";
import { useET, type ET } from "../messages";
import { decisionsOf, type Decision } from "../model";
import { clock, minutesText, span, who } from "../shared";

const TONE = { waiting: "neutral", done: "ok", late: "warn", missed: "bad", not_needed: "neutral" } as const satisfies Record<ExpectationState["status"], string>;

export const levelName = (id: string) => {
  const l = ALERT_LEVELS[id as AlertLevel];
  return l ? `${l.name} (${l.numeral})` : id;
};
const statusText = (t: ET, { expected, state }: Decision) => (expected.avoid && (state.status === "done" || state.status === "missed") ? t(`avoid_${state.status}`) : t(`exp_${state.status}`));

export function Decisions({ r, control }: { r: Run; control: boolean }) {
  const t = useET();
  const [judging, setJudging] = useState<Decision | null>(null);
  const rows = decisionsOf(r);
  return (
    <Panel title={t("decisions")}>
      {rows.length === 0 ? <p className="px-4 pb-4 text-sm text-fg-muted">{t("noDecisions")}</p> : (
        <Table label={t("decisions")}>
          <thead><tr><Th>{t("colDecision")}</Th><Th>{t("colAllowed")}</Th><Th>{t("colTook")}</Th><Th>{t("colStatus")}</Th>{control && <Th><span className="sr-only">{t("colActions")}</span></Th>}</tr></thead>
          <tbody>
            {rows.map((x) => {
              const { expected: e, state } = x;
              const details = [state.what && (e.action === "level" || e.action === "assessment" ? levelName(state.what) : state.what), state.by && t("by", { who: who(state.by) }), state.marked_by && t("markedBy", { who: who(state.marked_by) })].filter(Boolean);
              return (
                <tr key={e.id}>
                  <Td>
                    <span className="font-medium text-fg">{e.title}</span>
                    {state.note && <span className="block whitespace-pre-line text-xs text-fg-muted">{state.note}</span>}
                  </Td>
                  <Td>
                    {t(e.avoid ? "avoidFor" : "within", { time: minutesText(e.within_min) })}
                    <span className="block text-xs text-fg-muted">{x.after ? t("afterStep", { step: x.after.title }) : t("afterStart")}</span>
                  </Td>
                  <Td>
                    {x.took === null || !state.at ? <span className="text-fg-muted">–</span> : <><span className="tabular-nums">{span(x.took)}</span><span className="block text-xs text-fg-muted">{clock(state.at)}</span></>}
                    {details.length > 0 && <span className="block text-xs text-fg-muted">{details.join(", ")}</span>}
                  </Td>
                  <Td><Badge tone={TONE[state.status]}>{statusText(t, x)}</Badge></Td>
                  {control && <Td align="right"><span className="no-print"><Button size="sm" aria-label={`${t("judge")}: ${e.title}`} onClick={() => setJudging(x)}>{t("judge")}</Button></span></Td>}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {judging && <JudgeDialog runId={r.id} x={judging} onClose={() => setJudging(null)} />}
    </Panel>
  );
}

const CHOICES = ["", "done", "missed", "not_needed"] as const;

function JudgeDialog({ runId, x, onClose }: { runId: string; x: Decision; onClose: () => void }) {
  const t = useET();
  const zone = useInputZone();
  const judge = useJudge(runId);
  const { state, expected } = x;
  const [status, setStatus] = useState<Judgement["status"]>(state.marked_by ? (state.status === "late" ? "done" : state.status === "waiting" ? "" : state.status) : expected.action === "manual" ? "done" : "");
  const [now] = useState(() => new Date().toISOString());
  const [at, setAt] = useState(() => zone.show(state.at ?? now));
  const [typed, setTyped] = useState(false);
  const [by, setBy] = useState(state.by);
  const [note, setNote] = useState(state.note);
  const timed = status === "done" && !expected.avoid;
  const submit = () =>
    judge.mutate(
      { expectation: expected.id, status, note: note.trim(), ...(timed ? { at: typed ? zone.iso(at) : (state.at ?? now) } : {}), ...(status && by.trim() ? { by: by.trim() } : {}) },
      { onSuccess: onClose },
    );
  return (
    <Dialog
      open title={t("judgeTitle")} description={`${expected.title}. ${t("judgeBody")}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={judge.isPending} disabled={timed && !zone.iso(at)} onClick={submit}>{t("save")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <Field label={t("colStatus")}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as Judgement["status"])} options={CHOICES.map((v) => ({ value: v, label: expected.avoid && (v === "done" || v === "missed") ? t(`avoid_${v}`) : t(v === "" ? "judge_auto" : `judge_${v}`) }))} />
        </Field>
        {timed && <Field label={t("when", { zone: zone.name })}><Input type="datetime-local" value={at} onChange={(e) => { setAt(e.target.value); setTyped(true); }} /></Field>}
        {status !== "" && <Field label={t("who")} hint={t("whoHint")}><Input value={by} maxLength={200} onChange={(e) => setBy(e.target.value)} /></Field>}
        <Field label={t("note")} hint={t("whoHint")}><Textarea value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorNote error={judge.error} />
      </div>
    </Dialog>
  );
}
