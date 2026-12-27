import { ArrowRight, RefreshCw } from "lucide-react";
import { useRich, useT } from "@openkaldera/app-sdk";
import { tenantAppsMessages } from "./messages";
import { specText } from "./ports";
import { useCatalog } from "@openkaldera/sdk";
import { Button, Card, EmptyState, ErrorState, Loading, PageHeader } from "@openkaldera/ui";
import type { TenantApp } from "@openkaldera/sdk";

export function Apps() {
  const t = useT(tenantAppsMessages);
  const rich = useRich(tenantAppsMessages);
  const catalog = useCatalog();
  return (
    <>
      <PageHeader
        title={t("apps")}
        description={t("tenantAndResearchApps")}
        actions={
          <Button onClick={() => catalog.refetch()} disabled={catalog.isFetching}>
            <RefreshCw aria-hidden className={`size-4 ${catalog.isFetching ? "animate-spin" : ""}`} />
            {t("refresh")}
          </Button>
        }
      />

      {catalog.isPending && <Loading label={t("loadingApps")} />}
      {catalog.isError && <ErrorState error={catalog.error} onRetry={() => catalog.refetch()} />}
      {catalog.data && catalog.data.length === 0 && (
        <EmptyState
          headingLevel={2}
          title={t("noAppsRegistered")}
          description={t("addAFolderWith")}
        />
      )}

      {catalog.data && catalog.data.length > 0 && (
        <div className="grid gap-[var(--d-gap-l)] lg:grid-cols-[repeat(auto-fit,minmax(26rem,1fr))]">
          {catalog.data.map((app) => (
            <AppCard key={app.name} app={app} />
          ))}
        </div>
      )}

      <details className="mt-[var(--d-gap-l)] rounded-xl bg-surface">
        <summary className="cursor-pointer rounded-xl px-[var(--d-pad)] py-3 text-sm font-medium text-fg hover:bg-surface-2">{t("buildAnAppOn")}</summary>
        <p className="max-w-prose px-[var(--d-pad)] pb-[var(--d-pad)] pt-2 text-sm text-fg-muted">
          {rich("buildHowTo", { code: (c) => <code className="font-mono text-xs">{c}</code> })}
        </p>
      </details>
    </>
  );
}

function AppCard({ app }: { app: TenantApp }) {
  const t = useT(tenantAppsMessages);
  return (
    <Card className="flex flex-col p-5">
      <h2 className="type-heading break-words text-fg">{app.name}</h2>
      <p className="mt-0.5 text-xs text-fg-muted">{[app.owner ? t("owner", { owner: app.owner }) : t("unassigned"), app.layer || t("tenantApp"), app.language].filter(Boolean).join(" · ")}</p>

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2" aria-label={t("dataFlow", { name: app.name })} role="group">
        <PortList title={t("inputs")} ports={app.inputs} />
        <ArrowRight aria-hidden className="size-4 text-fg-subtle" />
        <PortList title={t("outputs")} ports={app.outputs} />
      </div>

      <dl className="mt-4 flex flex-col gap-3 text-sm">
        {app.freshness && (
          <div className="flex items-center gap-2">
            <dt className="text-xs font-medium text-fg-muted">{t("freshness")}</dt>
            <dd className="text-xs text-fg">{t("freshWithin", { freshness: app.freshness })}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs font-medium text-fg-muted">{t("permissions", { count: app.permissions.length })}</dt>
          <dd className="mt-1 flex flex-wrap gap-1.5">
            {app.permissions.length === 0 ? (
              <span className="text-fg-subtle">{t("nothing")}</span>
            ) : (
              app.permissions.map((p) => <Chip key={p} value={p} />)
            )}
          </dd>
        </div>
      </dl>

      <div className="mt-auto truncate pt-4 font-mono text-xs text-fg-subtle" title={app.source}>
        {app.source}
      </div>
    </Card>
  );
}

function PortList({ title, ports }: { title: string; ports: TenantApp["inputs"] }) {
  const t = useT(tenantAppsMessages);
  const kinds = Object.entries(ports);
  return (
    <div className="min-w-0 rounded-md bg-surface-2 p-2">
      <h3 className="text-xs font-medium text-fg-muted">{title}</h3>
      {kinds.length === 0 ? (
        <p className="mt-1 text-xs text-fg-subtle">{t("nothing")}</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-1">
          {kinds.map(([kind, specs]) => (
            <li key={kind} className="min-w-0 text-xs">
              <span className="font-medium text-fg">{kind}</span>
              {specs.map((spec, i) => {
                const text = specText(spec);
                return text ? (
                  <span key={i} className="block truncate font-mono text-fg-muted" title={text}>
                    {text}
                  </span>
                ) : null;
              })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Chip({ value }: { value: string }) {
  return <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-fg">{value}</span>;
}
