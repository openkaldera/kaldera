import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { AlertTriangle, ChevronDown, Search } from "lucide-react";
import { formatNumber, useT } from "@openkaldera/app-sdk";
import { Card, EmptyState, FilterBar, PageHeader, Table, TableFooter, Td, Th, inputClass } from "@openkaldera/ui";
import { useBase } from "../content/useContent";
import { Markdown } from "../markdown/Markdown";
import { parseMarkdown, summarise } from "../markdown/parse";
import { messages } from "../messages";
import { search, type Entry } from "../search/search";
import { MethodBadge, NotFound, WithContent } from "../shared/parts";
import { shortTitle, type Service } from "./openapi";
import { OperationRow } from "./Operation";

function ServiceTable({ services }: { services: Service[] }) {
  const t = useT(messages);
  const base = useBase();
  return (
    <Table label={t("statServices")}>
      <thead>
        <tr>
          <Th>{t("serviceTitle")}</Th>
          <Th>{t("factBase")}</Th>
          <Th align="right">{t("statEndpoints")}</Th>
        </tr>
      </thead>
      <tbody>
        {services.map((s) => (
          <tr key={s.id}>
            <Td className="w-full">
              <Link to={`${base}/api/${s.id}`} className="font-medium text-link hover:underline">{shortTitle(s.title)}</Link>
              {s.error ? (
                <span className="flex items-start gap-1.5 text-sm text-bad">
                  <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                  {t("specFailed")}
                </span>
              ) : (
                <span className="line-clamp-2 max-w-3xl text-sm text-fg-muted md:line-clamp-1">{summarise(s.description).summary}</span>
              )}
            </Td>
            <Td className="whitespace-nowrap text-xs text-fg-muted">{s.api.base ? <code translate="no" className="font-mono">{s.api.base}</code> : s.api.routes.length ? t("severalServices") : t("notInConsole")}</Td>
            <Td align="right">{s.error ? "—" : formatNumber(s.operations.length)}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

const SHOWN = 80;

function EndpointResults({ hits, q }: { hits: Entry[]; q: string }) {
  const t = useT(messages);
  const base = useBase();
  if (!hits.length) return <EmptyState title={t("noEndpoints")} description={t("noEndpointsBody", { query: q })} icon={Search} />;
  return (
    <>
      <ul className="divide-y divide-line">
        {hits.slice(0, SHOWN).map((h) => (
          <li key={h.to}>
            <Link to={`${base}/${h.to}`} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 px-5 py-2.5 hover:bg-surface-2 md:grid-cols-[auto_minmax(0,22rem)_minmax(0,1fr)_10rem]">
              <MethodBadge method={h.method ?? ""} />
              <code translate="no" className="min-w-0 break-all font-mono text-[0.8125rem] text-fg">{h.title}</code>
              <span className="col-span-2 min-w-0 truncate text-sm text-fg-muted md:col-span-1">{h.summary}</span>
              <span className="hidden truncate text-end text-xs text-fg-subtle md:block">{h.context}</span>
            </Link>
          </li>
        ))}
      </ul>
      {hits.length > SHOWN && <TableFooter shown={SHOWN} total={hits.length} noun={t("endpointsNoun")} />}
    </>
  );
}

export function ApiPage() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  return (
    <WithContent>
      {(dev) => {
        const hits = q.trim() ? search(dev.index.filter((e) => e.kind === "endpoint"), q, dev.index.length) : null;
        return (
          <>
            <PageHeader title={t("apiTitle")} description={t("apiDescription")} />
            <Card className="overflow-hidden">
              <FilterBar
                value={q}
                onChange={(v) => setParams((p) => (v ? (p.set("q", v), p) : (p.delete("q"), p)), { replace: true })}
                placeholder={t("endpointSearch")}
                label={t("endpointSearch")}
                count={hits ? hits.length : dev.services.reduce((n, s) => n + s.operations.length, 0)}
              />
              {hits ? <EndpointResults hits={hits} q={q} /> : <ServiceTable services={dev.services} />}
            </Card>
          </>
        );
      }}
    </WithContent>
  );
}

export function ServicePage() {
  const t = useT(messages);
  const base = useBase();
  const { service = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const op = params.get("op");
  const [open, setOpen] = useState<Set<string>>(() => new Set(op ? [op] : []));
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (!op) return;
    setOpen((s) => (s.has(op) ? s : new Set([...s, op])));
    const id = setTimeout(() => document.getElementById(`sec-${op}`)?.scrollIntoView?.({ block: "start" }), 50);
    return () => clearTimeout(id);
  }, [op]);
  const toggle = (key: string) => {
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
    if (!open.has(key))
      setParams(
        (p) => {
          p.set("op", key);
          return p;
        },
        { replace: true },
      );
  };
  return (
    <WithContent>
      {(dev) => {
        const s = dev.services.find((x) => x.id === service);
        if (!s) return <NotFound what={service} back={`${base}/api`} backLabel={t("apiTitle")} />;
        const f = filter.trim().toLowerCase();
        const groups = s.groups
          .map((g) => ({ ...g, operations: g.operations.filter((o) => !f || `${o.method} ${o.path} ${o.summary} ${o.operationId ?? ""} ${o.permission ?? ""}`.toLowerCase().includes(f)) }))
          .filter((g) => g.operations.length);
        const blocks = parseMarkdown(s.description);
        const { summary } = summarise(blocks);
        const bases = [...new Set([...(s.api.base ? [s.api.base] : []), ...s.api.routes.map((r) => r.base)])];
        return (
          <>
            <PageHeader
              title={shortTitle(s.title, false)}
              description={summary}
              meta={
                <>
                  {bases.length ? bases.map((b) => <code key={b} translate="no" className="rounded bg-surface-2 px-1.5 font-mono text-xs">{b}</code>) : <span>{t("notInConsole")}</span>}
                  {s.version && <span>{t("versionOf", { version: s.version })}</span>}
                  <span>{t("endpointCount", { count: s.operations.length })}</span>
                </>
              }
            />
            {blocks.length > 1 && (
              <details className="group mb-6">
                <summary className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-fg">
                  {t("aboutApi")}
                  <ChevronDown aria-hidden className="size-4 text-fg-subtle transition-transform group-open:rotate-180" />
                </summary>
                <div className="mt-3 max-w-[46rem]">
                  <Markdown blocks={blocks.slice(1)} base={base} top={3} />
                </div>
              </details>
            )}
            {s.error && (
              <div role="alert" className="mb-6 flex items-start gap-2 rounded-lg bg-bad-soft p-4 text-sm text-bad">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t("specFailedDetail", { error: s.error })}
              </div>
            )}
            <div className="grid gap-6 xl:grid-cols-[13rem_minmax(0,1fr)]">
              <nav aria-label={t("endpointGroups")} className="hidden xl:block">
                <div className="sticky top-4 space-y-0.5">
                  <h2 className="type-eyebrow mb-2">{t("endpointGroups")}</h2>
                  {groups.map((g) => (
                    <a key={g.name} href={`#grp-${g.name}`} className="flex items-center justify-between rounded-md px-2 py-1 text-sm text-fg-muted hover:bg-surface-2 hover:text-fg">
                      <span className="truncate font-mono text-[0.8125rem]">{g.name}</span>
                      <span className="text-xs tabular-nums text-fg-subtle">{g.operations.length}</span>
                    </a>
                  ))}
                </div>
              </nav>
              <div className="min-w-0 space-y-5">
                <div className="relative max-w-md">
                  <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
                  <input type="search" aria-label={t("filterEndpoints")} placeholder={t("filterEndpoints")} value={filter} onChange={(e) => setFilter(e.target.value)} className={clsx(inputClass, "ps-9")} />
                </div>
                {groups.length === 0 && <EmptyState title={t("noEndpoints")} description={t("noEndpointsBody", { query: filter })} icon={Search} />}
                {groups.map((g) => (
                  <Card key={g.name} className="overflow-hidden">
                    <h2 id={`grp-${g.name}`} className="type-subheading scroll-mt-24 px-5 py-3 font-mono text-fg">{g.name}</h2>
                    <ul className="divide-y divide-line">
                      {g.operations.map((o) => (
                        <OperationRow key={o.key} service={s} op={o} open={open.has(o.key)} onToggle={() => toggle(o.key)} />
                      ))}
                    </ul>
                  </Card>
                ))}
              </div>
            </div>
          </>
        );
      }}
    </WithContent>
  );
}
