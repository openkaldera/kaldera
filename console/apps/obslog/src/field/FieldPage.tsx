/**
 * Writing observations where there is no signal. The page opens without a connection or a session; notes stay on the
 * device and are sent when both are back. It is shown outside the console's frame, so it must not use the shell.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, CloudOff, LocateFixed, Pencil, RotateCw, Trash2, Wifi, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { inputZone, useDisplayZone } from "@openkaldera/app-sdk";
import { ExerciseBanner, useMe, usePlatformPermissions, useSession } from "@openkaldera/sdk";
import { Alert, Badge, Button, buttonClass, Card, ConfirmDialog, Loading, Logo, useNow, usePageTitle } from "@openkaldera/ui";
import { ok, usePosts, useVolcanoes } from "../api/hooks";
import type { EntryInput, Position } from "../api/schemas";
import { photoData } from "../document/shrink";
import { blank, EntryFields } from "../log/EntryFields";
import { op } from "../shared/paths";
import { fmt, useOT, type OT } from "../text";
import { newNoteId, notes as store, useNotes, type FieldNote, type NotePhoto } from "./outbox";
import { keepPage, pageKept, readPrepared, writePrepared, type Prepared } from "./prepared";
import { sendNow, useOutcome, useSender } from "./send";

const PHOTOS = 6;

export function FieldPage() {
  const t = useOT();
  usePageTitle(t("fieldTitle"));
  const { token } = useSession();
  const { prepared, mayWrite, loading } = usePrepared(!!token);
  const kept = useKept();
  const online = useOnline();
  const outcome = useOutcome();
  const { notes, failed } = useNotes();
  useSender();
  useInstallable();

  const mine = (notes ?? []).filter((n) => n.author === prepared?.person);
  const unsent = (n: FieldNote) => n.state === "waiting" || n.state === "refused";
  const others = (notes ?? []).filter((n) => n.author !== prepared?.person && unsent(n)).length;
  const connected = online && outcome !== "unreachable";

  return (
    <div className="min-h-full bg-canvas">
      <ExerciseBanner />
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <Logo size={28} decorative />
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-fg">{t("fieldTitle")}</h1>
        <span role="status">
          <Badge tone={connected ? "ok" : "warn"}>
            {connected ? <Wifi aria-hidden className="size-3.5" /> : <CloudOff aria-hidden className="size-3.5" />}
            {t(connected ? "fieldConnected" : "fieldNoSignal")}
          </Badge>
        </span>
      </header>
      <main id="main" className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-4">
        {(failed || !store.lasting) && <Alert type="error">{t("fieldNoStorage")}</Alert>}
        {!token && mine.some((n) => n.state === "waiting") && (
          <Alert type="warning" action={<a href="/sign-in" className={buttonClass("secondary")}>{t("fieldSignIn")}</a>}>
            {t("fieldSignInToSend")}
          </Alert>
        )}
        {!prepared ? (
          loading ? (
            <Loading label={t("loading")} />
          ) : (
            <Alert type="info" header={t("fieldPrepareTitle")} action={!token && <a href="/sign-in" className={buttonClass("primary")}>{t("fieldSignIn")}</a>}>
              {t(token && mayWrite === false ? "fieldNotAllowed" : "fieldPrepareBody")}
            </Alert>
          )
        ) : mayWrite === false ? (
          <Alert type="info">{t("fieldNotAllowed")}</Alert>
        ) : (
          notes && (
            <>
              <p className="text-sm text-fg-muted">{t(kept ? "fieldReady" : "fieldNotReady", { who: prepared.person })}</p>
              <Writer key={prepared.person} prepared={prepared} notes={mine} />
            </>
          )
        )}
        {others > 0 && <p className="text-sm text-fg-muted">{t("fieldOthers", { count: others })}</p>}
        {/* A full load: pages outside this one need the newest release. */}
        <p className="pb-6 text-sm"><a href={op()} className="text-link hover:underline">{t("fieldOpenLog")}</a></p>
      </main>
    </div>
  );
}

type Draft = Pick<FieldNote, "id" | "input" | "photos">;
const fresh = (post: string): Draft => ({ id: newNoteId(), input: blank(post), photos: [] });

