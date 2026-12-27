/** How the classifier's suggestions compare with analysts' final types: the confusion matrix first, then the details. */
import clsx from "clsx";
import { useMemo } from "react";
import { Link } from "react-router";
import { formatNumber, useDisplayZone, useLocale, useT } from "@openkaldera/app-sdk";
import { useChosenVolcano, VolcanoMissing } from "@openkaldera/registry";
import { Card, CardHeader, EmptyState, ErrorState, FigureStrip, Loading, PageHeader, Pager, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { zoneLabel } from "@openkaldera/wavecharts";
import { typeInfo, useAllEvents, useEventTypes, useVolcanoes, type CatalogEvent, type EventType } from "../api";
import { TypePill } from "../events/pills";
import { CatalogueSwitcher } from "../catalogues/CatalogueSwitcher";
import { volcanoesOf } from "../catalogues/current";
import { useCurrentCatalogue } from "../catalogues/useCurrentCatalogue";
import { pickerMessages } from "../messages";
import { percent } from "../picker/SuggestionCard";
import { DateRangePicker } from "../shared/range/DateRangePicker";
import type { Preset } from "../shared/range/range";
import { useDateRange } from "../shared/range/useDateRange";
import { localTime } from "../shared/util";
import { agreement, REVIEWED, type Agreement } from "./agreement";
import { ConfusionMatrix } from "./ConfusionMatrix";

const PRESETS: Preset[] = [
  { id: "30d", days: 30, label: "range30d" },
  { id: "90d", days: 90, label: "range90d" },
  { id: "365d", days: 365, label: "range365d" },
];
const MAX_DAYS = 3660;
const PAGE = 10;
/** Past this many columns the matrix needs the whole width. */
const WIDE_MATRIX = 9;

export function ClassifierPage() {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const volcanoes = useVolcanoes();
  const types = useEventTypes();
  const current = useCurrentCatalogue();
  const catalogue = current.id;
  const covered = volcanoesOf(volcanoes.data, current.catalogue);
  const { volcano, missing } = useChosenVolcano(covered);
  const tz = useDisplayZone(volcano?.timezone);
  const { range, setPreset, setCustom } = useDateRange({ presets: PRESETS, defaultId: "90d", maxDays: MAX_DAYS, tz });
  const q = useAllEvents(volcano ? { volcano: volcano.id, catalogue, start: range.start, end: range.end, statuses: [...REVIEWED] } : null);
  const order = useMemo(() => (types.data ?? []).map((x) => x.code), [types.data]);
  const a = useMemo(() => (q.data ? agreement(q.data.events, order) : null), [q.data, order]);

  if (volcanoes.isPending) return <Loading label={t("loading")} />;
  if (volcanoes.isError) return <ErrorState error={volcanoes.error} onRetry={() => volcanoes.refetch()} />;
  if (missing) return <VolcanoMissing volcano={missing} app={t("appName")} reason={(name) => t("notCovered", { catalogue: current.catalogue?.display_name || catalogue, volcano: name })} headingLevel={1} action={<CatalogueSwitcher current={current} />} />;
  if (!volcano) return <EmptyState headingLevel={1} title={t("noVolcano")} description={t("noVolcanoBody")} />;

  return (
    <>
      <PageHeader
        title={t("classifierTitle")}
        description={t("classifierDescription")}
        actions={
          <>
            <CatalogueSwitcher current={current} />
            <DateRangePicker bare range={range} presets={PRESETS} maxDays={MAX_DAYS} tz={tz} onPreset={setPreset} onCustom={setCustom} />
          </>
        }
      />

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isPending || !a ? (
        <Loading label={t("loading")} />
      ) : a.n === 0 ? (
        <Card><EmptyState headingLevel={2} title={t("classifierEmpty")} description={t("classifierEmptyBody")} /></Card>
      ) : (
        <div className="flex flex-col gap-[var(--d-gap)]">
          {q.data!.truncated && <p role="status" className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">{t("classifierTruncated", { n: formatNumber(q.data!.events.length) })}</p>}
          <FigureStrip
            items={[
              { label: t("overallAgreement"), value: a.overall == null ? "–" : percent(a.overall), hint: t("agreementOf", { agree: formatNumber(a.agree), n: formatNumber(a.n) }), lead: true },
              { label: t("reviewedWithSuggestion"), value: formatNumber(a.n), hint: t("ofReviewed", { n: formatNumber(q.data!.events.length) }) },
            ]}
          />
          <div className={clsx("grid items-start gap-[var(--d-gap)]", a.cols.length < WIDE_MATRIX && "xl:grid-cols-2")}>
            <Card>
              <CardHeader title={t("matrixTitle")} description={t("matrixDescription")} />
              <div className="overflow-x-auto px-[min(1rem,var(--d-pad))] pb-[min(1rem,var(--d-pad))]">
                <Matrix a={a} types={types.data} locale={locale} />
              </div>
            </Card>
            <Card>
              <CardHeader title={t("disagreementsTitle")} description={a.disagreements.length ? t("disagreementsCount", { count: formatNumber(a.disagreements.length) }) : undefined} />
              {a.disagreements.length === 0 ? (
                <p className="px-[min(1rem,var(--d-pad))] pb-[min(1rem,var(--d-pad))] text-sm text-fg-muted">{t("disagreementsEmpty")}</p>
              ) : (
                <Disagreements events={a.disagreements} types={types.data} locale={locale} tz={tz} resetKey={`${volcano.id} ${catalogue} ${range.start} ${range.end}`} />
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

function Disagreements({ events, types, locale, tz, resetKey }: { events: CatalogEvent[]; types: EventType[] | undefined; locale: string; tz: string; resetKey: string }) {
  const t = useT(pickerMessages);
  const { rows, pager } = usePaged(events, resetKey, PAGE);
  return (
    <>
      <div className="overflow-x-auto [&_td]:whitespace-nowrap">
        <Table label={t("disagreementsTitle")}>
          <thead>
            <tr>
              <Th>{t("colTime", { zone: zoneLabel(tz) })}</Th>
              <Th>{t("colFinal")}</Th>
              <Th>{t("colSuggestion")}</Th>
              <Th align="right">{t("colConfidence")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const fin = typeInfo(types, e.type, locale);
              const sug = typeInfo(types, e.classification!.suggested_type, locale);
              const time = localTime(e.time, tz);
              return (
                <tr key={e.id}>
                  <Td>
                    <Link to={`../events/${e.id}`} relative="path" aria-label={t("openEvent", { type: e.type, time })} className="font-mono text-xs tabular-nums text-link hover:underline">{time}</Link>
                  </Td>
                  <Td><TypePill code={e.type} color={fin.color} title={fin.name} /></Td>
                  <Td><TypePill code={e.classification!.suggested_type} color={sug.color} title={sug.name} /></Td>
                  <Td align="right">
                    {percent(e.classification!.confidence)}
                    <span className="block text-xs text-fg-muted">{e.classification!.method === "model" ? `${t("suggestionByModel")} ${e.classification!.model}`.trim() : t("suggestionByRules")}</span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </div>
      {events.length > PAGE && <Pager {...pager} onPageSize={undefined} noun={t("disagreementsNoun")} />}
    </>
  );
}

function Matrix({ a, types, locale }: { a: Agreement; types: EventType[] | undefined; locale: string }) {
  const t = useT(pickerMessages);
  return (
    <ConfusionMatrix
      rows={a.rows}
      cols={a.cols}
      counts={a.counts}
      types={types}
      locale={locale}
      label={t("matrixLabel", { n: a.n })}
      agreement={{ title: t("perTypeTitle"), rows: a.perType.map((p) => ({ share: percent(p.share), label: t("perTypeBar", { type: p.type, pct: percent(p.share), n: p.n }) })) }}
      corner={`${t("finalType")} ↓ / ${t("suggestedType")} →`}
      cellTitle={(r, c, count, pct) => t("matrixCell", { final: r, suggested: c, count, pct })}
    />
  );
}
