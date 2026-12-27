import { useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Plus } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Button, Container, EmptyState, PageHeader, Pager, shortList, Table, TableFooter, Td, Th, usePaged } from "@openkaldera/ui";
import { KIND_LABEL, ROLE_LABEL, SITE_ROLES, SiteDialog, siteLabel, type SiteKind } from "@openkaldera/registry";
import { networkMessages } from "../messages";
import { WithNetwork, type NetworkData } from "../shared/data";
import { FilterSelect, RetiredToggle, SearchField, useUrlFilters } from "../shared/filters";
import { PLACE_KINDS, placeRows, type PlaceFilter } from "../shared/model";
import { RetiredBadge } from "../shared/RetiredBadge";

/** Observation posts, offices, repeaters and depots: what each one does, what it relays, its rooms and its route. */
export function PlacesPage() {
  return <WithNetwork>{(d) => <Places {...d} />}</WithNetwork>;
}

function Places({ doc }: NetworkData) {
  const t = useT(networkMessages);
  const create = usePlatformPermissions(["registry.sites.create"]);
  const [f, setF] = useUrlFilters(["q", "kind", "role", "retired"] as const);
  const [adding, setAdding] = useState(false);
  const filter: PlaceFilter = { q: f.q, kind: f.kind as PlaceFilter["kind"], role: f.role, retired: f.retired === "1" };
  const rows = placeRows(doc, filter);
  const total = placeRows(doc, { q: "", kind: "", role: "", retired: true }).length;
  const { rows: page, pager } = usePaged(rows, Object.values(f).join("|"), 25);

  return (
    <>
      <PageHeader
        title={t("placesTitle")}
        actions={
          <Button variant="primary" onClick={() => setAdding(true)} disabled={!!create.reason("registry.sites.create")} disabledReason={create.reason("registry.sites.create")}>
            <Plus aria-hidden className="size-4" />
            {t("addPlace")}
          </Button>
        }
      />
      {adding && <SiteDialog open onClose={() => setAdding(false)} doc={doc} initialKind={(filter.kind || "post") as SiteKind} kinds={[...PLACE_KINDS]} />}

      <Container flush>
        <div className="flex flex-wrap items-center gap-2 px-[var(--d-pad)] py-3">
          <SearchField label={t("filterPlacesPlaceholder")} value={f.q} onChange={(v) => setF("q", v)} />
          <FilterSelect label={t("kind")} value={f.kind} onChange={(v) => setF("kind", v)} options={PLACE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
          <FilterSelect label={t("role")} value={f.role} onChange={(v) => setF("role", v)} options={SITE_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />
          <RetiredToggle label={t("showRetired")} checked={filter.retired} onChange={(v) => setF("retired", v ? "1" : "")} />
        </div>
        {rows.length === 0 ? (
          <EmptyState title={t("noMatch")} description={t("noMatchBody")} />
        ) : (
          <>
            <Table label={t("placesTitle")}>
              <thead>
                <tr>
                  <Th>{t("name")}</Th>
                  <Th>{t("roles")}</Th>
                  <Th>{t("relays")}</Th>
                  <Th align="right">{t("rooms")}</Th>
                  <Th>{t("routeToOffice")}</Th>
                </tr>
              </thead>
              <tbody>
                {page.map(({ site, relays, rooms, route, retired }) => (
                  <tr key={site.id} className={retired ? "opacity-60" : "hover:bg-surface-2/60"}>
                    <Td>
                      <Link to={`/network/sites/${encodeURIComponent(site.id)}`} className="font-medium text-link hover:underline">
                        {site.display_name}
                      </Link>
                      <div className="flex items-center gap-2 text-xs text-fg-muted">
                        {KIND_LABEL[site.kind]}
                        <RetiredBadge site={site} />
                      </div>
                    </Td>
                    <Td>
                      <span className="block max-w-sm text-fg-muted">{site.roles.map((r) => ROLE_LABEL[r]).join(", ")}</span>
                    </Td>
                    <Td>{relays.length ? <span title={relays.map((s) => s.code).join(", ")}>{shortList(relays.map((s) => s.code), 6)}</span> : <span className="text-fg-subtle">—</span>}</Td>
                    <Td align="right" className="tabular-nums">
                      {rooms.length || <span className="text-fg-subtle">—</span>}
                    </Td>
                    <Td>
                      {route.length ? (
                        <span className="inline-flex flex-wrap items-center gap-1 text-sm">
                          {route.map((s, i) => (
                            <span key={s.id} className="inline-flex items-center gap-1">
                              {i > 0 && <ArrowRight aria-hidden className="size-3.5 text-fg-subtle" />}
                              {siteLabel(s)}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {rows.length > 25 ? <Pager {...pager} noun={t("placesNoun")} /> : <TableFooter shown={rows.length} total={total} noun={t("placesNoun")} />}
          </>
        )}
      </Container>
    </>
  );
}
