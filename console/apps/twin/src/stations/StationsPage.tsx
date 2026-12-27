/** Every station's twin in one table, the worst first: condition and why, battery, latency, mass and its recent days. */
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { formatNumber } from "@openkaldera/app-sdk";
import { Card, EmptyState, ErrorState, ListFilter, Loading, Pager, SegmentedControl, Table, Td, textMatches, Th, usePaged } from "@openkaldera/ui";
import { useGraph, usePredictions, useSnapshot, useTimeline } from "../api/client";
import type { Condition } from "../api/schemas";
import { TimeSlider, useAsOf, useAsOfQuery } from "../shared/AsOf";
import { ConditionGlyph, conditionText, nodeLabel, reasonText, useTT, WORST_FIRST } from "../shared/condition";
import { ConditionTrack } from "../shared/ConditionLanes";
import { troubleRuns } from "../shared/lanes";
import { useBase } from "../shared/links";
import { TwinPage } from "../shared/TwinPage";

type Filter = "all" | "attention";

export function StationsPage() {
  const t = useTT();
  const base = useBase();
  const query = useAsOfQuery();
  const { at, setAt, days, setDays } = useAsOf();
  const graph = useGraph();
  const snap = useSnapshot(at);
  const tl = useTimeline(days);
  const preds = usePredictions();
  const [filter, setFilter] = useState<Filter>("all");
  const states = useMemo(() => new Map((snap.data?.nodes ?? []).map((n) => [n.id, n])), [snap.data]);
  const stations = (graph.data?.nodes ?? []).filter((n) => n.kind === "station");
  const byId = new Map((graph.data?.nodes ?? []).map((n) => [n.id, n]));
  const nameOf = (id: string) => nodeLabel(t, byId.get(id), id);
  const conditionOf = (id: string): Condition => states.get(id)?.condition ?? "unknown";
  const attention = stations.filter((s) => conditionOf(s.id) !== "ok");
  const [search, setSearch] = useState("");
  const found = (filter === "attention" ? attention : stations).filter((s) => textMatches(search, `${s.label} ${s.sub}`)).sort((x, y) => WORST_FIRST[conditionOf(x.id)] - WORST_FIRST[conditionOf(y.id)] || x.label.localeCompare(y.label));
  const { rows: shown, pager } = usePaged(found, `${filter}|${search}`);

  const num = (v: number | null | undefined, d: number) => (v === null || v === undefined ? "—" : formatNumber(v, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const flagged = (codes: string[] | undefined, prefix: string) => ((codes ?? []).some((r) => r.startsWith(prefix)) ? "font-semibold text-warn" : undefined);
  const from = tl.data ? Date.parse(tl.data.from) : 0;
  const to = tl.data ? Date.parse(tl.data.to) + tl.data.step_s * 1000 : 0;

  return (
    <TwinPage title={t("stationsTitle")} toolbar={<TimeSlider timeline={tl.data} ids={stations.map((s) => s.id)} at={at} onAt={setAt} days={days} onDays={setDays} />}>
      {graph.isPending ? (
        <Loading label={t("loading")} />
      ) : graph.isError ? (
        <ErrorState error={graph.error} onRetry={() => graph.refetch()} />
      ) : (
        <Card>
          {snap.isError && <ErrorState error={snap.error} onRetry={() => snap.refetch()} />}
          <div className="flex flex-wrap items-center gap-2 p-3">
            <SegmentedControl label={t("stationsFilter")} value={filter} onChange={setFilter} options={[{ value: "all", label: t("filterAll"), count: stations.length }, { value: "attention", label: t("filterAttention"), count: attention.length }]} />
            <ListFilter count={stations.length} value={search} onChange={setSearch} />
          </div>
          {found.length === 0 ? (
            <EmptyState title={t("stationsNone")} description={t("stationsNoneHint")} />
          ) : (
            <Table label={t("stationsTitle")}>
              <thead>
                <tr>
                  <Th>{t("kindStation")}</Th>
                  <Th>{t("condNow")}</Th>
                  <Th align="right">{t("colBattery")}</Th>
                  <Th align="right">{t("colLatency")}</Th>
                  <Th align="right">{t("colMass")}</Th>
                  <Th width="34%">{t("cardStrip", { days })}</Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => {
                  const st = states.get(s.id);
                  const m = st?.metrics;
                  const why = (st?.reasons ?? []).map((r) => reasonText(t, r, nameOf)).join(" · ");
                  const open = (preds.data ?? []).filter((p) => p.node_id === s.id && p.state === "open").length;
                  return (
                    <tr key={s.id} className="hover:bg-surface-2">
                      <Td>
                        <Link to={`${base}/stations/${encodeURIComponent(s.id)}${query}`} className="font-medium text-link hover:underline">{s.label}</Link>
                        <span className="block text-xs text-fg-muted">{s.sub}</span>
                      </Td>
                      <Td>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><ConditionGlyph condition={conditionOf(s.id)} />{conditionText(t, conditionOf(s.id))}</span>
                        {why && <span className="block text-xs text-fg-muted">{why}</span>}
                        {open > 0 && <span className="block text-xs text-warn">{t("cardPredicted", { count: open })}</span>}
                      </Td>
                      <Td align="right" className={flagged(st?.reasons, "battery")}>{num(m?.battery_v, 1)}</Td>
                      <Td align="right" className={flagged(st?.reasons, "latency")}>{num(m?.latency_s, 1)}</Td>
                      <Td align="right" className={flagged(st?.reasons, "mass")}>{num(m?.mass_max_pct, 0)}</Td>
                      <Td>{tl.data && <ConditionTrack runs={troubleRuns(tl.data, s.id)} from={from} to={to} at={at} />}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
          {found.length > 0 && <Pager {...pager} noun={t("stationsNoun")} />}
        </Card>
      )}
    </TwinPage>
  );
}
