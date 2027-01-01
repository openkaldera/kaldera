import { useState } from "react";
import { Link } from "react-router";
import { MoreHorizontal } from "lucide-react";
import { useInputZone } from "@openkaldera/app-sdk";
import { Badge, buttonClass, Button, Dialog, ErrorNote, Field, Input, Menu, Panel, Table, Td, Th } from "@openkaldera/ui";
import { useChangeStep, type Run, type StepState } from "../api";
import { useET } from "../messages";
import { isSign, signsOf, type Sign } from "../model";
import { clock, minutesText, span, who } from "../shared";

const TONE = { waiting: "neutral", running: "info", done: "ok", failed: "bad", skipped: "neutral" } as const satisfies Record<StepState["status"], string>;

/** Every step with when it appeared, when the platform raised an alarm for it and when a person took it up. */
export function Signs({ r, control }: { r: Run; control: boolean }) {
  const t = useET();
  const change = useChangeStep(r.id);
  const [marking, setMarking] = useState<Sign | null>(null);
  const rows = signsOf(r);
  const live = r.status === "running";
  return (
    <Panel title={t("signs")}>
      {rows.length === 0 ? <p className="px-4 pb-4 text-sm text-fg-muted">{t("noSigns")}</p> : (
        <Table label={t("signs")}>
          <thead><tr><Th>{t("colSign")}</Th><Th>{t("colBegan")}</Th><Th>{t("colDetected")}</Th><Th>{t("colNoticed")}</Th><Th>{t("colStatus")}</Th>{control && <Th><span className="sr-only">{t("colActions")}</span></Th>}</tr></thead>
          <tbody>
            {rows.map((x) => {
              const { step, state } = x;
              const act = (action: "start" | "skip" | "clear") => change.mutate({ step: step.id, action });
              const items = [
                ...(live && state.status === "waiting" && !state.at ? [{ key: "start", label: t("stepStart"), onSelect: () => act("start") }, { key: "skip", label: t("stepSkip"), onSelect: () => act("skip") }] : []),
                ...(isSign(step) && state.at && state.status !== "skipped" ? [{ key: "noticed", label: t("stepNoticed"), onSelect: () => { change.reset(); setMarking(x); } }] : []),
                ...(state.marked_by ? [{ key: "clear", label: t("stepClear"), onSelect: () => act("clear") }] : []),
              ];
              return (
                <tr key={step.id}>
                  <Td>
                    <span className="font-medium text-fg">{step.title}</span>
                    <span className="block text-xs text-fg-muted">{t(`kind_${step.kind}`)}</span>
                    {state.error && <span className="block text-xs text-bad">{state.error}</span>}
                  </Td>
                  <Td>
                    {state.at ? (
                      <>
                        <span className="tabular-nums">{clock(state.at)}</span>
                        <span className="block text-xs text-fg-muted">{t("atStart", { time: span((Date.parse(state.at) - Date.parse(r.started_at)) / 1000) })}</span>
                      </>
                    ) : (
                      <span className="text-fg-muted">{t("plannedAt", { time: minutesText(step.at_min) })}</span>
                    )}
                  </Td>
                  <Td>{isSign(step) ? <Detected x={x} over={!live} /> : <Untimed />}</Td>
                  <Td>{isSign(step) ? <Noticed x={x} over={!live} /> : <Untimed />}</Td>
                  <Td><Badge tone={TONE[state.status]}>{t(`step_${state.status}`)}</Badge></Td>
                  {control && (
                    <Td align="right">
                      {items.length > 0 && <span className="no-print"><Menu label={t("actionsFor", { title: step.title })} items={items} className={buttonClass("ghost", "sm", true)}><MoreHorizontal aria-hidden className="size-4" /></Menu></span>}
                    </Td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {!marking && change.error && <div className="px-4 pb-4"><ErrorNote error={change.error} /></div>}
      {marking && <NoticedDialog runId={r.id} x={marking} onClose={() => setMarking(null)} />}
    </Panel>
  );
}

function Untimed() {
  const t = useET();
  return <span className="text-xs text-fg-muted">{t("notMeasured")}</span>;
}

const appeared = (x: Sign) => x.state.at !== null && x.state.status !== "skipped";

function Detected({ x, over }: { x: Sign; over: boolean }) {
  const t = useET();
  if (x.detected === null) return <span className="text-fg-muted">{over && appeared(x) ? t("notDetected") : "–"}</span>;
  return (
    <>
      <span className="tabular-nums">{span(x.detected)}</span>
      <Link to={`/alarms/a/${encodeURIComponent(x.state.alarm_id)}`} className="block max-w-64 truncate text-xs text-link hover:underline">{x.state.alarm_title}</Link>
    </>
  );
}

function Noticed({ x, over }: { x: Sign; over: boolean }) {
  const t = useET();
  if (x.noticed === null) return <span className={over && appeared(x) ? "font-medium text-bad" : "text-fg-muted"}>{over && appeared(x) ? t("notNoticed") : "–"}</span>;
  const names = [x.state.noticed_by && t("by", { who: who(x.state.noticed_by) }), x.state.marked_by && t("markedBy", { who: who(x.state.marked_by) })].filter(Boolean);
  return (
    <>
      <span className="tabular-nums">{span(x.noticed)}</span>
      <span className="block text-xs text-fg-muted">{names.join(", ")}</span>
    </>
  );
}

function NoticedDialog({ runId, x, onClose }: { runId: string; x: Sign; onClose: () => void }) {
  const t = useET();
  const zone = useInputZone();
  const change = useChangeStep(runId);
  const [now] = useState(() => new Date().toISOString());
  const [at, setAt] = useState(() => zone.show(x.state.noticed_at ?? now));
  const [typed, setTyped] = useState(false);
  const [by, setBy] = useState(x.state.noticed_by);
  return (
    <Dialog
      open title={t("noticedTitle")} description={t("noticedBody")} onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" loading={change.isPending} disabled={!zone.iso(at)} onClick={() => change.mutate({ step: x.step.id, action: "noticed", at: typed ? zone.iso(at) : (x.state.noticed_at ?? now), ...(by.trim() ? { by: by.trim() } : {}) }, { onSuccess: onClose })}>{t("save")}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t("when", { zone: zone.name })}><Input type="datetime-local" value={at} onChange={(e) => { setAt(e.target.value); setTyped(true); }} /></Field>
        <Field label={t("who")} hint={t("whoHint")}><Input value={by} maxLength={200} onChange={(e) => setBy(e.target.value)} /></Field>
        <ErrorNote error={change.error} />
      </div>
    </Dialog>
  );
}
