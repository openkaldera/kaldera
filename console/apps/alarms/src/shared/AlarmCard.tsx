import { Link } from "react-router";
import { clsx } from "clsx";
import { BellRing } from "lucide-react";
import { formatRelative } from "@openkaldera/app-sdk";
import type { Alarm } from "../api/schemas";
import { useAT } from "./frame";
import { DrillBadge, fmtDuration, Person, SeverityBadge, sourceLabel, StateBadge, subjectText, usePeople } from "./ui";

/** One alarm as a row on the board: its priority, what and where, who has it, and the next escalation. */
export function AlarmCard({ alarm: a, now, showState }: { alarm: Alarm; now: number; showState?: boolean }) {
  const t = useAT();
  const name = usePeople();
  const next = a.ladder.find((r) => r.state === "next");
  const left = a.state === "raised" && !a.shelved && next?.due_at ? Date.parse(next.due_at) - now : null;
  const facts = [
    sourceLabel(t, a.source),
    ...(a.subject.kind === "other" && !a.subject.id ? [] : [subjectText(t, a.subject)]),
    t("raisedAgo", { when: formatRelative(a.raised_at, now) }),
    ...(a.count > 1 ? [t("seenTimes", { n: a.count })] : []),
    ...(a.flaps > 0 ? [t("flapsShort", { n: a.flaps })] : []),
  ];
  return (
    <li className="relative flex min-w-0 items-start gap-3 px-[var(--d-pad)] py-2.5 hover:bg-surface-2">
      <SeverityBadge severity={a.severity} compact />
      <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-1.5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {a.drill && <DrillBadge />}
            <Link to={`/alarms/a/${encodeURIComponent(a.id)}`} className="min-w-0 break-words text-sm font-semibold text-fg after:absolute after:inset-0 hover:underline">
              {a.title}
            </Link>
            {showState && <StateBadge alarm={a} />}
          </div>
          <p className="mt-0.5 text-xs text-fg-muted">{facts.join(" · ")}</p>
        </div>
        {left !== null && (
          <span className={clsx("inline-flex shrink-0 items-center gap-1 text-xs tabular-nums", left < 60_000 ? "font-semibold text-bad" : "text-fg-muted")}>
            <BellRing aria-hidden className="size-3.5" />
            {t("escalatesIn", { time: fmtDuration(t, left) })}
          </span>
        )}
        <div className="flex min-w-0 shrink-0 sm:w-36">
          {a.assignee ? <Person email={a.assignee} name={name(a.assignee)} size="sm" /> : <span className="text-xs text-warn">{a.team_id ? t("noOneOnDuty") : t("unrouted")}</span>}
        </div>
      </div>
    </li>
  );
}
