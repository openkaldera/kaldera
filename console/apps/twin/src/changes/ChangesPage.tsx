/**
 * What changed between two times, from every source: changes per day, the nodes whose condition differs between the two
 * ends (one line when none does), and the list, filtered by source and kind.
 */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { ArrowRight } from "lucide-react";
import { inputZone, useDisplayZone } from "@openkaldera/app-sdk";
import { Card, CardHeader, DailyBars, dailyCounts, ErrorState, FilterBar, Input, Loading, Pager, SegmentedControl, Select, usePaged } from "@openkaldera/ui";
import { useChanges, useGraph, useSnapshot } from "../api/client";
import { CHANGE_KINDS, CHANGE_SOURCES, type ChangeKind, type ChangeSource } from "../api/schemas";
import { diffConditions } from "../model/asof";
import { groupChanges } from "../model/changes";
import { ConditionGlyph, conditionText, nodeLabel, useTT } from "../shared/condition";
import { SideCard } from "../shared/SideCard";
import { TwinPage } from "../shared/TwinPage";
import { ChangeList, changeKindText, changeText, sourceText } from "./ChangeList";

const DAY = 86_400_000;
const PRESETS = [1, 7, 30] as const;

export function ChangesPage() {
  const t = useTT();
  const zone = inputZone(useDisplayZone());
  const [params, setParams] = useSearchParams();
  const now = useMemo(() => Math.floor(Date.now() / 60_000) * 60_000, []);
  const toParam = params.get("to") ?? params.get("at");
  const to = toParam && !Number.isNaN(Date.parse(toParam)) ? new Date(Math.min(now, Date.parse(toParam))).toISOString() : new Date(now).toISOString();
  const fromParam = params.get("from");
  const from = fromParam && !Number.isNaN(Date.parse(fromParam)) && Date.parse(fromParam) < Date.parse(to) ? fromParam : new Date(Date.parse(to) - 7 * DAY).toISOString();
  const set = (patch: Record<string, string | null>) => setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(patch)) if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const graph = useGraph();
  const changes = useChanges(from, to);
  const a = useSnapshot(from);
  const b = useSnapshot(Date.parse(to) >= now - 60_000 ? null : to);
  const [source, setSource] = useState<ChangeSource | "all">("all");
  const [kind, setKind] = useState<ChangeKind | "all">("all");
  const [q, setQ] = useState("");

  const byId = new Map((graph.data?.nodes ?? []).map((n) => [n.id, n]));
  const nameOf = (id: string) => nodeLabel(t, byId.get(id), id);
  const list = changes.data ?? [];
  const shown = list.filter((c) => (source === "all" || c.source === source) && (kind === "all" || c.kind === kind) && (!q || `${nameOf(c.node_id)} ${changeText(t, c, nameOf)} ${c.actor}`.toLowerCase().includes(q.toLowerCase())));
  const paged = usePaged(groupChanges(shown), `${from} ${to} ${source} ${kind} ${q}`);
  const diff = a.data && b.data ? diffConditions(a.data.nodes, b.data.nodes).filter((d) => byId.has(d.id)) : [];
  const spanDays = Math.max(1, Math.ceil((Date.parse(to) - Date.parse(from)) / DAY));

  const preset = String(PRESETS.find((d) => Math.abs(Date.parse(to) - Date.parse(from) - d * DAY) < 60_000 && Date.parse(to) >= now - 60_000) ?? "");
  const recorded = !(a.data && a.data.nodes.length > 0 && a.data.nodes.every((n) => n.reasons.includes("not-recorded")));
  const differs = recorded && diff.length > 0;

  return (
    <TwinPage
      title={t("changesTitle")}
      description={t("changesDescription")}
      toolbar={
        <>
          <SegmentedControl label={t("changesPreset")} value={preset} onChange={(v) => set({ from: new Date(now - Number(v) * DAY).toISOString(), to: null, at: null })} options={PRESETS.map((d) => ({ value: String(d), label: d === 1 ? t("preset24h") : t("rangeDays", { days: d }) }))} />
          <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
            <span className="w-56 max-w-full"><Input type="datetime-local" aria-label={zone.label(t("changesFrom"))} title={zone.label(t("changesFrom"))} value={zone.show(from)} max={zone.show(to)} onChange={(e) => zone.iso(e.target.value) && set({ from: zone.iso(e.target.value) })} /></span>
            <ArrowRight aria-hidden className="size-4 text-fg-subtle" />
            <span className="w-56 max-w-full"><Input type="datetime-local" aria-label={zone.label(t("changesTo"))} title={zone.label(t("changesTo"))} value={zone.show(to)} max={zone.show(now)} onChange={(e) => zone.iso(e.target.value) && set({ to: zone.iso(e.target.value), at: null })} /></span>
            <span className="text-xs text-fg-muted">{zone.name}</span>
          </div>
        </>
      }
    >
      {graph.isPending ? (
        <Loading label={t("loading")} />
      ) : graph.isError ? (
        <ErrorState error={graph.error} onRetry={() => graph.refetch()} />
      ) : (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <div className={differs ? "grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_22rem]" : "grid"}>
            <Card>
              <CardHeader title={t("changesPerDay")} />
              <div className="px-4 pb-4">
                <DailyBars label={t("changesPerDay")} height={differs ? 140 : 96} days={dailyCounts(list.map((c) => c.at), Math.min(30, spanDays), Date.parse(to))} />
              </div>
              {!differs && (
                <div className="border-t border-line px-4 py-3 text-sm">
                  {a.isError || b.isError ? (
                    <ErrorState error={a.error ?? b.error} onRetry={() => { void a.refetch(); void b.refetch(); }} />
                  ) : (
                    <p className="text-fg-muted"><span className="font-medium text-fg">{t("diffTitle")}</span> · {!a.data || !b.data ? t("loading") : recorded ? t("diffNone") : t("diffNotRecordedHint")}</p>
                  )}
                </div>
              )}
            </Card>
            {differs && (
              <SideCard>
                <CardHeader title={t("diffTitle")} />
                <ul className="pb-2">
                  {diff.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-4 py-1.5 text-sm">
                      <span className="min-w-0 flex-1 font-medium text-fg">{nameOf(d.id)}</span>
                      <span className="inline-flex items-center gap-1 text-xs text-fg-muted"><ConditionGlyph condition={d.from} />{conditionText(t, d.from)}</span>
                      <ArrowRight role="img" aria-label={t("diffBecame")} className="size-3.5 text-fg-subtle" />
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-fg"><ConditionGlyph condition={d.to} />{conditionText(t, d.to)}</span>
                    </li>
                  ))}
                </ul>
              </SideCard>
            )}
          </div>
          <Card>
            <FilterBar
              value={q}
              onChange={setQ}
              placeholder={t("changesSearch")}
              label={t("changesSearch")}
              count={shown.length}
              actions={
                <>
                  <Select width="auto" aria-label={t("changesSource")} value={source} onChange={(e) => setSource(e.target.value as ChangeSource | "all")} options={[{ value: "all", label: t("allSources") }, ...CHANGE_SOURCES.map((s) => ({ value: s, label: sourceText(t, s) }))]} />
                  <Select width="auto" aria-label={t("changesKind")} value={kind} onChange={(e) => setKind(e.target.value as ChangeKind | "all")} options={[{ value: "all", label: t("allKinds") }, ...CHANGE_KINDS.map((k) => ({ value: k, label: changeKindText(t, k) }))]} />
                </>
              }
            />
            {changes.isError ? <ErrorState error={changes.error} onRetry={() => changes.refetch()} /> : <ChangeList graph={graph.data} groups={paged.rows} loading={changes.isPending} />}
            {shown.length > 0 && <Pager {...paged.pager} noun={t("changesNoun")} />}
          </Card>
        </div>
      )}
    </TwinPage>
  );
}
