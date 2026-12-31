import { useState } from "react";
import { useSearchParams } from "react-router";
import { Lock } from "lucide-react";
import { formatRelative } from "@openkaldera/app-sdk";
import { useChosenVolcano, VolcanoMissing } from "@openkaldera/registry";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Alert, Button, EmptyState, ErrorState, Loading, PageHeader, tabId, Tabs, useNow } from "@openkaldera/ui";
import { useVolcanoes, type Volcano } from "./api";
import { Eruptions, RunDialog } from "./Eruptions";
import { useAT } from "./messages";
import { num } from "./model";
import { Outlook } from "./Outlook";
import { Guidance } from "./Result";
import { Scenarios } from "./Scenarios";
import { SettingsTab } from "./SettingsTab";

const TABS = ["outlook", "eruptions", "scenarios", "settings"] as const;
type Tab = (typeof TABS)[number];
const PERMISSIONS = ["ashfall.runs.read", "ashfall.runs.create", "ashfall.scenarios.update", "ashfall.scenarios.approve", "ashfall.settings.update"] as const;

export function AshfallPage() {
  const t = useAT();
  const perms = usePlatformPermissions([...PERMISSIONS]);
  const allowed = perms.can("ashfall.runs.read");
  const q = useVolcanoes(allowed);
  const { volcano, missing } = useChosenVolcano(q.data?.volcanoes);
  if (allowed && volcano) return <ForVolcano key={volcano.id} v={volcano} can={perms.can} />;
  return (
    <>
      <PageHeader title={t("appName")} />
      {!allowed ? (
        perms.pending ? <Loading label={t("loading")} /> : <EmptyState icon={Lock} title={t("noAccessTitle")} description={t("noAccessBody")} headingLevel={2} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading label={t("loading")} />
      ) : missing ? (
        <VolcanoMissing volcano={missing} app={t("appName")} />
      ) : (
        <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />
      )}
    </>
  );
}

function ForVolcano({ v, can }: { v: Volcano; can: (p: string) => boolean }) {
  const t = useAT();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const [level, setLevel] = useState(0);
  const tab = TABS.find((x) => x === params.get("tab")) ?? "outlook";
  const change = (patch: Record<string, string | null>) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [k, x] of Object.entries(patch)) if (x === null) next.delete(k); else next.set(k, x);
      return next;
    }, { replace: true });
  const show = (id: Tab) => change({ tab: id });
  const mayRun = can("ashfall.runs.create");
  const start = mayRun ? () => change({ new: "1" }) : undefined;
  return (
    <>
      <PageHeader title={t("appName")} actions={start && <Button variant="primary" onClick={start}>{t("newRun")}</Button>} />
      <div className="flex flex-col gap-[var(--d-gap)]">
        <Tabs label={t("appName")} tabs={TABS.map((id) => ({ id, label: t(`tab_${id}`) }))} value={tab} onChange={show} panelId="ashfall-panel" />
        {(tab === "outlook" || tab === "eruptions") && <><Guidance v={v} /><WindNotice v={v} now={now} /></>}
        <div role="tabpanel" id="ashfall-panel" aria-labelledby={tabId("ashfall-panel", tab)}>
          {tab === "outlook" && <Outlook v={v} now={now} level={level} onLevel={setLevel} onScenarios={() => show("scenarios")} />}
          {tab === "eruptions" && <Eruptions v={v} now={now} level={level} onLevel={setLevel} chosen={params.get("run")} onChoose={(run) => change({ run })} onNew={start} />}
          {tab === "scenarios" && <Scenarios v={v} canEdit={can("ashfall.scenarios.update")} canApprove={can("ashfall.scenarios.approve")} />}
          {tab === "settings" && <SettingsTab v={v} canEdit={can("ashfall.settings.update")} canValidate={can("ashfall.scenarios.approve")} />}
        </div>
      </div>
      {mayRun && params.get("new") === "1" && (
        <RunDialog v={v} heightM={num(params.get("height") ?? "")} onClose={() => change({ new: null, height: null })} onDone={(run) => change({ new: null, height: null, tab: "eruptions", run })} />
      )}
    </>
  );
}

function WindNotice({ v, now }: { v: Volcano; now: number }) {
  const t = useAT();
  const reason = v.wind.problem ? ` ${t("windProblem", { reason: v.wind.problem })}` : "";
  if (v.wind.state === "none") return <Alert type="error" header={t("noWindTitle")}>{t("noWindBody") + reason}</Alert>;
  if (v.wind.state === "stale") return <Alert type="warning" header={t("staleTitle")}>{t("staleBody", { when: v.wind.fetched_at ? formatRelative(v.wind.fetched_at, now) : "—" }) + reason}</Alert>;
  return null;
}
