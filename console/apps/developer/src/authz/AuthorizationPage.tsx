import { Link, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { Check, Minus, X } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { DOMAIN, RESOURCE_TYPES } from "@openkaldera/sdk";
import { Card, EmptyState, FilterBar, PageHeader, Tabs, tabId } from "@openkaldera/ui";
import type { Developer } from "../content/useContent";
import { messages, type MessageKey } from "../messages";
import { MethodBadge, WithContent } from "../shared/parts";
import { impliedBy, matchesPermission, relationsOf, roleRows, sampleName, type PermissionRow } from "./model";

type Tab = "roles" | "permissions" | "names";
const PANEL = "authz-panel";

function RoleItem({ role, rel, count }: { role: string; rel: Map<string, string[]>; count: number }) {
  const t = useT(messages);
  const direct = (rel.get(role) ?? []).filter((r) => rel.has(r));
  const all = impliedBy(rel, role);
  return (
    <li className="grid gap-x-6 gap-y-1 px-5 py-4 md:grid-cols-[10rem_minmax(0,1fr)_16rem]">
      <div>
        <h2 className="type-subheading text-fg">{t(`role_${role}` as MessageKey)}</h2>
        <code translate="no" className="font-mono text-xs text-fg-muted">{role}</code>
      </div>
      <div className="min-w-0 max-w-[46rem] text-sm text-fg-muted">
        <p>{t(`roleBody_${role}` as MessageKey)}</p>
        {direct.length > 0 && (
          <p className="mt-1 text-xs">
            {t("heldAlsoBy", { roles: direct.join(", ") })}
            {all.length > direct.length && ` ${t("andAbove", { count: all.length - direct.length })}`}
          </p>
        )}
      </div>
      <Link to={`?tab=permissions&relation=${role}`} className="text-sm text-link hover:underline md:text-end">
        {t("needsOnPlatform", { count })}
      </Link>
    </li>
  );
}

function Roles({ dev }: { dev: Developer }) {
  const t = useT(messages);
  const rel = relationsOf(dev.model, "platform");
  const count = (role: string) => dev.permissions.filter((p) => p.relation === role && (p.type === "platform" || p.type === "*")).length;
  return (
    <div className="space-y-[var(--d-gap-l)]">
      <p className="type-measure text-sm text-fg-muted">{t("rolesIntro")}</p>
      <Card>
        <ol aria-label={t("roleLadder")} className="divide-y divide-line">
          {roleRows(rel).flat().map((r) => (
            <RoleItem key={r} role={r} rel={rel} count={count(r)} />
          ))}
        </ol>
      </Card>
      <section>
        <h2 className="type-subheading mb-1 text-fg">{t("beyondPlatformTitle")}</h2>
        <p className="type-measure text-sm text-fg-muted">{t("beyondPlatformBody")}</p>
      </section>
    </div>
  );
}

function Needs({ p }: { p: PermissionRow }) {
  const t = useT(messages);
  if (p.authenticated) return <span className="text-fg-muted">{t("signedIn")}</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <code className="rounded bg-accent-soft px-1.5 font-mono text-xs text-accent">{p.relation}</code>
      <span className="text-xs text-fg-subtle">{t("on")}</span>
      <code className="rounded bg-surface-2 px-1.5 font-mono text-xs text-fg">{p.type === "*" ? t("anyType") : p.type}</code>
    </span>
  );
}

