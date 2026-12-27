import { useMemo, useState } from "react";
import { Card, CardHeader, Loading, Pager, SegmentedControl, usePaged } from "@openkaldera/ui";
import { useChanges, useTimeline } from "../api/client";
import type { ChangeSource, TwinGraph } from "../api/schemas";
import { ChangeList, sourceText } from "../changes/ChangeList";
import { groupChanges } from "../model/changes";
import { useTT } from "../shared/condition";
import { ConditionLanes } from "../shared/ConditionLanes";
import { dataPath } from "./Overview";

/** Every change to the station from every source, and its path's condition, over the replay window. */
export function HistoryTab({ graph, id, days, at }: { graph: TwinGraph; id: string; days: number; at: string | null }) {
  const t = useTT();
  const tl = useTimeline(days);
  const end = at ?? new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
  const from = useMemo(() => new Date(Date.parse(end) - days * 86_400_000).toISOString(), [end, days]);
  const changes = useChanges(from, end, id);
  const [source, setSource] = useState<ChangeSource | "all">("all");
  const list = changes.data ?? [];
  const sources = [...new Set(list.map((c) => c.source))];
  const shown = source === "all" ? list : list.filter((c) => c.source === source);
  const paged = usePaged(groupChanges(shown), `${days} ${at} ${source}`);
  const path = dataPath(graph, id).filter((x) => x !== "platform");
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <Card className="min-w-0">
        <CardHeader title={t("histPathTitle")} />
        <div className="px-4 pb-4">{tl.data ? <ConditionLanes ordered label={t("histPathTitle")} graph={graph} timeline={tl.data} ids={path} at={at} /> : <Loading label={t("loading")} />}</div>
      </Card>
      <Card className="min-w-0">
        <CardHeader
          title={t("histChangesTitle")}
          description={at ? t("histChangesAsOf") : undefined}
          actions={sources.length < 2 ? undefined : <SegmentedControl label={t("histSource")} value={source} onChange={setSource} options={[{ value: "all" as const, label: t("filterAll"), count: list.length }, ...sources.map((s) => ({ value: s, label: sourceText(t, s), count: list.filter((c) => c.source === s).length }))]} />}
        />
        <ChangeList graph={graph} groups={paged.rows} loading={changes.isPending} />
        {paged.pager.total > paged.pager.pageSize && <Pager {...paged.pager} noun={t("changesNoun")} />}
      </Card>
    </div>
  );
}