function Writer({ prepared, notes }: { prepared: Prepared; notes: FieldNote[] }) {
  const t = useOT();
  const { person, posts } = prepared;
  const [draft, setDraft] = useState<Draft>(() => notes.find((n) => n.state === "draft") ?? fresh(notes[0]?.input.post_id ?? posts[0]!.id));
  const [touched, setTouched] = useState(() => notes.some((n) => n.state === "draft"));
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const top = useRef<HTMLFormElement>(null);
  const v = draft.input;
  const post = posts.find((p) => p.id === v.post_id);
  const zone = inputZone(useDisplayZone(post?.timezone));

  const change = (next: (d: Draft) => Draft) => {
    setTouched(true);
    setDraft(next);
  };
  const setInput = (next: EntryInput | ((x: EntryInput) => EntryInput)) => change((d) => ({ ...d, input: typeof next === "function" ? next(d.input) : next }));
  const setPhotos = (next: (p: NotePhoto[]) => NotePhoto[]) => change((d) => ({ ...d, photos: next(d.photos) }));

  // An untouched form keeps the present time; the first choice fixes it.
  const now = useNow(30_000);
  useEffect(() => {
    const { observed_at } = blank("");
    if (!touched) setDraft((d) => (d.input.observed_at === observed_at ? d : { ...d, input: { ...d.input, observed_at } }));
  }, [now, touched]);

  const noteOf = (d: Draft, state: "draft" | "waiting"): FieldNote => ({ ...d, author: person, state, written_at: new Date().toISOString(), tried: false, error: "", sent: null });
  const closed = useRef(false);
  const keepDraft = (d: Draft) => void store.put(noteOf(d, "draft")).catch(() => setProblem(t("fieldKeepFailed")));
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => {
    if (!touched) return;
    closed.current = false;
    const timer = setTimeout(() => !closed.current && keepDraft(draft), 400);
    return () => clearTimeout(timer);
  }, [draft, touched]); // eslint-disable-line react-hooks/exhaustive-deps
  // A phone may close the page at once when it is put away.
  useEffect(() => {
    const hide = () => document.visibilityState === "hidden" && touched && !closed.current && keepDraft(latest.current);
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [touched]); // eslint-disable-line react-hooks/exhaustive-deps

  const restart = () => {
    setDraft(fresh(v.post_id));
    setTouched(false);
    setProblem("");
  };
  const save = async () => {
    setSaving(true);
    closed.current = true;
    try {
      await store.put(noteOf(draft, "waiting"));
      restart();
      void sendNow();
    } catch {
      closed.current = false;
      setProblem(t("fieldKeepFailed"));
    } finally {
      setSaving(false);
    }
  };
  const discard = async () => {
    closed.current = true;
    setClearing(false);
    await store.remove(draft.id).catch(() => undefined);
    restart();
  };
  const edit = async (n: FieldNote) => {
    const open = await store.update(n.id, (x) => (x.tried || (x.state !== "waiting" && x.state !== "refused") ? null : { ...x, state: "draft", error: "" })).catch(() => null);
    if (!open) return;
    setDraft({ id: open.id, input: open.input, photos: open.photos });
    setTouched(true);
    top.current?.scrollIntoView?.({ block: "start" });
  };
  const missingColour = v.plume.observed && !v.plume.colour;

  return (
    <>
      <form
        ref={top}
        className="flex scroll-mt-20 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <EntryFields value={v} onChange={setInput} posts={posts} zone={zone}>
          <PhotoPicker photos={draft.photos} onChange={setPhotos} />
          <PositionPicker position={v.position} onChange={(position) => setInput((x) => ({ ...x, position }))} />
        </EntryFields>
        {problem && <Alert type="error">{problem}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" size="lg" loading={saving} disabled={missingColour || !post} disabledReason={missingColour ? t("needColour") : t("choosePost")}>
            {t("fieldSave")}
          </Button>
          {touched && <Button size="lg" onClick={() => setClearing(true)}>{t("fieldClear")}</Button>}
        </div>
      </form>
      <Kept notes={notes.filter((n) => n.state !== "draft")} prepared={prepared} busy={touched} onEdit={(n) => void edit(n)} />
      <ConfirmDialog open={clearing} title={t("fieldClearTitle")} description={t("fieldClearBody")} confirmLabel={t("fieldClear")} cancelLabel={t("cancel")} onCancel={() => setClearing(false)} onConfirm={() => void discard()} />
    </>
  );
}

function PhotoPicker({ photos, onChange }: { photos: NotePhoto[]; onChange: (next: (p: NotePhoto[]) => NotePhoto[]) => void }) {
  const t = useOT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const add = async (files: File[]) => {
    setBusy(true);
    setFailed(false);
    for (const f of files.slice(0, PHOTOS - photos.length)) {
      try {
        const data = await photoData(f);
        onChange((p) => (p.length < PHOTOS ? [...p, { data, id: null }] : p));
      } catch {
        setFailed(true);
      }
    }
    setBusy(false);
  };
  const full = photos.length >= PHOTOS;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-fg">{t("framesTitle")}</legend>
      {photos.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <li key={i} className="relative">
              <img src={`data:image/jpeg;base64,${p.data}`} alt={t("fieldPhotoN", { n: i + 1 })} className="h-24 w-32 rounded-md object-cover" />
              <button type="button" onClick={() => onChange((x) => x.filter((_, k) => k !== i))} aria-label={t("fieldRemovePhotoN", { n: i + 1 })} className="absolute end-1 top-1 flex size-9 items-center justify-center rounded-full border border-line bg-surface text-fg shadow-float focus-visible:outline-2 focus-visible:outline-accent">
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={t("fieldAddPhoto")}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void add(files);
        }}
      />
      <Button size="lg" loading={busy} disabled={full} disabledReason={t("framesMax")} onClick={() => input.current?.click()}>
        <Camera aria-hidden className="size-4" />
        {t("fieldAddPhoto")}
      </Button>
      {failed && <p role="alert" className="mt-2 text-sm text-bad">{t("fieldPhotoFailed")}</p>}
    </fieldset>
  );
}

