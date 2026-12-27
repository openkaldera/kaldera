/** The guides by area, with a filter over their titles, summaries and places. */
import { useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import { Card, ListFilter, PageHeader, textMatches } from "@openkaldera/ui";
import { GUIDES } from "../content/guides";
import { helpMessages } from "../messages";
import { AREAS } from "./areas";
import { GuideList } from "./GuideList";

export function GuidesPage() {
  const t = useT(helpMessages);
  const [q, setQ] = useState("");
  const found = GUIDES.filter((g) => !q.trim() || textMatches(q, [g.title, g.summary, g.where.label].flatMap((x) => [x.en, x.id]).join(" ")));
  return (
    <div className="max-w-4xl">
      <PageHeader title={t("guidesTitle")} actions={<ListFilter count={GUIDES.length} value={q} onChange={setQ} label={t("guidesFilter")} />} />
      {found.length === 0 && <p role="status" className="text-sm text-fg-muted">{t("searchNone", { q: q.trim() })}</p>}
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        {AREAS.map((a) => {
          const list = found.filter((g) => g.area === a.id);
          if (!list.length) return null;
          return (
            <section key={a.id} id={a.id} aria-labelledby={`area-${a.id}`} className="scroll-mt-4">
              <h2 id={`area-${a.id}`} className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
                <a.icon aria-hidden className="size-4 text-fg-muted" />
                {t(a.label)}
              </h2>
              <Card className="overflow-hidden">
                <GuideList guides={list} />
              </Card>
            </section>
          );
        })}
      </div>
    </div>
  );
}
