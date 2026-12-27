/** One cause, one line; expanded, its incidents in a table that scrolls inside so the page does not grow. */
import { useId } from "react";
import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import { formatDateTime, useT } from "@openkaldera/app-sdk";
import { ageSeconds, shortDuration } from "@openkaldera/ui";
import { streamHealthMessages } from "../messages";
import { layerName } from "../shared/labels";
import { Resource } from "../shared/Resource";
import type { IncidentGroup } from "./group";

const MAX_STATIONS = 8;
const CELL = "px-[var(--d-cell-x)] py-1.5";

export function IncidentGroupRow({ group, now, open, onToggle, streamIds, onInspect }: { group: IncidentGroup; now: number; open: boolean; onToggle: () => void; streamIds: Set<string>; onInspect: (sid: string) => void }) {
  const t = useT(streamHealthMessages);
  const panel = useId();
  const places = group.stations.slice(0, MAX_STATIONS).map((s) => (s.count > 1 ? `${s.station} ×${s.count}` : s.station));
  const more = group.stations.length - places.length;
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onClick={onToggle}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 px-[var(--d-pad)] py-2.5 text-start hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:grid-cols-[auto_9rem_minmax(0,3fr)_minmax(0,2fr)_auto]"
      >
        <ChevronRight aria-hidden className={clsx("size-4 self-center text-fg-muted transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        <span className="text-xs text-fg-muted max-md:col-start-2">{layerName(group.layer)}</span>
        <span className="text-sm font-medium text-fg first-letter:uppercase max-md:col-start-2 max-md:row-start-2">{group.reason}</span>
        <span className="font-mono text-xs text-fg-muted max-md:col-start-2 max-md:row-start-3">
          {places.join(", ")}
          {more > 0 && ` +${more}`}
        </span>
        <span className="whitespace-nowrap text-end text-xs tabular-nums text-fg-muted max-md:col-start-3 max-md:row-start-1" title={formatDateTime(group.oldest)}>
          {t("openedAgo", { time: shortDuration(ageSeconds(group.oldest, now) ?? 0) })}
        </span>
      </button>
      {open && (
        <div id={panel} className="mx-[var(--d-pad)] mb-3 max-h-80 overflow-auto rounded-lg bg-surface-2">
          <table className="w-full text-xs">
            <caption className="sr-only">{t("groupTable", { reason: group.reason })}</caption>
            <thead className="sticky top-0 z-10 bg-surface-2 text-fg-muted">
              <tr>
                <th scope="col" className={clsx(CELL, "text-start font-medium")}>{t("incident")}</th>
                <th scope="col" className={clsx(CELL, "text-start font-medium")}>{t("evidence")}</th>
                <th scope="col" className={clsx(CELL, "text-start font-medium")}>{t("ownerCol")}</th>
                <th scope="col" className={clsx(CELL, "text-end font-medium")}>{t("opened")}</th>
              </tr>
            </thead>
            <tbody>
              {group.incidents.map((inc) => (
                <tr key={inc.key} className="border-t border-line align-baseline">
                  <td className={clsx(CELL, "font-mono text-fg")}>
                    {streamIds.has(inc.root.id) ? (
                      <button type="button" onClick={() => onInspect(inc.root.id)} className="text-start text-link hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                        <Resource r={inc.root} />
                      </button>
                    ) : (
                      <Resource r={inc.root} />
                    )}
                  </td>
                  <td className={clsx(CELL, "min-w-48 text-fg-muted")}>{inc.evidence.join("; ") || "–"}</td>
                  <td className={clsx(CELL, "whitespace-nowrap text-fg-muted")}>{inc.owner || t("noOwner")}</td>
                  <td className={clsx(CELL, "whitespace-nowrap text-end text-fg-muted")} title={formatDateTime(inc.opened_at)}>{t("ago", { time: shortDuration(ageSeconds(inc.opened_at, now) ?? 0) })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}
