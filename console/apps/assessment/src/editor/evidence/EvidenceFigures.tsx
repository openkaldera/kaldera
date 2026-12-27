/** The period in four figures, each against the previous period of the same length: events, energy, the largest, depths. */
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { formatNumber, useT } from "@openkaldera/app-sdk";
import { FigureStrip } from "@openkaldera/ui";
import type { Snapshot } from "../../api/schemas";
import { assessmentMessages } from "../../messages";
import { change, formatEnergy, formatKm, formatMagnitude } from "../../shared/format";

export function Trend({ now, before }: { now: number; before: number }) {
  const t = useT(assessmentMessages);
  const c = change(now, before);
  const Icon = c.dir === "up" ? ArrowUpRight : c.dir === "down" ? ArrowDownRight : ArrowRight;
  const text = c.dir === "same" ? t("trendSame") : c.pct === null ? t("trendNew") : t(c.dir === "up" ? "trendUp" : "trendDown", { pct: formatNumber(Math.abs(c.pct), { maximumFractionDigits: 0 }) });
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-medium tabular-nums text-fg">
      <Icon aria-hidden className="size-3.5 text-fg-muted" />
      {text}
    </span>
  );
}

export function EvidenceFigures({ s, typeName }: { s: Snapshot; typeName: (code: string) => string }) {
  const t = useT(assessmentMessages);
  const big = s.seismicity.largest;
  const h = s.hypocentres;
  const versus = (now: number, before: number, text: string) => <><Trend now={now} before={before} /> {t("vsPrevious", { n: text })}</>;
  return (
    <FigureStrip
      label={t("evidenceTitle")}
      items={[
        { label: t("tileEvents"), value: formatNumber(s.totals.events), hint: versus(s.totals.events, s.previous.events, formatNumber(s.previous.events)), lead: true },
        { label: t("tileEnergy"), value: formatEnergy(s.totals.energy_j), hint: versus(s.totals.energy_j, s.previous.energy_j, formatEnergy(s.previous.energy_j)) },
        {
          label: t("tileLargest"),
          value: big ? formatMagnitude(big.magnitude, big.magnitude_type) : "–",
          hint: big ? <a href={`/seismic/events/${big.id}`} className="text-link hover:underline">{typeName(big.type)}</a> : t("tileLargestNone"),
        },
        {
          label: t("tileDepth"),
          value: formatKm(h.depth_median_km),
          hint: h.located ? t("tileDepthRange", { located: h.located, min: formatKm(h.depth_min_km), max: formatKm(h.depth_max_km) }) : t("tileDepthNone"),
        },
      ]}
    />
  );
}
