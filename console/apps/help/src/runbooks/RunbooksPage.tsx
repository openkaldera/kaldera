/** The operations runbooks, as a list. */
import { useState } from "react";
import { Link } from "react-router";
import { ClipboardList } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { Card, EmptyState, ErrorState, ListFilter, Loading, PageHeader, textMatches } from "@openkaldera/ui";
import { helpMessages } from "../messages";
import { useLibrary } from "../shared/useLibrary";

export function RunbooksPage() {
  const t = useT(helpMessages);
  const lib = useLibrary();
  const [q, setQ] = useState("");
  const list = lib.data?.runbooks ?? [];
  const found = list.filter((r) => !q.trim() || textMatches(q, `${r.title} ${r.summary}`));
  return (
    <div className="max-w-4xl">
      <PageHeader title={t("runbooksTitle")} description={t("runbooksLead")} actions={<ListFilter count={list.length} value={q} onChange={setQ} label={t("runbooksFilter")} />} />
      {lib.isPending ? (
        <Loading label={t("loading")} />
      ) : lib.isError ? (
        <ErrorState error={lib.error} onRetry={() => lib.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState headingLevel={2} title={t("runbooksTitle")} description={t("runbooksMissing")} icon={ClipboardList} />
      ) : found.length === 0 ? (
        <p role="status" className="text-sm text-fg-muted">{t("searchNone", { q: q.trim() })}</p>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {found.map((r) => (
              <li key={r.id}>
                <Link to={r.id} className="group block px-[min(1rem,var(--d-pad))] py-3 hover:bg-surface-2 focus-visible:-outline-offset-2">
                  <span className="block text-sm font-semibold text-fg group-hover:text-accent">{r.title}</span>
                  <span className="mt-0.5 block text-sm text-fg-muted">{r.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
