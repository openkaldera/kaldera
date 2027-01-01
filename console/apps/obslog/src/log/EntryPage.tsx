/**
 * Writing an observation, made for a phone at the post: big choices instead of typing, the drawing of what the post
 * sees updating as it is filled, and the camera frame nearest the time attached as the photo.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Trash2 } from "lucide-react";
import { inputZone, useDisplayZone, useNotify } from "@openkaldera/app-sdk";
import { ApiError, AssistantDraftNotice, useAssistantDraft, useMe, useUnsaved, type AssistantDraftState } from "@openkaldera/sdk";
import { Alert, Button, Card, ConfirmDialog, ErrorState, IconButton, Loading, PageHeader } from "@openkaldera/ui";
import { useDeleteEntry, useEntry, usePosts, useSaveEntry, useVolcanoes } from "../api/hooks";
import type { Entry, EntryInput, FirstSent } from "../api/schemas";
import { newNoteId, notes } from "../field/outbox";
import { sendNow } from "../field/send";
import { FramePicker } from "../shared/Frames";
import { op } from "../shared/paths";
import { fmt, useOT } from "../text";
import { VolcanoView } from "../visual/VolcanoView";
import { entryFromDraft } from "./assistantDraft";
import { blank, EntryFields } from "./EntryFields";

export function EntryPage() {
  const t = useOT();
  const { id = "" } = useParams();
  const editing = useEntry(id || null);
  const assistant = useAssistantDraft("obslog_entry");
  const fromAssistant = !id && assistant.id ? assistant : null;
  if ((id && editing.isPending) || fromAssistant?.loading) return <Loading label={t("loading")} />;
  if (id && editing.isError) return <ErrorState error={editing.error} onRetry={() => editing.refetch()} />;
  return <EntryForm key={id || "new"} id={id || null} initial={editing.data ?? null} assistant={fromAssistant} />;
}

const inputOf = (e: Entry): EntryInput => ({
  post_id: e.post_id,
  observed_at: e.observed_at,
  weather: e.weather,
  visibility: e.visibility,
  visibility_km: e.visibility_km,
  summit: e.summit,
  plume: e.plume,
  activity: e.activity,
  incandescence: e.incandescence,
  sounds: e.sounds,
  notes: e.notes,
  frames: e.frames,
  photos: e.photos,
  position: e.position,
});

function EntryForm({ id, initial, assistant }: { id: string | null; initial: Entry | null; assistant: AssistantDraftState | null }) {
  const t = useOT();
  const notify = useNotify();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const posts = usePosts();
  const save = useSaveEntry();
  const del = useDeleteEntry();
  const [v, setV] = useState<EntryInput>(() => (initial ? inputOf(initial) : blank(params.get("post") ?? "")));
  const [start] = useState(v);
  const [done, setDone] = useState(false);
  useUnsaved(!done && JSON.stringify(v) !== JSON.stringify({ ...start, post_id: v.post_id }));
  const filled = useRef(false);
  // The assistant's draft fills the new form once the posts are known; saving stays the person's.
  useEffect(() => {
    if (!assistant?.draft || !posts.data || filled.current) return;
    filled.current = true;
    const ids = posts.data.filter((p) => p.active).map((p) => p.id);
    setV((x) => entryFromDraft(assistant.draft!.fields, x, ids));
  }, [assistant?.draft, posts.data]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const active = useMemo(() => (posts.data ?? []).filter((p) => p.active || p.id === v.post_id), [posts.data, v.post_id]);
  const post = active.find((p) => p.id === v.post_id) ?? null;
  const volcanoes = useVolcanoes();
  const zone = inputZone(useDisplayZone(volcanoes.data?.find((x) => x.id === post?.volcano)?.timezone));
  useEffect(() => {
    if (!v.post_id && active[0]) setV((x) => (x.post_id ? x : { ...x, post_id: active[0]!.id }));
  }, [active, v.post_id]);

  const set = (patch: Partial<EntryInput>) => setV((x) => ({ ...x, ...patch }));
  const back = () => navigate(post ? op(`?volcano=${encodeURIComponent(post.volcano)}`) : op());
  // Leaving waits a render, so that the console does not ask about text that was just saved.
  useEffect(() => {
    if (done) back();
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  const locked = !!initial?.signed;
  const missingColour = v.plume.observed && !v.plume.colour;

  // The same observation saved again, or kept on the device, carries the id of the first attempt, whose answer may have been lost.
  const attempt = useRef<(FirstSent & { of: string }) | null>(null);
  const firstSent = (): FirstSent => {
    const of = JSON.stringify(v);
    if (attempt.current?.of !== of) attempt.current = { of, client_id: newNoteId(), written_at: new Date().toISOString() };
    return { client_id: attempt.current.client_id, written_at: attempt.current.written_at };
  };

  const submit = () => {
    const input = id ? (({ post_id: _p, ...rest }) => rest)(v) : { ...v, ...firstSent() };
    save.mutate(
      { id, input },
      {
        onSuccess: () => {
          notify({ type: "success", header: t(id ? "entrySaved" : "entryAdded") });
          setDone(true);
        },
      },
    );
  };

  const me = useMe();
  const author = me.data?.subject;
  const [keepFailed, setKeepFailed] = useState(false);
  const unreachable = !id && !!author && save.error instanceof ApiError && save.error.status === 0;
  const keep = async () => {
    try {
      if (!notes.lasting) throw new Error("nothing lasts here");
      const { client_id, written_at } = firstSent();
      await notes.put({ id: client_id, author: author!, state: "waiting", input: v, photos: [], written_at, tried: true, error: "", sent: null });
      void sendNow();
      notify({ type: "success", header: t("keptOnDevice") });
      setDone(true);
    } catch {
      setKeepFailed(true);
    }
  };

  if (posts.isPending) return <Loading label={t("loading")} />;
  if (posts.isError) return <ErrorState error={posts.error} onRetry={() => posts.refetch()} />;

  return (
    <>
      <PageHeader title={t(id ? "editEntryTitle" : "newEntryTitle")} description={t("entryDescription")} />
      {locked && (
        <div className="mb-4">
          <Alert type="info">{t("entryLocked")}</Alert>
        </div>
      )}
      {assistant && (
        <div className="mb-4">
          <AssistantDraftNotice state={assistant} />
        </div>
      )}
      <form
        className="grid items-start gap-4 pb-24 lg:pb-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={locked} className="order-2 flex min-w-0 flex-col gap-4 lg:order-1">
          <EntryFields value={v} onChange={setV} posts={active} postFixed={!!id} zone={zone}>
            <FramePicker at={v.observed_at} frames={v.frames} onChange={(frames) => set({ frames })} preferred={post?.camera_sid || undefined} />
          </EntryFields>
        </fieldset>

        <div className="order-1 flex flex-col gap-4 lg:sticky lg:top-4 lg:order-2">
          <Card>
            <div className="px-4 pt-3">
              <h2 className="text-sm font-semibold text-fg">{t("previewTitle")}</h2>
              <p className="text-xs text-fg-muted">{post ? t("previewHint", { post: post.display_name, time: fmt.dateTime(v.observed_at) }) : t("choosePost")}</p>
            </div>
            <div className="px-2 pb-2">{post && <VolcanoView postName={post.display_name} azimuth={post.view_azimuth_deg} view={v} height={240} />}</div>
          </Card>
          <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0">
            {save.isError && (
              <div className="mb-2">
                <ErrorState error={save.error} />
                {unreachable && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-fg">
                    {t(keepFailed ? "keepFailed" : "keepOffer")}
                    {!keepFailed && <Button onClick={() => void keep()}>{t("keepOnDevice")}</Button>}
                  </div>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" size="lg" loading={save.isPending} disabled={locked || !v.post_id || missingColour} disabledReason={missingColour ? t("needColour") : locked ? t("entryLocked") : undefined}>
                {t(id ? "saveEntry" : "addEntry")}
              </Button>
              <Button size="lg" onClick={back}>
                {t("cancel")}
              </Button>
              {id && !locked && (
                <IconButton label={t("deleteEntry")} icon={Trash2} variant="ghost" size="lg" onClick={() => setConfirmDelete(true)} className="ms-auto" />
              )}
            </div>
          </div>
        </div>
      </form>
      <ConfirmDialog
        open={confirmDelete}
        title={t("deleteEntryTitle")}
        description={t("deleteEntryBody")}
        confirmLabel={t("deleteEntry")}
        cancelLabel={t("cancel")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          del.mutate(id!, {
            onSuccess: () => {
              notify({ type: "success", header: t("entryDeleted") });
              setDone(true);
            },
          })
        }
      />
    </>
  );
}