function Permissions({ dev }: { dev: Developer }) {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const relation = params.get("relation");
  const shown = dev.permissions.filter((p) => matchesPermission(p, q) && (!relation || p.relation === relation));
  const services = [...new Set(shown.map((p) => p.service))];
  const set = (k: string, v: string | null) =>
    setParams(
      (p) => {
        if (v) p.set(k, v);
        else p.delete(k);
        return p;
      },
      { replace: true },
    );
  return (
    <Card>
      <FilterBar
        value={q}
        onChange={(v) => set("q", v)}
        placeholder={t("permissionSearch")}
        label={t("permissionSearch")}
        count={shown.length}
        actions={
          relation && (
            <button type="button" onClick={() => set("relation", null)} className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-1 text-sm text-accent">
              {t("relationFilter", { relation })}
              <X aria-hidden className="size-3.5" />
              <span className="sr-only">{t("clearFilter")}</span>
            </button>
          )
        }
      />
      {shown.length === 0 ? (
        <EmptyState title={t("noPermissions")} description={t("noPermissionsBody")} />
      ) : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("permissionTable")}>
          <table className="w-full min-w-[52rem] border-collapse text-sm">
            <caption className="sr-only">{t("permissionTable")}</caption>
            <thead>
              <tr className="border-b border-line bg-surface-2 text-start text-xs text-fg-muted">
                <th scope="col" className="px-5 py-2 text-start font-semibold">{t("colPermission")}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{t("colNeeds")}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{t("colDelegable")}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{t("colRoutes")}</th>
              </tr>
            </thead>
            {services.map((svc) => {
              const list = shown.filter((p) => p.service === svc);
              return (
                <tbody key={svc}>
                  <tr className="border-b border-line">
                    <th scope="colgroup" colSpan={4} className="bg-surface px-5 pb-1.5 pt-4 text-start">
                      <span className="font-mono text-sm font-semibold text-fg">{svc}</span>
                      <span className="ms-2 text-xs font-normal text-fg-muted">{t("permissionCount", { count: list.length })}</span>
                    </th>
                  </tr>
                  {list.map((p) => (
                    <tr key={p.name} className={clsx("border-b border-line align-top", q && p.name === q && "bg-accent-soft/40")}>
                      <th scope="row" className="px-5 py-2 text-start font-normal">
                        <code translate="no" className="font-mono text-[0.8125rem] text-fg">{p.name}</code>
                      </th>
                      <td className="px-3 py-2">
                        <Needs p={p} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {p.delegable ? (
                          <span className="inline-flex items-center gap-1 text-ok">
                            <Check aria-hidden className="size-3.5" />
                            {t("yes")}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-fg-muted">
                            <Minus aria-hidden className="size-3.5" />
                            {t("firstPartyOnly")}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <ul className="space-y-1">
                          {p.routes.map((r) => {
                            const [m = "", path = ""] = r.split(" ");
                            return (
                              <li key={r} className="flex items-center gap-2">
                                <MethodBadge method={m} className="w-14" />
                                <code translate="no" className="break-all font-mono text-xs text-fg-muted">{path}</code>
                              </li>
                            );
                          })}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </Card>
  );
}

function Names() {
  const t = useT(messages);
  return (
    <div className="space-y-4">
      <p className="type-measure text-sm text-fg-muted">{t("namesIntro", { pattern: `//<service>.${DOMAIN}/<pattern>` })}</p>
      <Card>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("namesTable")}>
          <table className="w-full min-w-[56rem] border-collapse text-sm">
            <caption className="sr-only">{t("namesTable")}</caption>
            <thead>
              <tr className="border-b border-line bg-surface-2 text-xs text-fg-muted">
                <th scope="col" className="px-5 py-2 text-start font-semibold">{t("colType")}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{t("colExample")}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{t("colParent")}</th>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{t("colChecked")}</th>
              </tr>
            </thead>
            <tbody>
              {RESOURCE_TYPES.map((r) => (
                <tr key={r.name} className="border-b border-line align-top last:border-b-0">
                  <th scope="row" className="px-5 py-2 text-start font-normal">
                    <code className="font-mono text-[0.8125rem] font-semibold text-fg">{r.name}</code>
                    <div className="font-mono text-xs text-fg-subtle">{r.service}</div>
                  </th>
                  <td className="px-3 py-2">
                    <code translate="no" className="break-all font-mono text-xs text-fg">{sampleName(r.service, r.pattern, DOMAIN)}</code>
                    <div className="break-all font-mono text-xs text-fg-subtle">{r.pattern}</div>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-fg-muted">{r.parents.join(", ") || "—"}</td>
                  <td className="px-3 py-2">
                    {r.authz ? (
                      <code className="rounded bg-surface-2 px-1.5 font-mono text-xs text-fg">{r.authz}</code>
                    ) : (
                      <span className="text-xs text-fg-subtle">{t("checkedOnParent")}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export function AuthorizationPage() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const tab = (["roles", "permissions", "names"].includes(params.get("tab") ?? "") ? params.get("tab") : "roles") as Tab;
  return (
    <WithContent>
      {(dev) => (
        <>
          <PageHeader title={t("authzTitle")} description={t("authzDescription")} />
          <Tabs
            label={t("authzTitle")}
            panelId={PANEL}
            value={tab}
            onChange={(v) => setParams((p) => (p.set("tab", v), p), { replace: true })}
            tabs={[
              { id: "roles", label: t("tabRoles") },
              { id: "permissions", label: t("tabPermissions") },
              { id: "names", label: t("tabNames") },
            ]}
          />
          <div role="tabpanel" id={PANEL} aria-labelledby={tabId(PANEL, tab)} className="pt-5">
            {tab === "roles" && <Roles dev={dev} />}
            {tab === "permissions" && <Permissions dev={dev} />}
            {tab === "names" && <Names />}
          </div>
        </>
      )}
    </WithContent>
  );
}
