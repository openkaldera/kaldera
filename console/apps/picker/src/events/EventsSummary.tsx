/**
 * The filtered range at a glance, from the events service's aggregate (GET /v1/seismicity with the list's filters),
 * so a range of thousands of events never downloads them.
 */
import { useMemo } from "react";
import { formatNumber, useLocale, useT } from "@openkaldera/app-sdk";
import { Card, CardHeader, FigureStrip, TextLink } from "@openkaldera/ui";
import { zoneLabel } from "@openkaldera/wavecharts";
import { typeInfo, type EventType, type Seismicity } from "../api";
import { pickerMessages } from "../messages";
import { StackedBars, type BinSeries } from "../seismicity/charts";
import { formatEnergy, formatMagnitude, localTime } from "../shared/util";

/** The types listed beside the chart; the rest are added into one row. */
const TYPES = 7;

export function EventsSummary({ data, total, types, tz }: { data: Seismicity; total: number | null; types: EventType[] | undefined; tz: string }) {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const bin = data.bin === "hour" ? "hour" : "day";
  // The service cuts the days and hours in the volcano's zone.
  const cutIn = data.timezone || tz;
  const bins = useMemo(() => data.bins.map((b) => Date.parse(b)), [data]);
  const series: BinSeries[] = useMemo(
    () =>
      data.types.map((code) => {
        const info = typeInfo(types, code, locale);
        return { key: code, label: info.name, color: info.color, values: data.counts[code] ?? bins.map(() => 0) };
      }),
    [data, types, locale, bins],
  );
  const counted = data.total.counts.reduce((a, b) => a + b, 0);
  const energy = data.total.energy_j.reduce((a, b) => a + b, 0);
  const byType = series.map((s) => ({ key: s.key, label: s.label, color: s.color, total: s.values.reduce((a, b) => a + b, 0) })).filter((s) => s.total > 0).sort((a, b) => b.total - a.total);
  const rest = byType.length > TYPES + 1 ? byType.slice(TYPES) : [];
  const listed = rest.length ? byType.slice(0, TYPES) : byType;
  const big = data.largest;

  return (
    <div className="mb-[var(--d-gap)] flex min-w-0 flex-col gap-[var(--d-gap)]">
      <FigureStrip
        items={[
          { label: t("totalEvents"), value: formatNumber(total ?? counted), lead: true },
          ...(big ? [{ label: t("largest"), value: `${big.magnitude_type || "ML"} ${formatMagnitude(big.magnitude)}`, hint: <TextLink to={big.id}>{`${big.type} · ${localTime(big.time, tz).slice(5, 16)}`}</TextLink> }] : []),
          ...(energy > 0 ? [{ label: t("totalEnergy"), value: formatEnergy(energy) }] : []),
          ...(data.awaiting_review > 0 ? [{ label: t("automaticShare"), value: formatNumber(data.awaiting_review), tone: "warn" as const }] : []),
        ]}
      />
      {counted > 0 && (
        <Card>
          <CardHeader title={t(bin === "day" ? "perDay" : "perHour", { zone: zoneLabel(cutIn) })} />
          <div className="grid items-center gap-x-8 gap-y-4 px-[min(1rem,var(--d-pad))] pb-4 pt-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_15rem]">
            <StackedBars label={t("eventsCount", { count: counted })} bins={bins} series={series} bin={bin} tz={cutIn} height={220} />
            <ul aria-label={t("byType")} className="flex flex-col gap-1.5 text-sm">
              {listed.map((s) => (
                <li key={s.key} title={s.label} className="flex items-center gap-2">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
                  <span className="shrink-0 font-medium text-fg">{s.key}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">{s.label !== s.key && s.label}</span>
                  <span className="tabular-nums text-fg">{formatNumber(s.total)}</span>
                </li>
              ))}
              {rest.length > 0 && (
                <li className="flex justify-between ps-[1.125rem] text-fg-muted">
                  {t("sharesRest", { count: rest.length })}
                  <span className="tabular-nums">{formatNumber(rest.reduce((n, s) => n + s.total, 0))}</span>
                </li>
              )}
            </ul>
          </div>
        </Card>
      )}
    </div>
  );
}
