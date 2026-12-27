/** Every catalogue the caller can read, over one shared year: the official record first, the separate ones under it. */
import { useState } from "react";
import { Archive, Plus, type LucideIcon } from "lucide-react";
import { formatNumber, useLocale, useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Button, Card, EmptyState, ErrorState, ListFilter, Loading, PageHeader, textMatches, Toggle } from "@openkaldera/ui";
import { MAIN, typeInfo, useCatalogues, useCataloguesRights, useEventTypes, useVolcanoes, type Catalogue, type CatalogueKind } from "../api";
import { pickerMessages } from "../messages";
import { useActivities } from "./activity";
import { CatalogueLane, LaneAxis, type LaneProps, type LaneType } from "./CatalogueLane";
import { KIND_ICON } from "./CatalogueSwitcher";
import { CreateCatalogueDialog } from "./CreateCatalogueDialog";
import { readStored, resolveCatalogue } from "./current";
import { useWho } from "./useCurrentCatalogue";

const GROUPS: (CatalogueKind | "archived")[] = ["official", "research", "training", "external", "archived"];
const PAD = "px-[min(1rem,var(--d-pad))]";

export function CataloguesPage() {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const who = useWho();
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [week, setWeek] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [today] = useState(() => Date.now());
  const q = useCatalogues(archived);
  const volcanoes = useVolcanoes();
  const types = useEventTypes();
  const platform = usePlatformPermissions(["events.catalogues.create"]);
  const list = q.data ?? [];
  const rightsOf = useCataloguesRights(list);
  const activities = useActivities(list, volcanoes.data ?? (volcanoes.isError ? [] : undefined));

  const main = list.find((c) => c.id === MAIN);
  const others = list.filter((c) => c.id !== MAIN).sort((a, b) => a.display_name.localeCompare(b.display_name));
  const found = others.filter((c) => !search.trim() || textMatches(search, [c.display_name, c.id, c.description, c.settings.source?.agency ?? ""].join(" ")));
  const current = resolveCatalogue(null, readStored(who.subject), q.data ? list.filter((c) => !c.archived_at).map((c) => c.id) : null);

  const held = new Set([...activities.values()].flatMap((a) => Object.keys(a?.types ?? {})));
  const order = (types.data ?? []).map((x) => x.code);
  const laneTypes: LaneType[] = [...held].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999)).map((code) => ({ code, ...typeInfo(types.data, code, locale) }));
  const mainActivity = activities.get(MAIN);
  const mainTypes = mainActivity && (week === null ? mainActivity.types : mainActivity.weeks[week]!.types);

  const lane = (c: Catalogue): LaneProps => ({
    c, activity: activities.get(c.id), types: laneTypes, rights: rightsOf(c), volcanoes: volcanoes.data ?? [], who, current: c.id === current, week, onWeek: setWeek, today,
  });
  const newButton = (
    <Button variant="primary" onClick={() => setCreating(true)} disabledReason={platform.reason("events.catalogues.create")}>
      <Plus aria-hidden className="size-4" />
      {t("createCatalogue")}
    </Button>
  );
  return (
    <>
      <PageHeader title={t("cataloguesTitle")} description={t("cataloguesDescription")} actions={newButton} />
      {q.isPending ? (
        <Loading label={t("loading")} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="flex flex-col gap-[var(--d-gap)]">
          {main && (
            <Card className="@container">
              <div className={`flex flex-col gap-2 py-4 ${PAD}`}>
                <LaneAxis week={week} today={today} />
                <CatalogueLane {...lane(main)} />
                {laneTypes.length > 0 && (
                  <ul aria-label={t("copyTypes")} className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs @5xl:ps-[16.25rem]">
                    {laneTypes.map((x) => (
                      <li key={x.code} title={x.name} className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: x.color }} />
                        <span className="font-medium text-fg">{x.code}</span>
                        {mainTypes && <span className="tabular-nums text-fg-muted">{formatNumber(mainTypes[x.code] ?? 0)}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          )}
          <Card className="@container">
            <header className={`flex flex-wrap items-center gap-x-4 gap-y-2 pb-1 pt-4 ${PAD}`}>
              <div className="min-w-48 flex-1">
                <h2 className="type-heading text-fg">{t("separateTitle")}</h2>
                <p className="text-xs text-fg-muted">{t("separateBody")}</p>
              </div>
              <ListFilter count={others.length} value={search} onChange={setSearch} label={t("findCatalogue")} />
              <Toggle checked={archived} onChange={setArchived}>{t("showArchived")}</Toggle>
            </header>
            {others.length === 0 ? (
              <EmptyState title={t("cataloguesEmpty")} description={t("cataloguesEmptyBody")} />
            ) : found.length === 0 ? (
              <p role="status" className={`py-6 text-sm text-fg-muted ${PAD}`}>{t("noCatalogueMatch", { q: search.trim() })}</p>
            ) : (
              <>
                <div className={`pt-2 ${PAD}`}>
                  <LaneAxis week={week} today={today} />
                </div>
                {GROUPS.map((g) => {
                  const mine = found.filter((c) => (c.archived_at ? "archived" : c.kind) === g);
                  if (mine.length === 0) return null;
                  const Icon: LucideIcon = g === "archived" ? Archive : KIND_ICON[g];
                  return (
                    <section key={g} aria-labelledby={`catalogues-${g}`} className="py-3">
                      <div className={`flex flex-wrap items-baseline gap-x-2 ${PAD}`}>
                        <h3 id={`catalogues-${g}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
                          <Icon aria-hidden className="size-4 self-center text-fg-muted" />
                          {g === "archived" ? t("archivedBadge") : t(`kind_${g}`)}
                        </h3>
                        <p className="text-xs text-fg-muted">{t(`kindWhat_${g}`)}</p>
                      </div>
                      <ul className="mt-1 divide-y divide-line">
                        {mine.map((c) => (
                          <li key={c.id} className={`py-3 ${PAD}`}>
                            <CatalogueLane {...lane(c)} />
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </>
            )}
          </Card>
        </div>
      )}
      <CreateCatalogueDialog open={creating} onClose={() => setCreating(false)} volcanoes={volcanoes.data ?? []} />
    </>
  );
}
