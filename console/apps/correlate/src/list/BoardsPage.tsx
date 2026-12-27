import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { LineChart, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { formatDateTime, formatRelative, useNotify } from "@openkaldera/app-sdk";
import { useChosenVolcano, useVolcanoList, VOLCANO_PARAM, VolcanoMissing } from "@openkaldera/registry";
import { buttonClass, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, ListFilter, Loading, Menu, PageHeader, Pager, shortList, Table, Td, textMatches, Th, usePaged, type MenuItem } from "@openkaldera/ui";
import { useBoards, useDeleteBoard, type Board } from "../api/boards";
import { useZone } from "../api/data";
import { sourceOf } from "../api/sources";
import { allSeries, type Spec } from "../model/spec";
import { BUILT_IN } from "../model/templates";
import { dayText, useCT } from "../text";

const PAGE = 25;
const PAD = "px-[min(1rem,var(--d-pad))]";

export function BoardsPage() {
  const t = useCT();
  const { volcanoes, pending } = useVolcanoList();
  const { volcano, missing } = useChosenVolcano(volcanoes);
  const q = useBoards(volcano?.id ?? "");
  const [query, setQuery] = useState("");
  const [gone, setGone] = useState<Board | null>(null);
  const templates = q.data?.filter((b) => b.kind === "template") ?? [];
  const boards = q.data?.filter((b) => b.kind === "board") ?? [];
  const found = boards.filter((b) => !query.trim() || textMatches(query, `${b.title} ${b.description} ${b.updated_by}`));
  const { rows, pager } = usePaged(found, `${volcano?.id ?? ""} ${query}`, PAGE);
  const at = (path: string, more: Record<string, string> = {}) => `/correlate/${path}?${new URLSearchParams({ ...(volcano ? { [VOLCANO_PARAM]: volcano.id } : {}), ...more })}`;
  const body = () => {
    if (pending) return <Loading label={t("loading")} />;
    if (missing) return <VolcanoMissing volcano={missing} app={t("appName")} />;
    if (!volcano) return <EmptyState title={t("noVolcanoTitle")} description={t("noVolcanoBody")} headingLevel={2} />;
    return (
      <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title={t("boards")} actions={<ListFilter count={boards.length} value={query} onChange={setQuery} label={t("findBoard")} />} />
          {q.isPending && <Loading label={t("loading")} />}
          {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {q.data && !boards.length && <EmptyState icon={LineChart} title={t("noBoards")} description={t("noBoardsBody")} />}
          {boards.length > 0 && !found.length && <p className={`${PAD} pb-4 text-sm text-fg-muted`}>{t("noBoardFound")}</p>}
          {found.length > 0 && (
            <div className="overflow-x-auto">
              <Table label={t("boards")}>
                <thead>
                  <tr>
                    <Th>{t("colBoard")}</Th>
                    <Th>{t("colContents")}</Th>
                    <Th>{t("colVisible")}</Th>
                    <Th>{t("colUpdated")}</Th>
                    <Th><span className="sr-only">{t("more")}</span></Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.id}>
                      <Td className="min-w-52">
                        <Link to={at(`boards/${b.id}`)} className="font-medium text-link hover:underline">{b.title}</Link>
                        {b.description && <p className="line-clamp-1 text-xs text-fg-muted" title={b.description}>{b.description}</p>}
                      </Td>
                      <Td><span className="whitespace-nowrap"><Size spec={b.spec} /></span></Td>
                      <Td><span className="whitespace-nowrap">{t(b.shared ? "shared" : "private")}</span></Td>
                      <Td>
                        <time dateTime={b.updated_at} title={formatDateTime(b.updated_at)} className="block whitespace-nowrap">{formatRelative(b.updated_at)}</time>
                        <span className="block text-xs text-fg-muted">{b.updated_by}</span>
                      </Td>
                      <Td align="right"><BoardMenu board={b} open={at(`boards/${b.id}`)} onDelete={() => setGone(b)} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          {found.length > PAGE && <Pager {...pager} noun={t("boardsNoun")} />}
        </Card>
        <Card>
          <CardHeader title={t("templates")} description={t("templatesBody")} />
          <ul className={`flex flex-col divide-y divide-line ${PAD} pb-2`}>
            {templates.map((b) => (
              <TemplateRow key={b.id} title={b.title} body={b.description} spec={b.spec} to={at("new", { template: b.id })} note={b.shared ? undefined : t("private")} menu={<BoardMenu board={b} open={at(`boards/${b.id}`)} onDelete={() => setGone(b)} />} />
            ))}
            {BUILT_IN.map((b) => (
              <TemplateRow key={b.id} title={t(b.title)} body={t(b.body)} spec={b.spec} to={at("new", { template: b.id })} />
            ))}
          </ul>
        </Card>
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-[var(--d-gap-l)]">
      <PageHeader
        title={t("appName")}
        description={t("boardsPageDescription")}
        actions={volcano && <Link to={at("new")} className={buttonClass("primary")}><Plus aria-hidden className="size-4" />{t("newBoard")}</Link>}
      />
      {body()}
      {gone && <Delete board={gone} onClose={() => setGone(null)} />}
    </div>
  );
}

function Size({ spec }: { spec: Spec }) {
  const t = useCT();
  const { volcano } = useChosenVolcano(useVolcanoList().volcanoes);
  const { zone } = useZone(volcano?.id ?? "");
  const { kind, days, from, to } = spec.range;
  const n = spec.lanes.length;
  if (kind === "last") return t("boardCount", { n, days: days ?? 90 });
  return t("boardFixed", { n, from: dayText(Date.parse(from!) / 1000, zone), to: dayText(Date.parse(to!) / 1000 - 1, zone) });
}

/** A template by its description, or what its lanes hold. */
function TemplateRow({ title, body, spec, to, note, menu }: { title: string; body: string; spec: Spec; to: string; note?: string; menu?: ReactNode }) {
  const t = useCT();
  const holds = shortList([...new Set(allSeries(spec).map((s) => t(sourceOf(s.source)?.label ?? "unknownSource")))], 5);
  return (
    <li className="flex items-start gap-2 py-2.5">
      <div className="min-w-0 flex-1">
        <Link to={to} aria-label={t("useTemplate", { title })} className="break-words text-sm font-medium text-link hover:underline">{title}</Link>
        <p className="text-xs text-fg-muted">{body || holds}</p>
      </div>
      <span className="shrink-0 pt-0.5 text-end text-xs text-fg-muted">
        <Size spec={spec} />
        {note && <span className="block">{note}</span>}
      </span>
      {menu}
    </li>
  );
}

function BoardMenu({ board: b, open, onDelete }: { board: Board; open: string; onDelete: () => void }) {
  const t = useCT();
  const navigate = useNavigate();
  if (b.kind === "board" && !b.can_edit) return null;
  const items: MenuItem[] = [
    { key: "open", label: t(b.kind === "template" ? "editTemplate" : "open"), icon: b.kind === "template" ? Pencil : LineChart, onSelect: () => navigate(open) },
    ...(b.can_edit ? [{ key: "delete", label: t("delete"), icon: Trash2, danger: true, rule: true, onSelect: onDelete }] : []),
  ];
  return <Menu label={t("moreFor", { title: b.title })} items={items} className={buttonClass("ghost", "sm", true)}><MoreVertical aria-hidden className="size-4" /></Menu>;
}

function Delete({ board, onClose }: { board: Board; onClose: () => void }) {
  const t = useCT();
  const notify = useNotify();
  const del = useDeleteBoard();
  return (
    <ConfirmDialog
      open title={t("deleteTitle", { title: board.title })} description={t("deleteBody")} confirmLabel={t("delete")} cancelLabel={t("cancel")} busy={del.isPending} error={del.error} onCancel={onClose}
      onConfirm={() => del.mutate(board.id, { onSuccess: () => { onClose(); notify({ type: "success", header: t("deleted", { title: board.title }) }); } })}
    />
  );
}
