import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowRightLeft, Monitor, Trash2 } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { Button, Container, EmptyState, ErrorState, Loading, PageHeader, Status, Tabs, tabId } from "@openkaldera/ui";
import { resourceName, usePermissions } from "@openkaldera/sdk";
import { AssetOsDialog, ChangeHistory, deleteAsset, osLabel, DeleteDialog, Gallery, isCurrent, lifecycleLabel, LocationPanel, MaintenancePanel, placePath, registryMessages, siteLocation, TransitionDialog, useNetwork, WorkLog, workRecords } from "@openkaldera/registry";
import { format } from "@openkaldera/app-sdk";
import { assetsMessages } from "./messages";
import { LIFECYCLE_TONE } from "./AssetsPage";

const TABS = ["overview", "maintenance", "media", "history"] as const;
type Tab = (typeof TABS)[number];

/** One asset, with the work done on it wherever it was, its files and its change history. */
export function AssetPage() {
  const t = useT(assetsMessages);
  const { id = "" } = useParams();
  const net = useNetwork();
  const navigate = useNavigate();
  const perms = usePermissions(net.data?.assets.find((a) => a.id === id)?.name || resourceName("asset", id), ["registry.assets.update", "registry.assets.delete", "registry.records.write"]);
  const [dialog, setDialog] = useState<"state" | "delete" | "os" | null>(null);
  const [params, setParams] = useSearchParams();
  const tab: Tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "overview";
  const canUpdate = perms.can("registry.assets.update");
  if (net.isPending) return <Loading label={t("loadingAssets")} />;
  if (net.isError) return <ErrorState error={net.error} onRetry={() => net.refetch()} />;
  const doc = net.data;
  const a = doc.assets.find((x) => x.id === id);
  if (!a) {
    return (
      <EmptyState
        headingLevel={1}
        title={t("assetNotFound")}
        description={t("assetNotFoundBody", { id })}
        action={
          <Link to="/assets" className="text-sm font-medium text-link hover:underline">
            {t("backToAssets")}
          </Link>
        }
      />
    );
  }
  return (
    <>
      <PageHeader
        title={a.asset_tag}
        description={a.model}
        meta={<Status tone={LIFECYCLE_TONE[a.lifecycle] ?? "neutral"}>{lifecycleLabel(a.lifecycle)}</Status>}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canUpdate && a.lifecycle !== "decommissioned" && (
              <Button onClick={() => setDialog("state")}>
                <ArrowRightLeft aria-hidden className="size-4" />
                {t("changeState")}
              </Button>
            )}
            {canUpdate && a.kind === "edge-computer" && (
              <Button onClick={() => setDialog("os")}>
                <Monitor aria-hidden className="size-4" />
                {t("editOs")}
              </Button>
            )}
            {/* Only an asset still in stock can be deleted; the registry also checks it has no history or files. */}
            {perms.can("registry.assets.delete") && a.lifecycle === "in_stock" && (
              <Button variant="danger" onClick={() => setDialog("delete")}>
                <Trash2 aria-hidden className="size-4" />
                {t("deleteAsset")}
              </Button>
            )}
          </div>
        }
      />
      {dialog === "state" && <TransitionDialog open onClose={() => setDialog(null)} assetId={a.id} assetTag={a.asset_tag} from={a.lifecycle} doc={doc} />}
      {dialog === "os" && <AssetOsDialog open onClose={() => setDialog(null)} asset={a} />}
      {dialog === "delete" && (
        <DeleteDialog
          open
          title={format(registryMessages, "assetDeleteTitle", { tag: a.asset_tag })}
          body={format(registryMessages, "assetDeleteBody")}
          onClose={() => setDialog(null)}
          run={(reason) => deleteAsset(a.id, reason)}
          onDeleted={() => navigate("/assets")}
        />
      )}
      <Tabs
        label={t("assetSections")}
        value={tab}
        onChange={(x) => setParams(x === "overview" ? {} : { tab: x }, { replace: true })}
        panelId="asset-panel"
        tabs={[
          { id: "overview", label: t("tabOverview") },
          { id: "maintenance", label: t("tabMaintenance", { count: workRecords(doc, "asset", a.id).filter(isCurrent).length }) },
          { id: "media", label: t("tabMedia", { count: doc.attachments.filter((x) => x.object_type === "asset" && x.object_id === a.id).length }) },
          { id: "history", label: t("tabHistory") },
        ]}
      />
      <div id="asset-panel" role="tabpanel" aria-labelledby={tabId("asset-panel", tab)} className="mt-[var(--d-gap-l)]">
      {tab === "overview" && (
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <div className="grid gap-[var(--d-gap-l)] xl:grid-cols-[1fr_2fr]">
        <Container title={t("details")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-fg-muted">{t("kind")}</dt>
            <dd className="text-fg">{a.kind.replace("_", " ")}</dd>
            {a.kind === "edge-computer" && (
              <>
                <dt className="text-fg-muted">{t("os")}</dt>
                <dd className="text-fg">{a.os ? osLabel(a.os) : t("osNotRecorded")}</dd>
              </>
            )}
            <dt className="text-fg-muted">{t("serial")}</dt>
            <dd className="font-mono text-fg">{a.serial || "—"}</dd>
            <dt className="text-fg-muted">{t("location")}</dt>
            <dd className="text-fg">{a.site_id ? siteLocation(doc, a.site_id) : a.placement.kind === "storage" ? t("storeLocation", { store: a.placement.store ?? "—" }) : "—"}</dd>
          </dl>
        </Container>
        <LocationPanel
          doc={doc}
          target={{ type: "asset", id: a.id }}
          name={a.asset_tag}
          onSelect={(x) => navigate(placePath(doc, x))}
        />
        </div>
        <MaintenancePanel asset={a.id} />
      </div>
      )}
      {tab === "maintenance" && (
        <WorkLog doc={doc} objectType="asset" objectId={a.id} canWrite={perms.can("registry.records.write") && a.lifecycle !== "decommissioned"} description={format(registryMessages, "assetWorkDescription")} />
      )}
      {tab === "media" && <Gallery doc={doc} objectType="asset" objectId={a.id} name={a.asset_tag} canUpload={perms.can("registry.records.write")} />}
      {tab === "history" && <ChangeHistory doc={doc} objectType="asset" objectId={a.id} />}
      </div>
    </>
  );
}
