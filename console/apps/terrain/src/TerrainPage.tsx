import { useSearchParams } from "react-router";
import { Lock } from "lucide-react";
import { useChosenVolcano, VolcanoMissing } from "@openkaldera/registry";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { EmptyState, ErrorState, Loading, PageHeader, tabId, Tabs } from "@openkaldera/ui";
import { useVolcanoes, type Volcano } from "./api";
import { Growth } from "./dome/Growth";
import { Flows } from "./flows/Flows";
import { useTT } from "./messages";
import { SettingsTab } from "./SettingsTab";
import { Surveys } from "./Surveys";

const TABS = ["flows", "dome", "maps", "settings"] as const;
type Tab = (typeof TABS)[number];
const PERMISSIONS = ["terrain.runs.read", "terrain.scenarios.update", "terrain.scenarios.approve", "terrain.surveys.update", "terrain.surveys.delete", "terrain.settings.update", "lahar.status.read"] as const;

export function TerrainPage() {
  const t = useTT();
  const perms = usePlatformPermissions([...PERMISSIONS]);
  const allowed = perms.can("terrain.runs.read");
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
  const t = useTT();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((x) => x === params.get("tab")) ?? "flows";
  const change = (patch: Record<string, string | null>) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [k, x] of Object.entries(patch)) if (x === null) next.delete(k); else next.set(k, x);
      return next;
    }, { replace: true });
  const show = (id: Tab) => change({ tab: id });
  return (
    <>
      <PageHeader title={t("appName")} />
      <div className="flex flex-col gap-[var(--d-gap)]">
        <Tabs label={t("appName")} tabs={TABS.map((id) => ({ id, label: t(`tab_${id}`) }))} value={tab} onChange={show} panelId="terrain-panel" />
        <div role="tabpanel" id="terrain-panel" aria-labelledby={tabId("terrain-panel", tab)}>
          {tab === "flows" && (
            <Flows v={v} chosen={params.get("scenario")} onChoose={(scenario) => change({ scenario })} onMaps={() => show("maps")}
              rights={{ edit: can("terrain.scenarios.update"), approve: can("terrain.scenarios.approve"), rivers: can("lahar.status.read") }} />
          )}
          {tab === "dome" && <Growth v={v} canOutline={can("terrain.settings.update")} chosen={params.get("survey")} onChoose={(survey) => change({ survey })} onMaps={() => show("maps")} />}
          {tab === "maps" && <Surveys v={v} canEdit={can("terrain.surveys.update")} canDelete={can("terrain.surveys.delete")} />}
          {tab === "settings" && <SettingsTab v={v} canEdit={can("terrain.settings.update")} canValidate={can("terrain.scenarios.approve")} />}
        </div>
      </div>
    </>
  );
}
