import { useRef, useState } from "react";
import { clsx } from "clsx";
import { useSearchParams } from "react-router";
import { useT } from "@openkaldera/app-sdk";
import { WhoHasAccess } from "@openkaldera/registry";
import { resourceName, useExternalApps } from "@openkaldera/sdk";
import { Card, ListFilter, PageHeader, textMatches } from "@openkaldera/ui";
import { AppIconOf, useConsoleApps } from "./AppPicker";
import { ExternalAppsPanel } from "./ExternalApps";
import { accessMessages } from "./messages";

/** Who may open each app (app_user on the app, or on the platform for every app), and the external apps registered
 * at runtime. */
export function AppsAccessPage() {
  const t = useT(accessMessages);
  const apps = useConsoleApps();
  const external = useExternalApps();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const ext = external.data?.find((a) => a.id === params.get("app"));
  const selected = ext
    ? { id: ext.id, name: (typeof ext.manifest?.name === "string" && ext.manifest.name) || ext.id }
    : (apps.find((a) => a.id === params.get("app")) ?? apps[0]);
  const pick = (id: string) => setParams({ app: id }, { replace: true });
  const found = query.trim() ? apps.filter((a) => textMatches(query.trim(), a.name)) : apps;
  const choose = (id: string) => {
    pick(id);
    top.current?.scrollIntoView?.({ block: "nearest" });
  };
  return (
    <>
      <PageHeader title={t("appsTitle")} />
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <div ref={top} className="grid items-start gap-[var(--d-gap-l)] lg:grid-cols-[16rem_minmax(0,1fr)]">
          <Card className="flex flex-col gap-2 p-3">
            <ListFilter count={apps.length} value={query} onChange={setQuery} label={t("appsSearch")} className="w-full" />
            <ul aria-label={t("appsPick")} className="flex max-h-56 flex-col overflow-y-auto lg:max-h-[36rem]">
              {found.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    aria-pressed={selected?.id === a.id}
                    onClick={() => pick(a.id)}
                    className={clsx(
                      "flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1 text-start text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                      selected?.id === a.id ? "bg-accent-soft font-medium text-accent" : "text-fg-muted hover:bg-surface-2 hover:text-fg",
                    )}
                  >
                    <AppIconOf app={a} />
                    <span className="min-w-0 truncate">{a.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            {found.length === 0 && <p className="px-2.5 pb-1 text-sm text-fg-muted">{t("appsNoMatch")}</p>}
          </Card>
          {selected && <WhoHasAccess key={selected.id} resource={resourceName("app", selected.id)} label={selected.name} />}
        </div>
        <ExternalAppsPanel selected={ext?.id} onSelect={choose} />
      </div>
    </>
  );
}
