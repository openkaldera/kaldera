import { useState } from "react";
import { Activity, Box, CalendarCheck, Cpu, FileCog, Network, Siren, StickyNote, type LucideIcon } from "lucide-react";
import { formatDateTime } from "@openkaldera/app-sdk";
import { Loading } from "@openkaldera/ui";
import type { Change, ChangeKind, ChangeSource, TwinGraph } from "../api/schemas";
import type { ChangeGroup } from "../model/changes";
import { ConditionGlyph, conditionText, nodeLabel, reasonText, useTT, type TT } from "../shared/condition";

const KIND_ICON: Record<ChangeKind, LucideIcon> = { condition: Activity, config: FileCog, firmware: Cpu, equipment: Box, structure: Network, visit: CalendarCheck, incident: Siren, note: StickyNote };
const SOURCE_KEY: Record<ChangeSource, "srcTwin" | "srcRegistry" | "srcDevice" | "srcHealth" | "srcQc" | "srcPlanner" | "srcFleet"> = { twin: "srcTwin", registry: "srcRegistry", device: "srcDevice", health: "srcHealth", qc: "srcQc", planner: "srcPlanner", fleet: "srcFleet" };
export const sourceText = (t: TT, s: ChangeSource) => t(SOURCE_KEY[s]);
const KIND_KEY: Record<ChangeKind, "ckCondition" | "ckConfig" | "ckFirmware" | "ckEquipment" | "ckStructure" | "ckVisit" | "ckIncident" | "ckNote"> = { condition: "ckCondition", config: "ckConfig", firmware: "ckFirmware", equipment: "ckEquipment", structure: "ckStructure", visit: "ckVisit", incident: "ckIncident", note: "ckNote" };
export const changeKindText = (t: TT, k: ChangeKind) => t(KIND_KEY[k]);

const isCondition = (v: string): v is "ok" | "degraded" | "down" | "unknown" => ["ok", "degraded", "down", "unknown"].includes(v);

/** One change in words: what happened, from what to what. */
export function changeText(t: TT, c: Change, nameOf: (id: string) => string): string {
  switch (c.kind) {
    case "condition": {
      const why = c.summary ? c.summary.split(" ").filter(Boolean).map((r) => reasonText(t, r, nameOf)).join(", ") : "";
      const move = isCondition(c.from) && isCondition(c.to) ? t("changeCondition", { from: conditionText(t, c.from), to: conditionText(t, c.to) }) : c.summary;
      return why && c.to !== "ok" ? `${move} · ${why}` : move;
    }
    case "config":
      return t("changeConfig", { from: c.from, to: c.to });
    case "firmware":
      return t("changeFirmware", { from: c.from, to: c.to });
    case "visit":
      return c.summary === "recentre" ? t("changeRecentre", { component: c.to }) : [c.summary, c.to].filter(Boolean).join(" · ");
    case "incident":
      return c.to === "resolved" ? t("changeIncidentResolved", { reason: c.summary }) : t("changeIncidentOpen", { reason: c.summary });
    default:
      return c.summary;
  }
}

const FIRST_NAMES = 4;

/** The nodes one change touched: a few by name, the rest one press away. */
function Names({ names }: { names: string[] }) {
  const t = useTT();
  const [all, setAll] = useState(false);
  const more = names.length - FIRST_NAMES;
  return (
    <span className="min-w-0 break-words text-sm font-medium text-fg">
      {(all ? names : names.slice(0, FIRST_NAMES)).join(", ")}
      {more > 0 && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="ms-1.5 rounded px-1 text-xs font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-accent">
          {all ? t("lanesFewer") : t("changesMoreNodes", { count: more })}
        </button>
      )}
    </span>
  );
}

/** Changes, newest first; what happened to several nodes at once is one row. */
export function ChangeList({ graph, groups, loading, compact }: { graph: TwinGraph; groups: ChangeGroup[]; loading?: boolean; compact?: boolean }) {
  const t = useTT();
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const nameOf = (id: string) => nodeLabel(t, byId.get(id), id);
  if (loading) return <Loading label={t("loading")} />;
  if (groups.length === 0) return <p className="px-4 pb-4 text-sm text-fg-muted">{t("changesNoneHint")}</p>;
  return (
    <ol className={compact ? "pb-2" : "divide-y divide-line"}>
      {groups.map(({ id, change: c, nodes }) => {
        const Icon = KIND_ICON[c.kind];
        const names = nodes.length ? nodes.map(nameOf) : [c.ref || sourceText(t, c.source)];
        const mark = c.kind === "condition" && isCondition(c.to) ? <ConditionGlyph condition={c.to} /> : <Icon aria-hidden className="size-3.5 text-fg-muted" />;
        const time = <time dateTime={c.at} className="whitespace-nowrap text-xs tabular-nums text-fg-muted">{formatDateTime(c.at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>;
        if (compact)
          return (
            <li key={id} className="flex gap-2.5 px-4 py-2">
              <span className="mt-1 grid size-3.5 shrink-0 place-items-center">{mark}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <Names names={names} />
                  {time}
                </div>
                <p className="break-words text-xs text-fg-muted">{changeText(t, c, nameOf)}</p>
              </div>
            </li>
          );
        return (
          <li key={id} className="grid grid-cols-[0.875rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5 lg:grid-cols-[0.875rem_7rem_minmax(0,16rem)_minmax(0,1fr)_auto]">
            <span className="grid size-3.5 place-items-center self-center">{mark}</span>
            {time}
            <span className="col-start-2 lg:col-start-auto"><Names names={names} /></span>
            <p className="col-start-2 break-words text-sm text-fg-muted lg:col-start-auto">{changeText(t, c, nameOf)}</p>
            <p className="col-start-2 text-xs text-fg-muted lg:col-start-auto lg:text-end">{[sourceText(t, c.source), c.kind === "condition" ? "" : changeKindText(t, c.kind), c.actor].filter(Boolean).join(" · ")}</p>
          </li>
        );
      })}
    </ol>
  );
}
