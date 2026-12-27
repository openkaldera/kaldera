import { useState } from "react";
import { Link } from "react-router";
import { EyeOff, Plus } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Badge, Button, Container, EmptyState, PageHeader, Pager, StatusIndicator, Table, TableFooter, Td, Th, usePaged } from "@openkaldera/ui";
import { SiteDialog } from "@openkaldera/registry";
import { networkMessages } from "../messages";
import { WithNetwork, type NetworkData } from "../shared/data";
import { FilterSelect, RetiredToggle, SearchField, useUrlFilters } from "../shared/filters";
import { linksState, stationRows, type StationFilter } from "../shared/model";
import { RetiredBadge } from "../shared/RetiredBadge";
import { LinkDot } from "./LinkDot";

/** Every station: whether it reports, which post its data passes through, the state of its links. */
export function StationsPage() {
  return <WithNetwork>{(d) => <Stations {...d} />}</WithNetwork>;
}

function Stations({ doc, stationStatus, probes }: NetworkData) {
  const t = useT(networkMessages);
  const create = usePlatformPermissions(["registry.sites.create"]);
  const [f, setF] = useUrlFilters(["q", "status", "via", "retired"] as const);
  const [adding, setAdding] = useState(false);
  const filter: StationFilter = { q: f.q, status: f.status as StationFilter["status"], via: f.via, retired: f.retired === "1" };
  const rows = stationRows(doc, stationStatus, filter);
  const all = stationRows(doc, stationStatus, { q: "", status: "", via: "", retired: true });
  const { rows: page, pager } = usePaged(rows, Object.values(f).join("|"), 25);
  const vias = [...new Map(all.filter((r) => r.via).map((r) => [r.via!.id, r.via!])).values()];

  return (
    <>
      <PageHeader
        title={t("stations")}
        actions={
          <Button variant="primary" onClick={() => setAdding(true)} disabled={!!create.reason("registry.sites.create")} disabledReason={create.reason("registry.sites.create")}>
            <Plus aria-hidden className="size-4" />
            {t("addStation")}
          </Button>
        }
      />
      {adding && <SiteDialog open onClose={() => setAdding(false)} doc={doc} initialKind="station" kinds={["station"]} />}

      <Container flush>
        <div className="flex flex-wrap items-center gap-2 px-[var(--d-pad)] py-3">
          <SearchField label={t("filterStationsPlaceholder")} value={f.q} onChange={(v) => setF("q", v)} />
          <FilterSelect
            label={t("status")}
            value={f.status}
            onChange={(v) => setF("status", v)}
            options={[
              { value: "online", label: t("online") },
              { value: "offline", label: t("offline") },
              { value: "never_seen", label: t("neverConnected") },
              { value: "planned", label: t("planned") },
            ]}
          />
          <FilterSelect label={t("via")} value={f.via} onChange={(v) => setF("via", v)} options={vias.map((v) => ({ value: v.id, label: v.display_name }))} />
          <RetiredToggle label={t("showRetired")} checked={filter.retired} onChange={(v) => setF("retired", v ? "1" : "")} />
        </div>
        {rows.length === 0 ? (
          <EmptyState title={t("noMatch")} description={t("noMatchBody")} />
        ) : (
          <>
            <Table label={t("stations")}>
              <thead>
                <tr>
                  <Th>{t("station")}</Th>
                  <Th>{t("status")}</Th>
                  <Th>{t("via")}</Th>
                  <Th>{t("linksCol")}</Th>
                  <Th align="right">{t("instruments")}</Th>
                </tr>
              </thead>
              <tbody>
                {page.map(({ site, status, via, retired }) => (
                  <tr key={site.id} className={retired ? "opacity-60" : "hover:bg-surface-2/60"}>
                    <Td>
                      <Link to={`/network/sites/${encodeURIComponent(site.id)}`} className="font-medium text-link hover:underline">
                        {site.code}
                      </Link>
                      <div className="text-xs text-fg-muted">
                        {site.display_name}
                        {site.classification === "restricted" && (
                          <span className="ms-2 inline-flex items-center gap-1 align-bottom">
                            <EyeOff aria-hidden className="size-3.5" />
                            {t("restricted")}
                          </span>
                        )}
                      </div>
                    </Td>
                    <Td>{retired ? <RetiredBadge site={site} /> : status === "planned" ? <Badge tone="info">{t("planned")}</Badge> : status === "facility" ? "—" : <StatusIndicator status={status} />}</Td>
                    <Td>{via ? via.display_name : <span className="text-fg-subtle">{t("none")}</span>}</Td>
                    <Td>
                      <LinkDot state={linksState(doc, site.id, probes)} />
                    </Td>
                    <Td align="right" className="tabular-nums">
                      {doc.instruments.filter((i) => i.site_id === site.id).length}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {rows.length > 25 ? <Pager {...pager} noun={t("stationsNoun")} /> : <TableFooter shown={rows.length} total={all.length} noun={t("stationsNoun")} />}
          </>
        )}
      </Container>
    </>
  );
}
