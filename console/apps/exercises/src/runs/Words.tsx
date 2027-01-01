import { useState } from "react";
import { MessageSquarePlus } from "lucide-react";
import { formatDateTime } from "@openkaldera/app-sdk";
import { Button, Dialog, ErrorNote, Field, Input, Panel, Textarea } from "@openkaldera/ui";
import { useAddNote, useSendMessage, useWriteDebrief, type Run } from "../api";
import { useET } from "../messages";
import { clock, who } from "../shared";

/** Newest first while it runs, in order afterwards. */
const order = <T,>(r: Run, items: T[]) => (r.status === "running" ? [...items].reverse() : items);

function Line({ by, at, text }: { by: string; at: string; text: string }) {
  return (
    <li className="flex flex-col gap-0.5 text-sm">
      <span className="flex items-baseline justify-between gap-2"><strong className="min-w-0 break-words font-medium text-fg">{by}</strong><time dateTime={at} className="shrink-0 text-xs tabular-nums text-fg-muted">{clock(at)}</time></span>
      <span className="whitespace-pre-line break-words text-fg">{text}</span>
    </li>
  );
}

export function Messages({ r, control }: { r: Run; control: boolean }) {
  const t = useET();
  const [writing, setWriting] = useState(false);
  const add = control && r.status === "running" && <Button size="sm" onClick={() => setWriting(true)}><MessageSquarePlus aria-hidden className="size-4" />{t("sendMessage")}</Button>;
  return (
    <Panel title={t("messages")} actions={add}>
      <div className="px-4 pb-4 pt-1" aria-live={r.status === "running" ? "polite" : undefined}>
        {r.messages.length === 0 ? <p className="text-sm text-fg-muted">{t("noMessages")}</p> : <ol className="flex flex-col gap-4">{order(r, r.messages).map((m) => <Line key={m.id} by={m.from} at={m.at} text={m.text} />)}</ol>}
      </div>
      {writing && <MessageDialog runId={r.id} onClose={() => setWriting(false)} />}
    </Panel>
  );
}

function MessageDialog({ runId, onClose }: { runId: string; onClose: () => void }) {
  const t = useET();
  const send = useSendMessage(runId);
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  return (
    <Dialog
      open title={t("sendMessage")} description={t("sendMessageBody")} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={send.isPending} disabled={!from.trim() || !text.trim()} onClick={() => send.mutate({ from: from.trim(), text: text.trim() }, { onSuccess: onClose })}>{t("send")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <Field label={t("from")} hint={t("fromHint")}><Input value={from} maxLength={120} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label={t("text")}><Textarea value={text} maxLength={2000} rows={4} onChange={(e) => setText(e.target.value)} /></Field>
        <ErrorNote error={send.error} />
      </div>
    </Dialog>
  );
}

export function Notes({ r, write }: { r: Run; write: boolean }) {
  const t = useET();
  const add = useAddNote(r.id);
  const [text, setText] = useState("");
  return (
    <Panel title={t("notes")}>
      <div className="flex flex-col gap-4 px-4 pb-4 pt-1">
        {write && (
          <form className="no-print flex flex-col items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(text.trim(), { onSuccess: () => setText("") }); }}>
            <Textarea aria-label={t("addNote")} placeholder={t("notePlaceholder")} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" size="sm" loading={add.isPending} disabled={!text.trim()}>{t("addNote")}</Button>
            <ErrorNote error={add.error} />
          </form>
        )}
        {r.notes.length === 0 ? <p className="text-sm text-fg-muted">{t("noNotes")}</p> : <ol className="flex flex-col gap-4">{order(r, r.notes).map((n) => <Line key={n.id} by={who(n.by)} at={n.at} text={n.text} />)}</ol>}
      </div>
    </Panel>
  );
}

export function Debrief({ r, control }: { r: Run; control: boolean }) {
  const t = useET();
  const [open, setOpen] = useState(false);
  const d = r.debrief;
  const part = (title: string, text: string) => text && <div><h3 className="type-subheading text-fg">{title}</h3><p className="type-measure whitespace-pre-line break-words text-sm text-fg">{text}</p></div>;
  return (
    <Panel title={t("debrief")} actions={control && <span className="no-print"><Button size="sm" onClick={() => setOpen(true)}>{d.at ? t("editDebrief") : t("writeDebrief")}</Button></span>}>
      <div className="flex flex-col gap-3 px-4 pb-4 pt-1">
        {!d.at && <p className="text-sm text-fg-muted">{t(control ? "debriefEmpty" : "debriefNone")}</p>}
        {part(t("wentWell"), d.went_well)}
        {part(t("improve"), d.improve)}
        {d.at && <p className="text-xs text-fg-muted">{t("writtenBy", { who: who(d.by), when: formatDateTime(d.at) })}</p>}
      </div>
      {open && <DebriefDialog r={r} onClose={() => setOpen(false)} />}
    </Panel>
  );
}

function DebriefDialog({ r, onClose }: { r: Run; onClose: () => void }) {
  const t = useET();
  const save = useWriteDebrief(r.id);
  const [wentWell, setWentWell] = useState(r.debrief.went_well);
  const [improve, setImprove] = useState(r.debrief.improve);
  return (
    <Dialog
      open size="xl" title={t("debrief")} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate({ went_well: wentWell.trim(), improve: improve.trim() }, { onSuccess: onClose })}>{t("save")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <Field label={t("wentWell")}><Textarea rows={5} value={wentWell} maxLength={8000} onChange={(e) => setWentWell(e.target.value)} /></Field>
        <Field label={t("improve")}><Textarea rows={5} value={improve} maxLength={8000} onChange={(e) => setImprove(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Dialog>
  );
}
