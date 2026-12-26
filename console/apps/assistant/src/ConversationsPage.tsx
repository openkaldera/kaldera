import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { BarChart3, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Settings, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { formatRelative, useNotify, useT } from "@openkaldera/app-sdk";
import { useVolcanoList, VOLCANO_PARAM } from "@openkaldera/registry/volcanoes";
import { useDebounced } from "@openkaldera/sdk";
import { Button, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, IconButton, Input, Loading, storedFold, storeFold, useLargeScreen, usePageTitle } from "@openkaldera/ui";
import { useConversation, useConversations, useDelete, useRename } from "./api";
import type { Conversation } from "./contract_gen";
import { Board } from "./Board";
import { Chat } from "./chat/Chat";
import { forget } from "./live";
import { assistantMessages } from "./messages";
import { PinContext, togglePin, usePins } from "./pins";

const FOLD = "assistant.conversations";
const DAY = 86_400_000;

/** Today, the last seven days, or older. */
export function ageGroup(updated: string, now: number): "groupToday" | "groupWeek" | "groupOlder" {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const at = Date.parse(updated);
  return at >= midnight ? "groupToday" : at >= midnight - 6 * DAY ? "groupWeek" : "groupOlder";
}

/**
 * The open conversation over the whole page, beside the list of all of them: search, rename, delete, open. A new one
 * starts with the first question. On small screens the list takes the page when asked for.
 */
export function ConversationsPage() {
  const t = useT(assistantMessages);
  const notify = useNotify();
  const navigate = useNavigate();
  const { id = null } = useParams();
  const large = useLargeScreen();
  const [folded, setFolded] = useState(() => storedFold(FOLD) === false);
  const [listOnSmall, setListOnSmall] = useState(false);
  const listOpen = large ? !folded : listOnSmall;
  const showList = (open: boolean) => {
    if (!large) return setListOnSmall(open);
    setFolded(!open);
    storeFold(FOLD, open);
  };
  const [params] = useSearchParams();
  const { volcanoes } = useVolcanoList();
  const asked = params.get(VOLCANO_PARAM);
  const volcano = volcanoes?.find((v) => v.id === asked) ?? (volcanoes?.length === 1 ? volcanoes[0]! : null);
  const address = (cid: string | null) => `/assistant${cid ? `/c/${encodeURIComponent(cid)}` : ""}${asked ? `?${VOLCANO_PARAM}=${encodeURIComponent(asked)}` : ""}`;
  const pins = usePins(id);
  const pinning = useMemo(() => (id && large ? { pinned: new Set(pins.map((b) => b.id)), toggle: (b: (typeof pins)[number]) => togglePin(id, b) } : null), [id, large, pins]);
  const [q, setQ] = useState("");
  const query = useDebounced(q.trim(), 300);
  const list = useConversations(query);
  const open = useConversation(id);
  const rename = useRename();
  const del = useDelete();
  const [renaming, setRenaming] = useState<Conversation | null>(null);
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  usePageTitle(open.data?.title ?? t("conversationsTitle"));
  useEffect(() => setTitle(renaming?.title ?? ""), [renaming]);

  const go = (cid: string | null) => {
    setListOnSmall(false);
    void navigate(address(cid));
  };

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-[24rem] bg-surface max-md:h-[calc(100dvh-4.5rem)] max-lg:overflow-hidden max-lg:rounded-xl max-lg:border max-lg:border-line lg:h-[calc(100dvh-3rem)]">
      <h1 className="sr-only">{t("conversationsTitle")}</h1>
      <section id="conv-pane" aria-labelledby="conv-list" hidden={!listOpen} className={clsx("min-h-0 flex-col bg-surface-2 lg:w-72 lg:shrink-0 lg:border-e lg:border-line", listOpen ? "flex max-lg:w-full" : "hidden")}>
        <div className="flex items-center gap-2 px-3 py-2">
          <IconButton icon={PanelLeftClose} label={t("hideConversations")} aria-expanded aria-controls="conv-pane" onClick={() => showList(false)} />
          <h2 id="conv-list" className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">
            {t("conversationsTitle")}
          </h2>
          <Button size="sm" variant="primary" onClick={() => go(null)} disabled={!id}>
            <Plus aria-hidden className="size-4" />
            {t("newShort")}
          </Button>
        </div>
        <div className="px-3 pb-2">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input type="search" aria-label={t("search")} placeholder={t("search")} value={q} onChange={(e) => setQ(e.target.value)} className="ps-8" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {list.isPending ? (
            <Loading label={t("loading")} />
          ) : list.isError ? (
            <div className="p-3">
              <ErrorState error={list.error} onRetry={() => list.refetch()} />
            </div>
          ) : list.data.length === 0 ? (
            <p className="px-3 py-4 text-sm text-fg-muted">{query ? t("noMatches") : t("noConversations")}</p>
          ) : (
            <ul aria-label={t("conversationsTitle")} className="flex flex-col py-1">
              {list.data.map((c, i) => {
                const group = ageGroup(c.updated_at, Date.now());
                const first = i === 0 || ageGroup(list.data[i - 1]!.updated_at, Date.now()) !== group;
                return (
                <li key={c.id} className={clsx("px-2", first && i > 0 && "mt-3")}>
                  {first && <p className="px-2 pb-1 text-xs font-medium text-fg-muted">{t(group)}</p>}
                  <div className={clsx("group flex items-center gap-0.5 rounded-lg pe-1 hover:bg-surface", c.id === id && "bg-accent-soft")}>
                  <Link
                    to={address(c.id)}
                    aria-current={c.id === id ? "page" : undefined}
                    onClick={() => setListOnSmall(false)}
                    className="min-w-0 flex-1 rounded-lg px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <span className="block truncate text-sm text-fg">{c.title}</span>
                    <span className="block truncate text-xs text-fg-muted">
                      {formatRelative(c.updated_at)}
                      {c.app && ` · ${c.app}`}
                    </span>
                  </Link>
                  <span className={clsx("flex focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100", c.id !== id && "opacity-0")}>
                    <IconButton icon={Pencil} label={t("renameOne", { title: c.title })} onClick={() => setRenaming(c)} />
                    <IconButton icon={Trash2} label={t("deleteOne", { title: c.title })} onClick={() => setDeleting(c)} />
                  </span>
                  </div>
                </li>
                );
              })}
            </ul>
          )}
        </div>
        <p className="px-4 py-2 text-xs text-fg-subtle">{t("retentionNote")}</p>
        <nav aria-label={t("appName")} className="flex gap-1 border-t border-line p-2">
          {([["usage", BarChart3, "navUsage"], ["settings", Settings, "navSettings"]] as const).map(([path, Icon, key]) => (
            <Link key={path} to={`/assistant/${path}`} className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-fg-muted hover:bg-surface hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
              <Icon aria-hidden className="size-4" />
              {t(key)}
            </Link>
          ))}
        </nav>
      </section>

      <section aria-labelledby="conv-open" className={clsx("min-h-0 min-w-0 flex-1 flex-col", listOpen && !large ? "hidden" : "flex")}>
        <div className="flex min-h-11 shrink-0 items-center gap-2 px-3 py-1.5">
          {!listOpen && <IconButton icon={PanelLeftOpen} label={t("showConversations")} aria-expanded={false} aria-controls="conv-pane" onClick={() => showList(true)} />}
          {!listOpen && id && <IconButton icon={Plus} label={t("newConversation")} onClick={() => go(null)} />}
          <h2 id="conv-open" className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">
            {id ? (open.data?.title ?? t("loading")) : t("newConversation")}
          </h2>
          {open.data?.expires_at && <span className="text-xs text-fg-muted">{t("expires", { when: formatRelative(open.data.expires_at) })}</span>}
        </div>
        {id && open.isError ? (
          <div className="p-4">
            <EmptyState headingLevel={3} title={t("notFound")} description={t("notFoundHint")} />
          </div>
        ) : (
          <PinContext.Provider value={pinning}>
            <Chat
              key={id ?? "new"}
              conversation={id}
              onConversation={(cid) => go(cid)}
              app="assistant"
              volcano={volcano}
              page={volcano && { app: "assistant", appName: t("appName"), route: "/assistant" }}
              pageContext={volcano && { volcano: volcano.id, display: { volcano: volcano.name } }}
            />
          </PinContext.Provider>
        )}
      </section>
      {id && large && pins.length > 0 && (
        <PinContext.Provider value={pinning}>
          <Board conversation={id} blocks={pins} />
        </PinContext.Provider>
      )}

      <Dialog
        open={!!renaming}
        title={t("rename")}
        onClose={() => setRenaming(null)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              {t("cancel")}
            </Button>
            <Button
              variant="primary"
              loading={rename.isPending}
              disabled={!title.trim() || title.trim() === renaming?.title}
              onClick={() =>
                renaming &&
                rename.mutate(
                  { id: renaming.id, title: title.trim() },
                  { onSuccess: () => setRenaming(null), onError: (e) => notify({ type: "error", header: t("renameFailed"), content: e.message }) },
                )
              }
            >
              {t("save")}
            </Button>
          </>
        }
      >
        <Field label={t("titleField")}>
          <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        title={t("deleteTitle")}
        description={t("deleteBody", { title: deleting?.title ?? "" })}
        confirmLabel={t("delete")}
        cancelLabel={t("cancel")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          del.mutate(deleting.id, {
            onSuccess: () => {
              forget(deleting.id);
              if (deleting.id === id) go(null);
              setDeleting(null);
            },
          })
        }
      />
    </div>
  );
}
