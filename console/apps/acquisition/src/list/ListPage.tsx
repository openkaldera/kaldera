import { useState } from "react";
import { Link } from "react-router";
import { acquisitionStateLabel, methodLabel, outputLabel, protocolLabel } from "@openkaldera/registry";
import { Container, EmptyState, ListFilter, PageHeader, Pager, Table, Td, textMatches, Th, usePaged } from "@openkaldera/ui";
import { healthOf, HEALTH_ORDER, isRetired } from "../model";
import { WithAcquisitions, type AcquisitionData } from "../shared/data";
import { HealthBadge } from "../shared/HealthBadge";
import { RegisterAcquisition } from "../shared/RegisterAcquisition";
import { useAcquisitionT } from "../text";

/** Every acquisition as a table, retired ones last: the details behind the overview. */
export function ListPage() {
  const t = useAcquisitionT();
  return (
    <WithAcquisitions>
      {(d) => (
        <>
          <PageHeader title={t("allTitle")} actions={<RegisterAcquisition doc={d.doc} />} />
          <List {...d} />
        </>
      )}
    </WithAcquisitions>
  );
}

function List({ doc, live }: AcquisitionData) {
  const t = useAcquisitionT();
  const rank = (a: (typeof doc.acquisitions)[number]) => (isRetired(a) ? HEALTH_ORDER.length : HEALTH_ORDER.indexOf(healthOf(a, live)));
  const rows = [...doc.acquisitions].sort((x, y) => rank(x) - rank(y) || x.display_name.localeCompare(y.display_name));
  const [query, setQuery] = useState("");
  const tag = (a: (typeof rows)[number]) => doc.assets.find((x) => x.id === a.host_asset_id)?.asset_tag ?? a.host_asset_id;
  const found = rows.filter((a) => textMatches(query, `${a.display_name} ${a.station_code} ${tag(a)} ${methodLabel(a.method)} ${protocolLabel(a.protocol)}`));
  const paged = usePaged(found, query);
  if (rows.length === 0)
    return (
      <Container>
        <EmptyState title={t("verdictNone")} description={t("verdictNoneDetail")} />
      </Container>
    );
  return (
    <Container flush>
      {rows.length > 12 && (
        <div className="px-[var(--d-pad)] py-3">
          <ListFilter count={rows.length} value={query} onChange={setQuery} />
        </div>
      )}
      <Table label={t("allTitle")}>
        <thead>
          <tr>
            <Th>{t("fieldName")}</Th>
            <Th>{t("fieldHealth")}</Th>
            <Th>{t("fieldState")}</Th>
            <Th>{t("fieldComputer")}</Th>
            <Th>{t("fieldOutput")}</Th>
          </tr>
        </thead>
        <tbody>
          {paged.rows.map((a) => (
            <tr key={a.id}>
              <Td>
                <Link to={`/acquisition/${encodeURIComponent(a.id)}`} className="font-medium text-link hover:underline">
                  {a.display_name}
                </Link>
                <span className="block min-w-40 text-xs text-fg-muted">{methodLabel(a.method)} · {protocolLabel(a.protocol)}</span>
              </Td>
              <Td>{isRetired(a) ? "—" : <HealthBadge health={healthOf(a, live)} />}</Td>
              <Td>{acquisitionStateLabel(a.state)}</Td>
              <Td>
                {tag(a)}
                {a.station_code && <span className="block text-xs text-fg-muted">{a.station_code}</span>}
              </Td>
              <Td>{a.output_detail ? t("outputWith", { output: outputLabel(a.output), detail: a.output_detail }) : outputLabel(a.output)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {found.length > 25 && <Pager {...paged.pager} noun={t("acquisitionsNoun")} />}
    </Container>
  );
}
