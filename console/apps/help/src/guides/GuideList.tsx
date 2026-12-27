import { Link } from "react-router";
import { useLocale } from "@openkaldera/app-sdk";
import type { Guide } from "../content/types";
import { pick } from "../content/types";

/** Guides as rows: the task, what it covers and where it happens. */
export function GuideList({ guides }: { guides: Guide[] }) {
  const locale = useLocale();
  return (
    <ul className="divide-y divide-line">
      {guides.map((g) => (
        <li key={g.id}>
          <Link to={`/help/guides/${g.id}`} className="group grid gap-x-6 gap-y-0.5 px-[min(1rem,var(--d-pad))] py-3 hover:bg-surface-2 focus-visible:-outline-offset-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-fg group-hover:text-accent">{pick(g.title, locale)}</span>
              <span className="mt-0.5 block text-sm text-fg-muted">{pick(g.summary, locale)}</span>
            </span>
            <span className="text-xs text-fg-muted sm:pt-0.5">{pick(g.where.label, locale)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
