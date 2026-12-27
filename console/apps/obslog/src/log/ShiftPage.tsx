/** One shift at one post: its observations in time order, each drawn, and signing it, after which nothing in it changes. */
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Lock, PenLine, Plus } from "lucide-react";
import { useNotify } from "@openkaldera/app-sdk";
import { useRecordVolcano } from "@openkaldera/registry";
import { Badge, Button, buttonClass, Card, ConfirmDialog, EmptyState, ErrorState, FormField, Loading, PageHeader, Textarea, useNow } from "@openkaldera/ui";
import { usePosts, useShift, useSignShift, useVolcanoes } from "../api/hooks";
import { op } from "../shared/paths";
import { usePerms } from "../shared/perms";
import { fmt, useOT } from "../text";
import { EntryRow } from "./EntryRow";

export function ShiftPage() {
  const t = useOT();
  const notify = useNotify();
  const perms = usePerms();
  const now = useNow(60_000);
  const { id = "" } = useParams();
  const q = useShift(id);
  useRecordVolcano(q.data?.volcano);
  const posts = usePosts(q.data?.volcano || undefined);
  const volcanoes = useVolcanoes();
  const sign = useSignShift();
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");

  if (q.isPending || volcanoes.isPending) return <Loading label={t("loading")} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (volcanoes.isError) return <ErrorState error={volcanoes.error} onRetry={() => volcanoes.refetch()} />;
  const s = q.data;
  const post = (posts.data ?? []).find((p) => p.id === s.post_id);
  const tz = volcanoes.data?.find((v) => v.id === s.volcano)?.timezone ?? "UTC";
  const canWrite = perms.can("obslog.log.write");
  const signed = s.status === "signed";
  const started = Date.parse(s.start) <= now;
  const entries = [...s.entries].sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
  const name = post?.display_name ?? s.post_id;

  return (
    <>
      <PageHeader
        title={t("shiftTitle", { post: name, date: fmt.date(s.start, tz) })}
        description={t("shiftRange", { from: fmt.dateTime(s.start, tz), to: fmt.time(s.end, tz) })}
        actions={
          canWrite &&
          !signed && (
            <>
              <Link to={op(`log/new?post=${encodeURIComponent(s.post_id)}`)} className={buttonClass("secondary")}>
                <Plus aria-hidden className="size-4" />
                {t("addObservation")}
              </Link>
              <Button variant="primary" onClick={() => setOpen(true)} disabled={!started || entries.length === 0} disabledReason={!started ? t("shiftNotStarted") : entries.length === 0 ? t("shiftEmpty") : undefined}>
                <PenLine aria-hidden className="size-4" />
                {t("signShift")}
              </Button>
            </>
          )
        }
        meta={
          <>
            {signed ? (
              <span className="inline-flex min-w-0 items-start gap-1.5 font-medium text-ok">
                <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 break-words">{t("shiftSignedAt", { who: s.signed_by, time: fmt.dateTime(s.signed_at ?? s.end, tz) })}</span>
              </span>
            ) : (
              <Badge tone={Date.parse(s.end) < now ? "warn" : "info"}>{t(Date.parse(s.end) < now ? "shiftUnsigned" : "shiftOpen")}</Badge>
            )}
            <span className="text-fg-muted">{t("entryCount", { count: entries.length })}</span>
            {s.observers.length > 0 && <span className="text-fg-muted">{t("observersList", { names: s.observers.join(", ") })}</span>}
          </>
        }
      />
      {signed && s.sign_comment && (
        <section className="mb-[var(--d-gap)] rounded-xl bg-surface p-4">
          <h2 className="text-sm font-semibold text-fg">{t("signCommentTitle")}</h2>
          <p className="type-measure mt-1 whitespace-pre-wrap text-sm text-fg">{s.sign_comment}</p>
        </section>
      )}
      {posts.isError && (
        <div className="mb-[var(--d-gap)]">
          <ErrorState error={posts.error} onRetry={() => posts.refetch()} />
        </div>
      )}
      <Card>
        {entries.length === 0 ? (
          <EmptyState title={t("shiftEmpty")} description={t("shiftEmptyBody")} />
        ) : (
          <ol className="divide-y divide-line">
            {entries.map((e) => (
              <li key={e.id}>
                <EntryRow entry={e} postName={name} azimuth={post?.view_azimuth_deg} tz={tz} canWrite={canWrite} inShift />
              </li>
            ))}
          </ol>
        )}
      </Card>
      <ConfirmDialog
        open={open}
        tone="primary"
        title={t("signShiftTitle")}
        description={t("signShiftBody", { count: entries.length })}
        confirmLabel={t("signShift")}
        cancelLabel={t("cancel")}
        busy={sign.isPending}
        error={sign.error}
        onCancel={() => setOpen(false)}
        onConfirm={() =>
          sign.mutate(
            { id: s.id, comment },
            {
              onSuccess: () => {
                setOpen(false);
                notify({ type: "success", header: t("shiftSignedToast") });
              },
            },
          )
        }
      >
        <FormField label={t("signComment")} description={t("optional")}>
          <Textarea rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </>
  );
}
