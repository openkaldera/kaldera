import { useState, type FormEvent, type RefObject } from "react";
import { Link } from "react-router";
import { Button, Input, Panel, SegmentedControl } from "@openkaldera/ui";
import { useAddNote, type Note } from "./api";
import type { Happening } from "./model";
import { useET, volcanoLink, type Clock } from "./shared";

const FIRST = 12;

export function Happened({ items, since, missing, volcano, canNote, clock, inputRef }: { items: Happening[]; since: number; missing: string; volcano: string; canNote: boolean; clock: Clock; inputRef: RefObject<HTMLInputElement | null> }) {
  const t = useET();
  const [shown, setShown] = useState(FIRST);
  return (
    <Panel title={t("happened")} actions={<Link to={volcanoLink("/obslog", volcano)} className="text-sm text-link hover:underline">{t("fullLog")}</Link>} className="flex flex-col md:absolute md:inset-0">
      {canNote && <NoteForm volcano={volcano} inputRef={inputRef} />}
      {missing && <p className="px-4 py-2 text-sm text-warn">{t("happenedMissing", { parts: missing })}</p>}
      {items.length === 0 ? (
        <p className="px-4 pb-4 pt-1 text-sm text-fg-muted">{t("happenedNone", { time: clock(since) })}</p>
      ) : (
        <ul tabIndex={0} aria-label={t("happened")} className="min-h-0 flex-1 pb-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:overflow-y-auto">
          {items.slice(0, shown).map((h) => (
            <li key={h.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 px-4 py-2">
              <time dateTime={h.at} className="text-sm tabular-nums text-fg-muted">{clock(h.at)}</time>
              <div className="min-w-0">
                <p className="break-words text-sm text-fg">{h.text}</p>
                <p className="text-sm text-fg-muted">
                  <span className={h.kind === "alarm" ? "text-bad" : undefined}>{t(`kind_${h.kind}`)}</span>
                  {h.who && ` · ${h.who}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > shown && (
        <div className="p-2 text-center">
          <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + 30)}>{t("happenedMore", { count: Math.min(30, items.length - shown) })}</Button>
        </div>
      )}
    </Panel>
  );
}

function NoteForm({ volcano, inputRef }: { volcano: string; inputRef: RefObject<HTMLInputElement | null> }) {
  const t = useET();
  const [kind, setKind] = useState<Note["kind"]>("seen");
  const [text, setText] = useState("");
  const add = useAddNote(volcano);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() && !add.isPending) add.mutate({ kind, text: text.trim() }, { onSuccess: () => setText("") });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 px-4 pb-3 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="eruption-note" className="text-sm text-fg-muted">{t("noteLabel")}</label>
        <SegmentedControl label={t("noteKind")} value={kind} onChange={setKind} options={[{ value: "seen", label: t("noteSeen") }, { value: "decided", label: t("noteDecided") }]} />
      </div>
      <div className="flex items-center gap-2">
        <Input id="eruption-note" ref={inputRef} value={text} maxLength={500} autoComplete="off" className="max-sm:h-11" onChange={(e) => { setText(e.target.value); if (add.isSuccess) add.reset(); }} />
        <Button type="submit" className="max-sm:h-11" loading={add.isPending}>{t("noteAdd")}</Button>
      </div>
      <p role="status" className="text-sm text-ok empty:hidden">{add.isSuccess ? t("noteAdded") : ""}</p>
      {add.error && <p role="alert" className="text-sm font-medium text-bad">{t("noteFailed", { message: add.error.message })}</p>}
    </form>
  );
}
