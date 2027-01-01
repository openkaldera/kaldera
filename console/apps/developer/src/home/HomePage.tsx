import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { AppWindow, BookOpen, Hash, Radio, KeyRound, Package, Rocket, Route, Search, ShieldCheck, type LucideIcon } from "lucide-react";
import { formatNumber, useT } from "@openkaldera/app-sdk";
import { Button, Card, Container, EmptyState, PageHeader, inputClass, shortList } from "@openkaldera/ui";
import { resolveHref } from "../content/links";
import { useBase, type Developer } from "../content/useContent";
import { messages, type MessageKey } from "../messages";
import { search, type Entry, type HitKind } from "../search/search";
import { MethodBadge, WithContent } from "../shared/parts";

const KIND_ICON: Record<HitKind, LucideIcon> = { guide: BookOpen, section: Hash, endpoint: Route, permission: KeyRound };

const SHOWN = 8;

function ResultGroup({ kind, hits }: { kind: HitKind; hits: Entry[] }) {
  const t = useT(messages);
  const base = useBase();
  const [all, setAll] = useState(false);
  const Icon = KIND_ICON[kind];
  const mono = kind === "endpoint" || kind === "permission";
  return (
    <Card className="overflow-hidden">
      <h2 className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-fg">
        <Icon aria-hidden className="size-4 text-fg-subtle" />
        {t(`kind_${kind}` as MessageKey)}
        <span className="font-normal text-fg-muted">{formatNumber(hits.length)}</span>
      </h2>
      <ul className="divide-y divide-line">
        {(all ? hits : hits.slice(0, SHOWN)).map((h) => (
          <li key={h.to}>
            <Link to={`${base}/${h.to}`} className="flex min-w-0 items-center gap-3 px-4 py-2 hover:bg-surface-2">
              {h.method && <MethodBadge method={h.method} />}
              <span className="min-w-0 flex-1">
                <span className={clsx("block truncate text-sm text-fg", mono && "font-mono text-[0.8125rem]")}>{h.title}</span>
                {(h.summary || h.context) && <span className="block truncate text-xs text-fg-muted">{[h.summary, h.context].filter(Boolean).join(" · ")}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {hits.length > SHOWN && (
        <div className="border-t border-line px-2 py-1.5">
          <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t("showFewer") : t("showAllHits", { count: hits.length })}
          </Button>
        </div>
      )}
    </Card>
  );
}

function Results({ hits, query }: { hits: Entry[]; query: string }) {
  const kinds = (["guide", "section", "endpoint", "permission"] as const).filter((k) => hits.some((h) => h.kind === k));
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {kinds.map((k) => (
        <ResultGroup key={`${k}:${query}`} kind={k} hits={hits.filter((h) => h.kind === k)} />
      ))}
    </div>
  );
}

function Destination({ to, icon: Icon, title, body }: { to: string; icon: LucideIcon; title: string; body: string }) {
  return (
    <li>
      <Link to={to} className="group flex min-w-0 items-start gap-3 px-5 py-3.5 hover:bg-surface-2">
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
        <span className="min-w-0">
          <span className="block font-medium text-fg group-hover:text-accent">{title}</span>
          <span className="mt-0.5 block text-sm text-fg-muted">{body}</span>
        </span>
      </Link>
    </li>
  );
}

function Overview({ dev }: { dev: Developer }) {
  const t = useT(messages);
  const base = useBase();
  const endpoints = dev.services.reduce((n, s) => n + s.operations.length, 0);
  const href = (k: string, fallback: string) => {
    const l = dev.links[k];
    const r = l ? resolveHref(l, base) : null;
    return r?.kind === "route" ? r.to : `${base}/${fallback}`;
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Container title={t("startHere")} flush>
        <ul className="divide-y divide-line pb-2">
          <Destination to={href("start", "guides")} icon={Rocket} title={t("quickStart")} body={t("quickStartBody")} />
          <Destination to={href("app", "guides")} icon={AppWindow} title={t("quickApp")} body={t("quickAppBody")} />
          <Destination to="/stations/workbench" icon={Radio} title={t("quickAgent")} body={t("quickAgentBody")} />
          <Destination to={`${base}/guides`} icon={BookOpen} title={t("allGuides", { count: dev.guides.length })} body={shortList(dev.sections.map((s) => s.title), 5)} />
        </ul>
      </Container>
      <Container title={t("navReference")} flush>
        <ul className="divide-y divide-line pb-2">
          <Destination to={`${base}/api`} icon={Route} title={t("quickApi")} body={t("quickApiBody", { services: dev.services.length, endpoints })} />
          <Destination to={`${base}/authorization`} icon={ShieldCheck} title={t("quickAuthz")} body={t("quickAuthzBody", { count: dev.permissions.length })} />
          <Destination to={`${base}/sdks`} icon={Package} title={t("navSdks")} body={t("seeSdks", { count: dev.sdks.length })} />
        </ul>
      </Container>
    </div>
  );
}

export function HomePage() {
  const t = useT(messages);
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  return (
    <WithContent>
      {(dev) => {
        const hits = search(dev.index, q, dev.index.length);
        return (
          <>
            <PageHeader title={t("homeTitle")} description={t("homeDescription")} />
            <div role="search" className="relative mb-8 max-w-3xl">
              <Search aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-fg-subtle" />
              <input
                type="search"
                aria-label={t("searchAll")}
                placeholder={t("searchAllPlaceholder")}
                value={q}
                onChange={(e) => setParams((p) => (e.target.value ? p.set("q", e.target.value) : p.delete("q"), p), { replace: true })}
                className={clsx(inputClass, "h-12 ps-12 text-base")}
              />
              <span aria-live="polite" className="sr-only">
                {q ? t("resultCount", { count: hits.length }) : ""}
              </span>
            </div>
            {q.trim() ? hits.length ? <Results hits={hits} query={q} /> : <EmptyState title={t("noResults")} description={t("noResultsBody", { query: q })} icon={Search} /> : <Overview dev={dev} />}
          </>
        );
      }}
    </WithContent>
  );
}