function PositionPicker({ position, onChange }: { position: Position | null; onChange: (p: Position | null) => void }) {
  const t = useOT();
  const [state, setState] = useState<"" | "finding" | "denied" | "failed">("");
  const find = () => {
    if (!("geolocation" in navigator)) return setState("failed");
    setState("finding");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setState("");
        onChange({ lat: coords.latitude, lon: coords.longitude, accuracy_m: Math.round(coords.accuracy) });
      },
      (e) => setState(e.code === e.PERMISSION_DENIED ? "denied" : "failed"),
      { enableHighAccuracy: true, timeout: 60_000, maximumAge: 30_000 },
    );
  };
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-fg">{t("fieldPosition")}</legend>
      <p className="mb-2 text-xs text-fg-muted">{t("fieldPositionHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        {position && <span className="text-sm tabular-nums text-fg">{positionText(t, position)}</span>}
        <Button size="lg" loading={state === "finding"} onClick={find}>
          <LocateFixed aria-hidden className="size-4" />
          {t(position ? "fieldPositionAgain" : "fieldAddPosition")}
        </Button>
        {position && <Button size="lg" variant="ghost" onClick={() => onChange(null)}>{t("fieldRemovePosition")}</Button>}
      </div>
      {(state === "denied" || state === "failed") && <p role="alert" className="mt-2 text-sm text-bad">{t(state === "denied" ? "fieldPositionDenied" : "fieldPositionFailed")}</p>}
    </fieldset>
  );
}

const positionText = (t: OT, p: Position) =>
  p.accuracy_m === null ? t("positionPlain", { lat: fmt.num(p.lat, 5), lon: fmt.num(p.lon, 5) }) : t("positionWithin", { lat: fmt.num(p.lat, 5), lon: fmt.num(p.lon, 5), m: fmt.num(p.accuracy_m) });

const TONE = { draft: "neutral", waiting: "warn", refused: "bad", sent: "ok" } as const;

