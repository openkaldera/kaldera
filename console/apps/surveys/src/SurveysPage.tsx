import { useMemo, useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import { surveysMessages } from "./messages";
import { Plus } from "lucide-react";
import { Button, Container, EmptyState, ErrorState, FilterBar, Loading, PageHeader, Pager, Select, Table, Td, TextLink, textMatches, Th, usePaged } from "@openkaldera/ui";
import { formatDateTime, formatNumber } from "@openkaldera/sdk";
import { siteLabel, useCreateAnywhere, useNetwork, type NetworkDocument } from "@openkaldera/registry";
import { DatasetDialog, ReadingDialog } from "@openkaldera/registry";

const KINDS = ["all", "edm", "radar", "gbinsar", "seismic_derived", "manual", "other"] as const;
const KIND_KEY = {
  all: "kindAll",
  edm: "kindEdm",
  radar: "kindRadar",
  gbinsar: "kindGbinsar",
  seismic_derived: "kindSeismicDerived",
  manual: "kindManual",
  other: "kindOther",
} as const;

/** Two sidebar pages: survey datasets and products, and manual readings. */
export function SurveysPage({ section = "datasets" }: { section?: "datasets" | "readings" }) {
  const t = useT(surveysMessages);
  const net = useNetwork();
  const [adding, setAdding] = useState(false);
  const datasets = section === "datasets";
  const doc = net.data;
  const { reason } = useCreateAnywhere(doc, datasets ? "registry.datasets.create" : "registry.records.write");

  if (net.isPending) return <Loading label={t("loadingSurveys")} />;
  if (net.isError) return <ErrorState error={net.error} onRetry={() => net.refetch()} />;
  const first = net.data.sites.find((s) => s.kind === "station") ?? net.data.sites[0];

  return (
    <>
      <PageHeader
        title={t(datasets ? "surveysAndProducts" : "readingsTitle")}
        description={t(datasets ? "surveysDescription" : "readingsDescription")}
        actions={
          <Button variant="primary" onClick={() => setAdding(true)} disabled={!!reason} disabledReason={reason}>
            <Plus aria-hidden className="size-4" />
            {t(datasets ? "recordDataset" : "recordReading")}
          </Button>
        }
      />
      {datasets ? <Datasets doc={net.data} /> : <Readings doc={net.data} />}
      {!reason && datasets && <DatasetDialog open={adding} onClose={() => setAdding(false)} doc={net.data} />}
      {!reason && !datasets && first && <ReadingDialog open={adding} onClose={() => setAdding(false)} siteId={first.id} doc={net.data} />}
    </>
  );
}

/** Survey datasets and the products derived from them, the newest first. */
function Datasets({ doc }: { doc: NetworkDocument }) {
  const t = useT(surveysMessages);
  const [kind, setKind] = useState<(typeof KINDS)[number]>("all");
  const [query, setQuery] = useState("");
  const found = useMemo(
    () => doc.datasets.filter((d) => (kind === "all" || d.kind === kind) && textMatches(query, d.title)).sort((a, b) => b.captured_from.localeCompare(a.captured_from)),
    [doc, kind, query],
  );
  const { rows, pager } = usePaged(found, `${kind}|${query}`);
  if (doc.datasets.length === 0)
    return (
      <Container flush>
        <EmptyState headingLevel={2} title={t("noSurveys")} description={t("noSurveysBody")} />
      </Container>
    );
  return (
    <Container flush>
      <FilterBar
        label={t("searchSurveys")}
        value={query}
        onChange={setQuery}
        placeholder={t("searchByTitle")}
        count={found.length}
        actions={<Select width="auto" aria-label={t("surveyKind")} value={kind} options={KINDS.map((k) => ({ value: k, label: t(KIND_KEY[k]) }))} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])} />}
      />
      {found.length === 0 ? (
        <EmptyState headingLevel={2} title={t("noSurveysMatch")} description={t("noSurveysMatchBody")} />
      ) : (
        <>
          <Table label={t("surveysAndProducts")}>
            <thead>
              <tr>
                <Th>{t("title")}</Th>
                <Th>{t("kind")}</Th>
                <Th>{t("site")}</Th>
                <Th>{t("captured")}</Th>
                <Th>{t("level")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <Td>
                    <span className="font-medium">{d.title}</span>
                    {d.derived_from.length > 0 && <span className="block text-xs text-fg-muted">{t("fromDataset", { count: d.derived_from.length })}</span>}
                  </Td>
                  <Td>{d.kind in KIND_KEY ? t(KIND_KEY[d.kind as keyof typeof KIND_KEY]) : d.kind}</Td>
                  <Td>{siteName(doc, d.site_id)}</Td>
                  <Td>{`${formatDateTime(d.captured_from)} – ${formatDateTime(d.captured_to)}`}</Td>
                  <Td>{d.processing_level}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {found.length > 25 && <Pager {...pager} noun={t("datasets")} />}
        </>
      )}
    </Container>
  );
}

function siteName(doc: NetworkDocument, id: string | null | undefined) {
  if (!id) return "—";
  const s = doc.sites.find((x) => x.id === id);
  // The site's page has its map; a room's page shows the floor plan.
  return s ? (
    <TextLink to={`/network/sites/${encodeURIComponent(s.id)}`}>
      {siteLabel(s)}
    </TextLink>
  ) : (
    id
  );
}

/** Manual readings, with the post or office each was observed from. */
function Readings({ doc }: { doc: NetworkDocument }) {
  const t = useT(surveysMessages);
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const names = new Map(doc.sites.map((s) => [s.id, siteLabel(s)]));
    return doc.manual_observations
      .filter((r) => textMatches(query, `${r.parameter} ${names.get(r.site_id ?? "") ?? ""} ${r.observer || r.recorder}`))
      .sort((a, b) => b.observed_at.localeCompare(a.observed_at));
  }, [doc, query]);
  const { rows, pager } = usePaged(found, query);
  if (doc.manual_observations.length === 0)
    return (
      <Container flush>
        <EmptyState headingLevel={2} title={t("noReadings")} description={t("noReadingsBody")} />
      </Container>
    );
  return (
    <Container flush>
      <FilterBar label={t("searchReadings")} value={query} onChange={setQuery} placeholder={t("searchReadingsHint")} count={found.length} />
      {found.length === 0 ? (
        <EmptyState headingLevel={2} title={t("noReadingsMatch")} description={t("noReadingsMatchBody")} />
      ) : (
        <>
          <Table label={t("readingsTitle")}>
            <thead>
              <tr>
                <Th>{t("observedAt")}</Th>
                <Th>{t("parameter")}</Th>
                <Th align="right">{t("value")}</Th>
                <Th>{t("site")}</Th>
                <Th>{t("observedFrom")}</Th>
                <Th>{t("observer")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(r.observed_at)}</Td>
                  <Td>{r.parameter}</Td>
                  <Td align="right" className="whitespace-nowrap font-medium">{t("valueWithUnit", { value: formatNumber(r.value), unit: r.unit })}</Td>
                  <Td>{siteName(doc, r.site_id)}</Td>
                  <Td>{r.observed_from_site_id ? siteName(doc, r.observed_from_site_id) : <span className="text-fg-muted">{t("onSite")}</span>}</Td>
                  <Td><span className="text-fg-muted">{r.observer || r.recorder}</span></Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {found.length > 25 && <Pager {...pager} noun={t("readingsNoun")} />}
        </>
      )}
    </Container>
  );
}
