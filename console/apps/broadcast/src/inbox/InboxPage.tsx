import { Link, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { Ban, CheckCheck, HelpCircle, Inbox, MessageSquare, type LucideIcon } from "lucide-react";
import { useNotify } from "@openkaldera/app-sdk";
import { Button, EmptyState, ErrorState, errorSummary, Loading, PageHeader, Pager, Select, usePaged } from "@openkaldera/ui";
import { useHandleReply, useReplies } from "../api/hooks";
import { REPLY_KINDS, type Reply, type ReplyKind } from "../api/schemas";
import { ListPanel, StageFilter } from "../shared/list";
import { usePerms } from "../shared/perms";
import { Avatar, CHANNEL_HUE, CHANNEL_ICON } from "../shared/ui";
import { fmt, useBT } from "../text";

const KIND: Record<ReplyKind, { icon: LucideIcon; cls: string }> = {
  ack: { icon: CheckCheck, cls: "text-ok" },
  stop: { icon: Ban, cls: "text-bad" },
  question: { icon: HelpCircle, cls: "text-info" },
  other: { icon: MessageSquare, cls: "text-fg-muted" },
};

export function InboxPage() {
  const t = useBT();
  const replies = useReplies();
  const [params, setParams] = useSearchParams();
  const kind = (params.get("kind") ?? "") as ReplyKind | "";
  const show = params.get("show") ?? "open";
  const all = replies.data ?? [];
  const pool = all.filter((r) => show === "all" || !r.handled);
  const list = pool.filter((r) => !kind || r.kind === kind);
  const { rows, pager } = usePaged(list, `${kind}|${show}`, 25);
  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );
  return (
    <>
      <PageHeader title={t("inboxTitle")} />
      {replies.isPending ? (
        <Loading />
      ) : replies.isError ? (
        <ErrorState error={replies.error} onRetry={() => replies.refetch()} />
      ) : (
        <ListPanel
          label={t("inboxTitle")}
          stages={<StageFilter label={t("repliesByKind")} all={pool.length} value={kind} onChange={(v) => set("kind", v)} stages={REPLY_KINDS.map((k) => ({ key: k, label: t(`rk_${k}`), count: pool.filter((r) => r.kind === k).length }))} />}
          filters={
            <Select
              width="auto"
              aria-label={t("showReplies")}
              value={show}
              onChange={(e) => set("show", e.target.value === "open" ? "" : e.target.value)}
              options={[
                { value: "open", label: t("showOpen") },
                { value: "all", label: t("showAll") },
              ]}
            />
          }
        >
          {list.length === 0 ? (
            pool.length ? (
              <EmptyState icon={Inbox} title={t("noRepliesOfKind")} description={t("noRepliesOfKindBody")} />
            ) : (
              <EmptyState icon={Inbox} tone={all.length ? "ok" : "neutral"} title={all.length ? t("inboxClear") : t("noReplies")} description={all.length ? t("inboxClearBody") : t("noRepliesBody")} />
            )
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <ReplyRow key={r.id} r={r} />
              ))}
            </ul>
          )}
          {list.length > 0 && <Pager {...pager} noun={t("repliesNoun")} />}
        </ListPanel>
      )}
    </>
  );
}

function ReplyRow({ r }: { r: Reply }) {
  const t = useBT();
  const perms = usePerms();
  const notify = useNotify();
  const handle = useHandleReply();
  const K = KIND[r.kind];
  const Ch = CHANNEL_ICON[r.channel];
  return (
    <li className={clsx("flex flex-wrap items-start gap-3 px-4 py-3", r.handled && "opacity-70")}>
      <Avatar name={r.display_name || "?"} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Link to={`/broadcast/contacts/${r.contact_id}`} className="font-medium text-link hover:underline">
            {r.display_name || t("unknownPerson")}
          </Link>
          <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <Ch aria-hidden className="size-3.5" style={{ color: CHANNEL_HUE[r.channel] }} />
            {t(`ch_${r.channel}`)}
          </span>
          <span className={clsx("inline-flex items-center gap-1 text-xs font-medium", K.cls)}>
            <K.icon aria-hidden className="size-3.5" />
            {t(`rk_${r.kind}`)}
          </span>
          <time dateTime={r.received_at} className="text-xs text-fg-muted">
            {fmt.dateTime(r.received_at)}
          </time>
        </div>
        <p className="mt-1 rounded-lg bg-surface-2 px-3 py-1.5 text-sm text-fg">{r.text}</p>
        <p className="mt-1 text-xs text-fg-muted">
          {t("inReplyTo")}{" "}
          <Link to={`/broadcast/broadcasts/${r.broadcast_id}`} className="text-link hover:underline">
            {r.broadcast_title}
          </Link>
          {r.kind === "stop" && ` · ${t("stopApplied", { channel: t(`ch_${r.channel}`) })}`}
          {r.handled && r.handled_by && ` · ${t("handledBy", { who: r.handled_by })}`}
        </p>
      </div>
      {perms.can("broadcast.messages.create") && (
        <Button size="sm" variant={r.handled ? "ghost" : "secondary"} loading={handle.isPending} onClick={() => handle.mutate({ id: r.id, handled: !r.handled }, { onError: (e) => notify({ type: "error", header: errorSummary(e) }) })}>
          {r.handled ? t("reopen") : t("markHandled")}
        </Button>
      )}
    </li>
  );
}
