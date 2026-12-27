/**
 * "If this fails, what is lost?": pick one or more nodes, see everything that goes dark on the diagram, the channels
 * lost, the coverage before and after, and which recent events would lose stations. Scenarios are saved to compare.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { X, Zap } from "lucide-react";
import { formatDateTime, formatNumber } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Badge, Button, Card, CardHeader, ErrorState, FigureStrip, Loading, Pager, Select, shortList, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { useGraph, useImpact, useSnapshot } from "../api/client";
import type { Condition, Impact, TwinGraph } from "../api/schemas";
import type { Effect } from "../model/impact";
import { singlePoints } from "../model/impact";
import { kindText, nodeLabel, useTT } from "../shared/condition";
import { DependencyGraph } from "../shared/DependencyGraph";
import { DisplayMenu } from "../shared/DisplayMenu";
import { coverageUnderlay, NetworkMap } from "../shared/NetworkMap";
import { TwinPage } from "../shared/TwinPage";
import { ScenarioDialog, Scenarios } from "./Scenarios";

const PICKABLE = ["station", "link", "post", "office", "repeater", "power", "gateway", "host"] as const;
const FIRST = 8;

export function ImpactPage() {
  const t = useTT();
  const [params, setParams] = useSearchParams();
  const failed = useMemo(() => (params.get("fail") ?? "").split(",").filter(Boolean), [params]);
  const setFailed = (ids: string[]) => setParams((p) => { const n = new URLSearchParams(p); if (ids.length) n.set("fail", ids.join(",")); else n.delete("fail"); return n; }, { replace: true });
  const graph = useGraph();
  const live = useSnapshot(null);
  const impact = useImpact(failed);
  const perms = usePlatformPermissions(["twin.scenarios.update"]);
  const [showPower, setShowPower] = useState(true);
  const [saving, setSaving] = useState(false);
  const [everyPoint, setEveryPoint] = useState(false);

  const g = graph.data;
  const byId = useMemo(() => new Map((g?.nodes ?? []).map((n) => [n.id, n])), [g]);
  const nameOf = (id: string) => nodeLabel(t, byId.get(id), id);
  const spof = useMemo(() => (g ? singlePoints(g) : []), [g]);

  if (graph.isPending) return <TwinPage title={t("impactTitle")}><Loading label={t("loading")} /></TwinPage>;
  if (graph.isError || !g) return <TwinPage title={t("impactTitle")}><ErrorState error={graph.error} onRetry={() => graph.refetch()} /></TwinPage>;

  const options = PICKABLE.flatMap((k) => g.nodes.filter((n) => n.kind === k && !failed.includes(n.id)).map((n) => ({ value: n.id, label: `${kindText(t, n.kind)} · ${nameOf(n.id)}` })));

  const stationCount = g.nodes.filter((n) => n.kind === "station").length;
  const scenarios = <Scenarios nameOf={nameOf} canEdit={perms.can("twin.scenarios.update")} editReason={perms.reason("twin.scenarios.update")} onLoad={(s) => setFailed(s.failed)} />;

  const toolbar = (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[14rem] flex-1 sm:max-w-sm">
          <Select aria-label={t("impactPick")} value="" placeholder={failed.length ? t("impactPickMore") : t("impactPickPlaceholder")} onChange={(e) => e.target.value && setFailed([...failed, e.target.value])} options={options} />
        </div>
        {failed.length > 0 && (
          <>
            <Button variant="ghost" onClick={() => setFailed([])}>{t("impactClear")}</Button>
            <Button variant="secondary" className="ms-auto" onClick={() => setSaving(true)} disabled={!perms.can("twin.scenarios.update")} disabledReason={perms.reason("twin.scenarios.update")}>{t("scenarioSave")}</Button>
          </>
        )}
      </div>
      {failed.length > 0 && (
        <ul aria-label={t("impactFailing")} className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
          {failed.map((id) => (
            <li key={id} className="inline-flex items-center gap-1 rounded-md bg-bad-soft py-0.5 ps-2 pe-0.5 text-xs font-medium text-fg">
              <Zap aria-hidden className="size-3 text-bad" />
              {nameOf(id)}
              <button type="button" aria-label={t("impactRemove", { name: nameOf(id) })} onClick={() => setFailed(failed.filter((x) => x !== id))} className="grid size-5 place-items-center rounded hover:bg-bad-soft-2 focus-visible:outline-2 focus-visible:outline-accent">
                <X aria-hidden className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <TwinPage title={t("impactTitle")} description={t("impactDescription")} toolbar={toolbar}>
      {failed.length === 0 ? (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <Card>
            <CardHeader title={spof.length ? t("spofTitle") : t("spofNone")} description={spof.length ? t("spofDescription") : t("spofNoneHint")} />
            {spof.length > 0 && (
              <ul className="px-2 pb-3">
                {(everyPoint ? spof : spof.slice(0, FIRST)).map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => setFailed([s.id])} className="grid w-full grid-cols-[minmax(0,14rem)_minmax(0,1fr)_5.5rem] items-center gap-3 rounded-md px-2 py-1.5 text-start text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent">
                      <span className="truncate font-medium text-fg">{nameOf(s.id)}</span>
                      <span aria-hidden className="h-2 rounded-sm bg-surface-2"><span className="block h-2 rounded-sm bg-fg-muted" style={{ width: `${(s.stations / Math.max(1, stationCount)) * 100}%` }} /></span>
                      <span className="text-end tabular-nums text-fg-muted">{t("spofStations", { count: s.stations })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {spof.length > FIRST && (
              <div className="px-4 pb-3">
                <Button size="xs" variant="ghost" aria-expanded={everyPoint} onClick={() => setEveryPoint(!everyPoint)}>{everyPoint ? t("lanesFewer") : t("lanesMore", { count: spof.length - FIRST })}</Button>
              </div>
            )}
          </Card>
          {scenarios}
        </div>
      ) : impact.isError ? (
        <ErrorState error={impact.error} onRetry={() => impact.refetch()} />
      ) : !impact.data ? (
        <Loading label={t("impactRunning")} />
      ) : (
        <ImpactResult g={g} impact={impact.data} failed={failed} live={new Map((live.data?.nodes ?? []).map((n) => [n.id, n.condition]))} showPower={showPower} setShowPower={setShowPower}>
          {scenarios}
        </ImpactResult>
      )}
      <ScenarioDialog open={saving} scenario={null} failed={failed} onClose={() => setSaving(false)} />
    </TwinPage>
  );
}

function ImpactResult({ g, impact, failed, live, showPower, setShowPower, children }: { g: TwinGraph; impact: Impact; failed: string[]; live: Map<string, Condition>; showPower: boolean; setShowPower: (v: boolean) => void; children: ReactNode }) {
  const t = useTT();
  const s = impact.summary;
  const effects = useMemo(() => new Map<string, Effect>(impact.affected.map((a) => [a.id, { effect: a.effect, path: a.path }])), [impact]);
  const after = useMemo(() => {
    const m = new Map(live);
    for (const [id, e] of effects) m.set(id, e.effect === "down" ? "down" : "degraded");
    return m;
  }, [live, effects]);
  const areaDrop = s.locatable_km2_before > 0 ? Math.round((1 - s.locatable_km2_after / s.locatable_km2_before) * 100) : 0;
  const [onlyAffected, setOnlyAffected] = useState(g.nodes.length > 40);
  const affected = useMemo(() => new Set([...failed, ...effects.keys()]), [failed, effects]);
  const affectedEvents = impact.events.filter((e) => e.lost_stations.length > 0);
  const { rows, pager } = usePaged(affectedEvents, failed.join(","));
  const km2 = (v: number) => formatNumber(v, { maximumFractionDigits: 0 });
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <FigureStrip
        label={t("impactTitle")}
        items={[
          { label: t("impStations"), lead: true, tone: s.stations_lost ? "bad" : "neutral", value: t("ofTotal", { n: s.stations_lost, total: s.stations_total }), hint: impact.stations_lost.length ? shortList(impact.stations_lost) : impact.stations_degraded.length ? t("impDegradedOnly", { list: shortList(impact.stations_degraded) }) : t("impNoneLost") },
          { label: t("impChannels"), tone: s.channels_lost ? "bad" : "neutral", value: t("ofTotal", { n: s.channels_lost, total: s.channels_total }) },
          { label: t("impArea"), tone: areaDrop > 0 ? "warn" : "neutral", value: km2(s.locatable_km2_after), unit: "km²", hint: areaDrop > 0 ? t("impAreaHint", { before: km2(s.locatable_km2_before), pct: areaDrop }) : t("impAreaSame") },
          { label: t("impEvents"), tone: s.events_unlocatable ? "bad" : s.events_degraded ? "warn" : "neutral", value: s.events_checked ? t("ofTotal", { n: s.events_degraded, total: s.events_checked }) : "—", hint: s.events_checked ? t("impEventsHint", { count: s.events_unlocatable }) : t("impEventsNone") },
        ]}
      />
      <Card>
        <CardHeader
          title={t("impGraphTitle")}
          actions={
            <DisplayMenu
              items={[
                { key: "affected", label: t("onlyAffected"), checked: onlyAffected, toggle: true, onSelect: () => setOnlyAffected(!onlyAffected) },
                { key: "power", label: t("showPower"), checked: showPower, toggle: true, onSelect: () => setShowPower(!showPower) },
              ]}
            />
          }
        />
        <div className="px-3 pb-3">
          <DependencyGraph graph={g} conditions={after} effects={effects} failed={new Set(failed)} only={onlyAffected ? affected : undefined} hidePower={!showPower} label={t("impGraphTitle")} />
        </div>
      </Card>
      <Card>
        <CardHeader title={t("coverageTitle")} description={t("coverageDescription", { km: impact.coverage.radius_km })} />
        <div className="grid gap-3 px-3 pb-2 lg:grid-cols-2">
          <figure className="min-w-0">
            <figcaption className="mb-1 text-sm font-medium text-fg">{t("coverageBefore", { km2: formatNumber(s.locatable_km2_before, { maximumFractionDigits: 0 }) })}</figcaption>
            <NetworkMap graph={g} conditions={live} label={t("coverageBeforeLabel")} underlay={coverageUnderlay(impact.coverage, "before")} />
          </figure>
          <figure className="min-w-0">
            <figcaption className="mb-1 text-sm font-medium text-fg">{t("coverageAfter", { km2: formatNumber(s.locatable_km2_after, { maximumFractionDigits: 0 }) })}</figcaption>
            <NetworkMap graph={g} conditions={after} label={t("coverageAfterLabel")} underlay={coverageUnderlay(impact.coverage, "after")} />
          </figure>
        </div>
        <ul aria-label={t("coverageLegend")} className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-3 text-xs text-fg-muted">
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-sm" style={{ background: "var(--c-ok)", opacity: 0.5 }} />{t("covGood")}</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-sm" style={{ background: "var(--c-info)", opacity: 0.45 }} />{t("covFair")}</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-sm" style={{ background: "var(--c-warn)", opacity: 0.35 }} />{t("covDetect")}</li>
        </ul>
      </Card>
      <Card>
        <CardHeader title={t("eventsTitle")} />
        {affectedEvents.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-fg-muted">{impact.events.length === 0 ? t("eventsNoneHint") : t("eventsUnaffected", { count: impact.events.length })}</p>
        ) : (
          <>
            <Table label={t("eventsTitle")}>
              <thead>
                <tr>
                  <Th>{t("evTime")}</Th>
                  <Th align="right">{t("evMagnitude")}</Th>
                  <Th align="right">{t("evStations")}</Th>
                  <Th>{t("evLocation")}</Th>
                  <Th>{t("evLost")}</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <Td>{formatDateTime(e.time, { dateStyle: "medium", timeStyle: "short" })}</Td>
                    <Td align="right"><span className="tabular-nums">{e.magnitude === null ? "—" : formatNumber(e.magnitude, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span></Td>
                    <Td align="right"><span className="tabular-nums">{t("evStationsValue", { before: e.stations_before, after: e.stations_after })}</span></Td>
                    <Td>{e.locatable_before && !e.locatable_after ? <Badge tone="bad">{t("evLostLocation")}</Badge> : <span className="text-fg-muted">{e.locatable_after ? t("evStillLocated") : t("evNotLocated")}</span>}</Td>
                    <Td><span title={e.lost_stations.join(", ")}>{shortList(e.lost_stations)}{e.basis === "estimated" ? ` · ${t("evEstimated")}` : ""}</span></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {affectedEvents.length > 25 && <Pager {...pager} noun={t("eventsNoun")} />}
          </>
        )}
      </Card>
      {impact.channels_lost.length > 0 && (
        <Card>
          <CardHeader title={t("channelsTitle", { count: impact.channels_lost.length })} />
          <ul tabIndex={0} aria-label={t("channelsTitle", { count: impact.channels_lost.length })} className="flex max-h-64 flex-wrap gap-1.5 overflow-y-auto px-4 pb-4">
            {impact.channels_lost.map((c) => <li key={c} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-fg">{c.replace(/^FDSN:/, "")}</li>)}
          </ul>
        </Card>
      )}
      {children}
    </div>
  );
}
