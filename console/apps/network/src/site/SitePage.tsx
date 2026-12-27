import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Archive, EyeOff } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { useGateways, useLiveFeeds, usePermissions, useStationStatus } from "@openkaldera/sdk";
import { EmptyState, ErrorState, Loading, PageHeader, SegmentedControl, StatusIndicator, tabId, Tabs } from "@openkaldera/ui";
import {
  ChangeHistory,
  Gallery,
  KIND_LABEL,
  isCurrent,
  isRetired,
  ROLE_LABEL,
  workRecords,
  WorkLog,
  siteLabel,
  siteResource,
  useNetwork,
  WhoHasAccess,
  type NetworkDocument,
} from "@openkaldera/registry";
import { formatDateTime as formatDate } from "@openkaldera/i18n";
import { networkMessages } from "../messages";
import { linkProbes, type LinkProbe } from "../linkProbes";
import { SiteCameras } from "./SiteCameras";
import { PlaceActions } from "../shared/PlaceActions";
import { RoomsPanel } from "./RoomsPanel";
import { SiteOverviewTab } from "./SiteOverviewTab";
import { SiteReadingsTab } from "./SiteReadingsTab";
import { SiteSurveysTab } from "./SiteSurveysTab";

/** Related sections share one tab; `?tab=` names the section, so a link opens straight to it. */
const GROUPS = [["overview"], ["rooms"], ["cameras"], ["maintenance", "history"], ["surveys", "readings", "media"], ["access"]] as const;
/** Places with buildings: their rooms are on a tab of their own. */
const BUILDINGS = ["office", "post", "depot"];
type Tab = (typeof GROUPS)[number][number];

export function SitePage() {
  const t = useT(networkMessages);
  const { id = "" } = useParams();
  const net = useNetwork();
  const status = useStationStatus();
  const gateways = useGateways();
  const [params, setParams] = useSearchParams();
  const tab = GROUPS.flat().find((x) => x === params.get("tab")) ?? "overview";

  if (net.isPending) return <Loading label={t("loadingSite")} />;
  if (net.isError) return <ErrorState error={net.error} onRetry={() => net.refetch()} />;
  const doc = net.data;
  const site = doc.sites.find((s) => s.id === id);
  if (!site) {
    return (
      <EmptyState
        headingLevel={1}
        title={t("siteNotFound")}
        description={t("siteNotFoundBody")}
        action={
          <Link to="/network" className="text-sm font-medium text-link hover:underline">
            {t("backToNetwork")}
          </Link>
        }
      />
    );
  }
  const stationStatus = site.kind === "station" ? status.data?.stations.find((s) => s.station_id === site.code) : undefined;
  const st = site.planned_only ? "planned" : site.kind !== "station" ? "facility" : stationStatus?.status ?? "never_seen";

  const now = Date.now();
  return <SiteView doc={doc} siteId={site.id} status={st} probes={linkProbes(gateways.data ?? [], now)} now={now} tab={tab} onTab={(x) => setParams(x === "overview" ? {} : { tab: x }, { replace: true })} />;
}

