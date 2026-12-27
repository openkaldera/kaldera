import { useMemo, useState } from "react";
import { clsx } from "clsx";
import { formatDateTime } from "@openkaldera/app-sdk";
import { Button, shortList } from "@openkaldera/ui";
import type { Timeline, TwinGraph } from "../api/schemas";
import { conditionText, nodeLabel, useTT } from "./condition";
import { DayAxis } from "./DayAxis";
import { troubleOf, troubleRuns, type Run } from "./lanes";

const FIRST = 12;
const GRID = "grid grid-cols-[minmax(5rem,11rem)_minmax(0,1fr)] items-center gap-x-3";
const LOOK: Record<Run["condition"], { className: string; background?: string }> = {
  down: { className: "bg-bad" },
  degraded: { className: "", background: "repeating-linear-gradient(135deg, var(--c-warn) 0 3px, color-mix(in srgb, var(--c-warn) 40%, transparent) 3px 6px)" },
  unknown: { className: "border border-dashed border-control bg-surface" },
  planned: { className: "border border-dashed border-control bg-surface" },
};

/** One node's window as a thin line, with a filled mark only where it was not healthy. */
export function ConditionTrack({ runs, from, to, at }: { runs: Run[]; from: number; to: number; at: string | null }) {
  const t = useTT();
  const x = (ms: number) => ((Math.max(from, Math.min(to, ms)) - from) / Math.max(1, to - from)) * 100;
  const when = (ms: number) => formatDateTime(ms, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const words = (r: Run) => t("laneRun", { condition: conditionText(t, r.condition), from: when(r.from), to: when(r.to) });
  return (
    <div role="img" aria-label={runs.length ? shortList(runs.map(words)) : conditionText(t, "ok")} className="relative h-4 min-w-24">
      <span aria-hidden className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-ok/30" />
      {runs.map((r) => (
        <span key={r.from} aria-hidden title={words(r)} className={clsx("absolute inset-y-0 min-w-[3px] rounded-sm", LOOK[r.condition].className)} style={{ insetInlineStart: `${x(r.from)}%`, width: `${x(r.to) - x(r.from)}%`, background: LOOK[r.condition].background }} />
      ))}
      {at && <span aria-hidden className="absolute -inset-y-1.5 w-0.5 bg-accent" style={{ insetInlineStart: `${x(Date.parse(at))}%` }} />}
    </div>
  );
}

/**
 * Condition over the window, one lane per node on one time axis: a healthy stretch is a thin line and only trouble has
 * a filled mark. The worst come first and the rest are one press away; `ordered` keeps every node in the order given.
 */
export function ConditionLanes({ label, graph, timeline, ids, at, ordered }: { label: string; graph: TwinGraph; timeline: Timeline; ids: string[]; at: string | null; ordered?: boolean }) {
  const t = useTT();
  const [all, setAll] = useState(false);
  const from = Date.parse(timeline.from);
  const to = Date.parse(timeline.to) + timeline.step_s * 1000;
  const lanes = useMemo(() => {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const rows = ids.filter((id) => timeline.nodes[id]).map((id) => {
      const runs = troubleRuns(timeline, id);
      return { id, name: nodeLabel(t, byId.get(id), id), runs, trouble: troubleOf(runs) };
    });
    return ordered ? rows : rows.sort((a, b) => b.trouble - a.trouble);
  }, [graph, timeline, ids, ordered, t]);
  const short = lanes.filter((l) => l.runs.length > 0).slice(0, FIRST);
  const shown = ordered || all ? lanes : short;
  const present = (["down", "degraded", "unknown", "planned"] as const).filter((c) => shown.some((l) => l.runs.some((r) => r.condition === c)));

  return (
    <div className="flex flex-col gap-2">
      {shown.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("lanesHealthy")}</p>
      ) : (
        <ul aria-label={label} className="flex flex-col">
          {shown.map((l) => (
            <li key={l.id} className={clsx(GRID, "h-7")}>
              <span className="truncate text-xs text-fg" title={l.name}>{l.name}</span>
              <ConditionTrack runs={l.runs} from={from} to={to} at={at} />
            </li>
          ))}
        </ul>
      )}
      {shown.length > 0 && (
        <div className={GRID}>
          <span />
          <DayAxis from={from} to={to} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted empty:hidden">
        {present.map((c) => (
          <span key={c} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={clsx("h-3 w-4 rounded-sm", LOOK[c].className)} style={{ background: LOOK[c].background }} />
            {conditionText(t, c)}
          </span>
        ))}
        {!ordered && lanes.length > short.length && (
          <Button size="xs" variant="ghost" className="ms-auto" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t("lanesFewer") : t("lanesMore", { count: lanes.length - short.length })}
          </Button>
        )}
      </div>
    </div>
  );
}
