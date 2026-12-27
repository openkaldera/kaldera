/**
 * The network twin: every station, place, link and gateway coloured by its condition, at any time of the replay
 * window, with what depends on what. The map leads, beside it what is in trouble and what changed last; below, the lanes
 * of the window.
 */
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { Card, CardHeader, ErrorState, FigureStrip, Loading, SegmentedControl } from "@openkaldera/ui";
import { useChanges, useGraph, useSnapshot, useSummary, useTimeline } from "../api/client";
import type { NodeState } from "../api/schemas";
import { groupChanges } from "../model/changes";
import { TimeSlider, useAsOf, useAsOfQuery } from "../shared/AsOf";
import { ConditionGlyph, conditionText, nodeLabel, reasonText, useTT, WORST_FIRST } from "../shared/condition";
import { ConditionLanes } from "../shared/ConditionLanes";
import { DependencyGraph } from "../shared/DependencyGraph";
import { DisplayMenu } from "../shared/DisplayMenu";
import { useBase } from "../shared/links";
import { NetworkMap } from "../shared/NetworkMap";
import { SideCard } from "../shared/SideCard";
import { TwinPage } from "../shared/TwinPage";
import { ChangeList } from "../changes/ChangeList";
import { NodePanel } from "./NodePanel";

export function NetworkPage() {
  const t = useTT();
  const base = useBase();
  const query = useAsOfQuery();
  const { at, setAt, days, setDays } = useAsOf();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "graph" ? "graph" : "map";
  const selected = params.get("node");
  const showPower = params.get("power") === "1";
  const setParam = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const graph = useGraph();
  const snap = useSnapshot(at);
  const summary = useSummary(at);
  const tl = useTimeline(days);
  const anchor = at ? Date.parse(at) : Math.floor(Date.now() / 60_000) * 60_000;
  const changes = useChanges(new Date(anchor - days * 86_400_000).toISOString(), new Date(anchor).toISOString());

  const states = useMemo(() => new Map<string, NodeState>((snap.data?.nodes ?? []).map((n) => [n.id, n])), [snap.data]);
  const conditions = useMemo(() => new Map([...states].map(([k, v]) => [k, v.condition])), [states]);
  const reasons = useMemo(() => new Map([...states].map(([k, v]) => [k, v.reasons])), [states]);
  const stationIds = useMemo(() => (graph.data?.nodes ?? []).filter((n) => n.kind === "station").map((n) => n.id), [graph.data]);

  if (graph.isPending) return <TwinPage title={t("networkTitle")}><Loading label={t("loading")} /></TwinPage>;
  if (graph.isError) return <TwinPage title={t("networkTitle")}><ErrorState error={graph.error} onRetry={() => graph.refetch()} /></TwinPage>;
  const g = graph.data;
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const nameOf = (id: string) => nodeLabel(t, byId.get(id), id);
  const s = summary.data;
  const attention = g.nodes
    .filter((n) => n.kind !== "platform" && (conditions.get(n.id) ?? "ok") !== "ok")
    .sort((a, b) => WORST_FIRST[conditions.get(a.id)!] - WORST_FIRST[conditions.get(b.id)!] || a.label.localeCompare(b.label));
  const laneIds = [...stationIds, ...g.nodes.filter((n) => n.kind === "gateway" || n.kind === "link").map((n) => n.id)];

  const forecastHref = `${base}/forecasts`;
  const drawing = (
    <Card>
      <CardHeader
        title={view === "map" ? t("mapTitle") : t("graphTitle")}
        actions={
          <>
            {view === "graph" && <DisplayMenu items={[{ key: "power", label: t("showPower"), checked: showPower, toggle: true, onSelect: () => setParam("power", showPower ? null : "1") }]} />}
            <SegmentedControl label={t("viewLabel")} value={view} onChange={(v) => setParam("view", v === "map" ? null : v)} options={[{ value: "map", label: t("viewMap") }, { value: "graph", label: t("viewGraph") }]} />
          </>
        }
      />
      <div className="px-3 pb-3">
        {snap.isError ? (
          <ErrorState error={snap.error} onRetry={() => snap.refetch()} />
        ) : view === "map" ? (
          <NetworkMap graph={g} conditions={conditions} reasons={reasons} selected={selected} onSelect={(id) => (byId.has(id) ? setParam("node", id) : undefined)} label={t("mapLabel")} />
        ) : (
          <DependencyGraph graph={g} conditions={conditions} selected={selected} onSelect={(id) => setParam("node", selected === id ? null : id)} hidePower={!showPower} label={t("graphLabel")} />
        )}
      </div>
    </Card>
  );
  const trouble = (
    <section aria-label={t("attentionTitle")}>
      {!snap.data ? (
        <>
          <CardHeader title={t("attentionTitle")} />
          {snap.isError ? <ErrorState error={snap.error} onRetry={() => snap.refetch()} /> : <Loading label={t("loading")} />}
        </>
      ) : attention.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-4 text-sm font-medium text-fg"><ConditionGlyph condition="ok" />{t("attentionNone")}</p>
      ) : (
        <>
          <CardHeader title={t("attentionTitle")} />
          <ul className="pb-2">
            {attention.map((n) => {
              const c = conditions.get(n.id)!;
              return (
                <li key={n.id}>
                  <button type="button" onClick={() => setParam("node", n.id)} className="flex w-full items-start gap-2.5 px-4 py-2 text-start hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
                    <ConditionGlyph condition={c} className="mt-1" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-fg">{nameOf(n.id)}</span>
                      <span className="block text-xs text-fg-muted">{[conditionText(t, c), ...(reasons.get(n.id) ?? []).map((r) => reasonText(t, r, nameOf))].join(" · ")}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
  const latest = (
    <section aria-label={t("recentTitle")}>
      <CardHeader title={t("recentTitle")} actions={<Link to={`${base}/changes${query}`} className="text-sm text-link hover:underline">{t("recentAll")}</Link>} />
      {changes.isError ? <ErrorState error={changes.error} onRetry={() => changes.refetch()} /> : <ChangeList graph={g} groups={groupChanges(changes.data ?? []).slice(0, 10)} loading={changes.isPending} compact />}
    </section>
  );
  const panel = selected && byId.has(selected) ? { graph: g, id: selected, state: states.get(selected), states, timeline: tl.data, onSelect: (id: string) => setParam("node", id), onClose: () => setParam("node", null), query } : null;

  return (
    <TwinPage
      title={t("networkTitle")}
      description={t("networkDescription")}
      toolbar={<TimeSlider timeline={tl.data} ids={stationIds} at={at} onAt={setAt} days={days} onDays={setDays} />}
    >
      <div className="flex flex-col gap-[var(--d-gap)]">
        <FigureStrip
          label={t("networkTitle")}
          items={[
            { label: t("tileHealthy"), lead: true, tone: s?.stations.down ? "bad" : s?.stations.degraded ? "warn" : "neutral", value: s ? t("ofTotal", { n: s.stations.ok, total: s.stations.total }) : "—", hint: s && s.stations.degraded + s.stations.down > 0 ? t("tileHealthyHint", { degraded: s.stations.degraded, down: s.stations.down }) : undefined },
            { label: t("tileLinksAtRisk"), tone: s && s.links.degraded + s.links.down > 0 ? "warn" : "neutral", value: s ? t("ofTotal", { n: s.links.degraded + s.links.down, total: s.links.total }) : "—", hint: s?.links.down ? t("tileLinksHint", { down: s.links.down }) : undefined },
            { label: t("tileForecast"), href: forecastHref, tone: s?.forecast_issues_14d ? "warn" : "neutral", value: s?.forecast_issues_14d ?? "—", hint: s ? t("tileForecastHint", { open: s.open_predictions }) : undefined },
          ]}
        />
        {view === "map" ? (
          <div className="grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_22rem]">
            {drawing}
            <SideCard>{panel ? <NodePanel {...panel} /> : <>{trouble}{latest}</>}</SideCard>
          </div>
        ) : (
          <>
            {drawing}
            <Card>{panel ? <NodePanel {...panel} wide /> : <div className="grid lg:grid-cols-2">{trouble}{latest}</div>}</Card>
          </>
        )}
        <Card>
          <CardHeader title={t("replayTitle")} />
          <div className="px-4 pb-4">
            {tl.data ? <ConditionLanes label={t("replayTitle")} graph={g} timeline={tl.data} ids={laneIds} at={at} /> : tl.isError ? <ErrorState error={tl.error} onRetry={() => tl.refetch()} /> : <Loading label={t("loading")} />}
          </div>
        </Card>
      </div>
    </TwinPage>
  );
}