function SiteView({
  doc,
  siteId,
  status,
  probes,
  now,
  tab,
  onTab,
}: {
  doc: NetworkDocument;
  siteId: string;
  status: "online" | "offline" | "never_seen" | "planned" | "facility";
  probes: Map<string, LinkProbe>;
  now: number;
  tab: Tab;
  onTab: (t: Tab) => void;
}) {
  const t = useT(networkMessages);
  const site = doc.sites.find((s) => s.id === siteId)!;
  const resource = siteResource(site);
  // A room, a link from here or a survey goes into this site; records are about it.
  const perms = usePermissions(resource, ["registry.sites.update", "live.feeds.create", "registry.sites.create", "registry.links.create", "registry.datasets.create", "registry.records.write"]);
  const canRecord = perms.can("registry.records.write");

  const attachments = useMemo(() => doc.attachments.filter((a) => a.object_id === siteId), [doc, siteId]);
  const live = useLiveFeeds();
  const cameras = useMemo(() => (live.data?.feeds ?? []).filter((f) => f.site_id === siteId), [live.data, siteId]);
  const datasets = useMemo(() => doc.datasets.filter((d) => d.site_id === siteId), [doc, siteId]);
  const readings = useMemo(() => doc.manual_observations.filter((m) => m.site_id === siteId), [doc, siteId]);
  const restricted = site.classification === "restricted";
  const rooms = doc.sites.filter((r) => r.parent_id === site.id && (!isRetired(r) || isRetired(site))).length;
  const work = workRecords(doc, "site", siteId).filter(isCurrent).length;
  const named = (text: string, count: number) => (count > 0 ? t("withCount", { text, count }) : text);
  const label: Record<Tab, string> = {
    overview: t("tabOverview"),
    rooms: named(t("tabRooms"), rooms),
    cameras: named(t("tabCameras"), cameras.length),
    maintenance: named(t("tabMaintenance"), work),
    history: t("tabHistory"),
    surveys: named(t("tabSurveys"), datasets.length),
    readings: named(t("tabReadings"), readings.length),
    media: named(t("tabMedia"), attachments.length),
    access: t("tabAccess"),
  };
  const groups = GROUPS.filter((g) => (g[0] !== "rooms" || BUILDINGS.includes(site.kind)) && (g[0] !== "cameras" || cameras.length > 0)) as readonly (readonly Tab[])[];
  const group = groups.find((g) => g.includes(tab)) ?? groups[0]!;
  const groupLabel = (g: readonly Tab[]) => (g[0] === "surveys" ? named(t("tabRecords"), datasets.length + readings.length + attachments.length) : label[g[0]!]);

  return (
    <>
      <PageHeader
        title={site.kind === "station" ? `${site.code} · ${site.display_name}` : site.display_name}
        meta={
          <>
            {status !== "facility" && status !== "planned" && <StatusIndicator status={status} />}
            <span>{[t("siteDescription", { kind: KIND_LABEL[site.kind], planned: String(site.planned_only) }), ...site.roles.map((r) => ROLE_LABEL[r])].join(" · ")}</span>
            {restricted && (
              <span role="note" className="inline-flex items-center gap-1.5" title={t("restrictedSiteBody")}>
                <EyeOff aria-hidden className="size-4 text-warn" />
                <span className="font-medium text-fg">{t("restrictedSite")}</span>
                <span className="sr-only">{t("restrictedSiteBody")}</span>
              </span>
            )}
          </>
        }
        actions={<PlaceActions doc={doc} site={site} labels afterDelete={site.kind === "station" ? "/network/stations" : "/network/places"} />}
      />

      {isRetired(site) && (
        <div role="note" className="mb-[var(--d-gap-l)] flex items-start gap-[var(--d-gap-s)] rounded-lg bg-surface px-[min(1rem,var(--d-pad))] py-[min(0.75rem,var(--d-pad))]">
          <Archive aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-muted" />
          <p className="type-body text-fg">
            <span className="font-semibold">{t("retiredSite", { when: formatDate(site.retired_at!, { dateStyle: "medium" }) })}</span>{" "}
            {site.retired_reason ? t("retiredBecause", { reason: site.retired_reason }) : null} {t("retiredSiteBody")}
          </p>
        </div>
      )}

      <Tabs label={t("siteSections")} value={group[0]!} onChange={onTab} panelId="site-panel" tabs={groups.map((g) => ({ id: g[0]!, label: groupLabel(g) }))} />

      <div id="site-panel" role="tabpanel" aria-labelledby={tabId("site-panel", group[0]!)} className="mt-[var(--d-gap-l)] flex flex-col gap-[var(--d-gap-l)]">
        {group.length > 1 && <SegmentedControl label={groupLabel(group)} value={tab} onChange={onTab} options={group.map((id) => ({ value: id, label: label[id] }))} />}
        {tab === "overview" && <SiteOverviewTab doc={doc} site={site} linkReason={perms.reason("registry.links.create")} probes={probes} now={now} />}

        {tab === "rooms" && BUILDINGS.includes(site.kind) && <RoomsPanel doc={doc} building={site} addReason={perms.reason("registry.sites.create")} />}

        {tab === "cameras" && <SiteCameras feeds={cameras} canManage={perms.can("live.feeds.create")} />}
        {tab === "maintenance" && <WorkLog doc={doc} objectType="site" objectId={siteId} canWrite={canRecord && !isRetired(site)} />}

        {tab === "history" && <ChangeHistory doc={doc} objectType="site" objectId={siteId} />}

        {tab === "media" && <Gallery doc={doc} objectType="site" objectId={siteId} name={siteLabel(site)} canUpload={canRecord} />}

        {tab === "surveys" && <SiteSurveysTab doc={doc} siteId={siteId} recordReason={perms.reason("registry.datasets.create")} />}

        {tab === "readings" && <SiteReadingsTab doc={doc} siteId={siteId} recordReason={perms.reason("registry.records.write")} />}

        {tab === "access" && <WhoHasAccess resource={resource} label={siteLabel(site)} />}
      </div>
    </>
  );
}
