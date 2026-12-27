/** What every page of one catalogue shares: its name and state, the one main action, and the tabs. A new page is a line in `tabs`. */
import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { formatNumber, useT } from "@openkaldera/app-sdk";
import { Badge, Button, buttonClass, EmptyState, ErrorState, Loading, PageHeader, SegmentedControl, TAB_ROW, tabClass } from "@openkaldera/ui";
import { MAIN, useCatalogueDoc, useCatalogueRights, type Catalogue, type CatalogueRights } from "../api";
import { pickerMessages } from "../messages";
import { ArchiveDialog } from "./ArchiveDialog";
import { catalogueName, KindBadge } from "./CatalogueSwitcher";
import { CopyFromMainDialog } from "./CopyFromMainDialog";
import { readStored, resolveCatalogue, writeStored } from "./current";
import { eventsHref } from "./links";
import { useAppBase, useWho } from "./useCurrentCatalogue";

export type CatalogueSection = "overview" | "compare" | "import" | "members" | "settings";

export function CatalogueFrame({ c, section, description, children }: { c: Catalogue; section: CatalogueSection; description?: string; children: ReactNode }) {
  const t = useT(pickerMessages);
  const base = useAppBase();
  const who = useWho();
  const rights = useCatalogueRights(c);
  const [copying, setCopying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const isMain = c.id === MAIN;
  const external = c.kind === "external";
  const name = catalogueName(t, c);
  const page = `${base}/catalogues/${encodeURIComponent(c.id)}`;
  const current = !c.archived_at && resolveCatalogue(null, readStored(who.subject), null) === c.id;
  const tabs: { id: CatalogueSection; to: string; label: string; count?: number; hidden?: boolean }[] = [
    { id: "overview", to: page, label: t("tabOverview") },
    { id: "compare", to: `${page}/${isMain || external ? "match" : "compare"}`, label: t("tabCompare") },
    { id: "import", to: `${page}/import`, label: t("extImportAction"), hidden: !external },
    { id: "members", to: `${page}/members`, label: t("membersTitle"), count: c.members.length },
    { id: "settings", to: `${page}/settings`, label: t("tabSettings"), hidden: isMain || !rights.manage },
  ];
  return (
    <>
      <PageHeader
        title={name}
        meta={
          <>
            <KindBadge kind={c.kind} agency={c.settings.source?.agency} />
            {c.archived_at && <Badge tone="warn">{t("archivedBadge")}</Badge>}
            {current && <Badge tone="info">{t("workingHere")}</Badge>}
            {rights.role && <span>{t("yourRole", { role: t(`role_${rights.role}`) })}</span>}
          </>
        }
        actions={
          c.archived_at ? (
            rights.manage && <Button onClick={() => setRestoring(true)}>{t("restoreCatalogue")}</Button>
          ) : (
            <>
              {!isMain && !external && rights.pick && <Button onClick={() => setCopying(true)}>{t("copyFromMain")}</Button>}
              <Link to={eventsHref(base, c.id)} onClick={() => writeStored(who.subject, c.id)} className={buttonClass("primary")}>
                {t(current || external || !rights.pick ? "openEvents" : "workHere")}
              </Link>
            </>
          )
        }
      />
      <nav aria-label={t("catalogueSections", { name })} className={`mb-[var(--d-gap)] ${TAB_ROW}`}>
        {tabs.filter((x) => !x.hidden).map((x) => (
          <Link key={x.id} to={x.to} aria-current={x.id === section ? "page" : undefined} className={tabClass(x.id === section)}>
            {x.label}
            {!!x.count && <>{" "}<span className="ms-1 text-xs tabular-nums text-fg-muted">{formatNumber(x.count)}</span></>}
          </Link>
        ))}
      </nav>
      {description && <p className="type-body type-measure mb-[var(--d-gap)] text-fg-muted">{description}</p>}
      {children}
      <ArchiveDialog c={c} open={restoring} onClose={() => setRestoring(false)} />
      {copying && <CopyFromMainDialog open onClose={() => setCopying(false)} c={c} />}
    </>
  );
}

/** Loads the catalogue in the address and frames one of its pages. */
export function CatalogueRoute({ section, children }: { section: CatalogueSection; children: (c: Catalogue, rights: CatalogueRights) => ReactNode }) {
  const t = useT(pickerMessages);
  const { id = "" } = useParams();
  const doc = useCatalogueDoc(id);
  if (doc.isPending) return <Loading label={t("loading")} />;
  if (doc.isError) {
    return (doc.error as { status?: number }).status === 404 ? (
      <EmptyState headingLevel={1} title={t("catalogueNotFound")} description={t("catalogueNotFoundBody")} />
    ) : (
      <ErrorState error={doc.error} onRetry={() => doc.refetch()} />
    );
  }
  return (
    <CatalogueFrame c={doc.data} section={section}>
      <Framed c={doc.data}>{children}</Framed>
    </CatalogueFrame>
  );
}

function Framed({ c, children }: { c: Catalogue; children: (c: Catalogue, rights: CatalogueRights) => ReactNode }) {
  return children(c, useCatalogueRights(c));
}

/** The two ways to compare; the period and volcano stay when switching. */
export function CompareBy({ value }: { value: "compare" | "match" }) {
  const t = useT(pickerMessages);
  const navigate = useNavigate();
  const { search } = useLocation();
  return (
    <SegmentedControl
      label={t("compareBy")}
      value={value}
      options={[{ value: "compare", label: t("extByPicks") }, { value: "match", label: t("extByLocation") }]}
      onChange={(v) => void navigate({ pathname: `../${v}`, search }, { relative: "path" })}
    />
  );
}