function Kept({ notes, prepared, busy, onEdit }: { notes: FieldNote[]; prepared: Prepared; busy: boolean; onEdit: (n: FieldNote) => void }) {
  const t = useOT();
  const [removing, setRemoving] = useState<FieldNote | null>(null);
  const again = (n: FieldNote) => void store.update(n.id, (x) => (x.state === "refused" ? { ...x, state: "waiting", error: "" } : null)).then(() => sendNow(), () => undefined);
  return (
    <section aria-labelledby="kept-title">
      <h2 id="kept-title" className="mb-2 text-base font-semibold text-fg">{t("fieldKeptTitle")}</h2>
      <Card>
        {notes.length === 0 ? (
          <p className="px-4 py-3 text-sm text-fg-muted">{t("fieldKeptNone")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {notes.map((n) => {
              const post = prepared.posts.find((p) => p.id === n.input.post_id);
              const when = fmt.dateTime(n.input.observed_at, post?.timezone);
              const name = t("fieldNoteOf", { post: post?.display_name ?? n.input.post_id, time: when });
              return (
                <li key={n.id} className="flex flex-col gap-2 px-4 py-3">
                  <p className="flex flex-wrap items-center gap-2 text-sm text-fg">
                    <span className="font-semibold">{when}</span>
                    <span>{post?.display_name ?? n.input.post_id}</span>
                    <Badge tone={TONE[n.state]}>{t(n.state === "sent" ? "noteSent" : n.state === "refused" ? "noteRefused" : "noteWaiting")}</Badge>
                    {n.photos.length > 0 && <span className="text-fg-muted">{t("chipPhotos", { count: n.photos.length })}</span>}
                  </p>
                  {n.input.notes && <p className="line-clamp-2 text-sm text-fg-muted">{n.input.notes}</p>}
                  {n.error && <p className="text-sm text-bad">{n.error}</p>}
                  {n.sent?.late && <p className="text-sm text-fg-muted">{t("lateHint")}</p>}
                  {n.sent ? (
                    <a href={op(`shifts/${encodeURIComponent(n.sent.shift_id)}`)} className="text-sm text-link hover:underline">{t("fieldOpenShift")}</a>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {n.state === "refused" && (
                        <Button aria-label={`${t("fieldSendAgain")}: ${name}`} onClick={() => again(n)}>
                          <RotateCw aria-hidden className="size-4" />
                          {t("fieldSendAgain")}
                        </Button>
                      )}
                      {!n.tried && (
                        <Button aria-label={`${t("fieldEdit")}: ${name}`} disabled={busy} disabledReason={t("fieldEditBusy")} onClick={() => onEdit(n)}>
                          <Pencil aria-hidden className="size-4" />
                          {t("fieldEdit")}
                        </Button>
                      )}
                      <Button variant="ghost" aria-label={`${t("fieldDelete")}: ${name}`} onClick={() => setRemoving(n)}>
                        <Trash2 aria-hidden className="size-4" />
                        {t("fieldDelete")}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <ConfirmDialog
        open={!!removing}
        title={t("fieldDeleteTitle")}
        description={t(removing?.tried ? "fieldDeleteTried" : "fieldDeleteBody")}
        confirmLabel={t("fieldDelete")}
        cancelLabel={t("cancel")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          void store.remove(removing!.id).catch(() => undefined);
          setRemoving(null);
        }}
      />
    </section>
  );
}

/** What the page needs, from the services when they answer and from this device when they do not. */
function usePrepared(signedIn: boolean): { prepared: Prepared | null; mayWrite: boolean | null; loading: boolean } {
  const [held, setHeld] = useState(readPrepared);
  const me = useMe(signedIn);
  const posts = usePosts(signedIn ? undefined : "");
  const volcanoes = useVolcanoes(signedIn);
  const perms = usePlatformPermissions(signedIn ? ["obslog.log.write"] : []);
  const mayWrite = !signedIn || perms.pending || perms.error ? null : perms.can("obslog.log.write");
  const person = me.data?.subject;
  useEffect(() => {
    if (!person || !posts.data || !volcanoes.data || !mayWrite) return;
    const zones = new Map(volcanoes.data.map((v) => [v.id, v.timezone]));
    const active = posts.data.filter((p) => p.active).map((p) => ({ id: p.id, display_name: p.display_name, timezone: zones.get(p.volcano) ?? "UTC" }));
    if (active.length === 0) return;
    const next = { person, posts: active };
    writePrepared(next);
    setHeld((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, [person, posts.data, volcanoes.data, mayWrite]);
  // Another person's session on this phone: their own notes, never the last person's.
  const prepared = person && held && held.person !== person ? null : held;
  return { prepared, mayWrite, loading: signedIn && navigator.onLine && (me.isLoading || posts.isLoading || volcanoes.isLoading || perms.pending) };
}

/** Whether the page itself is on this device. Opening it with a signal keeps it. */
function useKept(): boolean {
  const [kept, setKept] = useState(false);
  useEffect(() => {
    let on = true;
    void pageKept().then((k) => on && setKept(k));
    void keepPage().then((k) => on && k && setKept(true));
    return () => {
      on = false;
    };
  }, []);
  return kept;
}

function useOnline(): boolean {
  const qc = useQueryClient();
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const look = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) void qc.invalidateQueries({ queryKey: ok.all });
    };
    window.addEventListener("online", look);
    window.addEventListener("offline", look);
    return () => {
      window.removeEventListener("online", look);
      window.removeEventListener("offline", look);
    };
  }, [qc]);
  return online;
}

/** Lets the phone put this page on its home screen. Only here, so that the console itself does not open on it. */
function useInstallable() {
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "manifest";
    link.href = "/field.webmanifest";
    document.head.append(link);
    return () => link.remove();
  }, []);
}
