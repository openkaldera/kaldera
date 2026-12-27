/** Every phase of an event in one table: the pick with its uncertainty and, once located, how the location fits it. */
import { formatNumber, useT } from "@openkaldera/app-sdk";
import { Card, CardHeader, Table, Td, Th } from "@openkaldera/ui";
import { zoneLabel } from "@openkaldera/wavecharts";
import type { CatalogEvent } from "../api";
import { pickerMessages } from "../messages";
import { localTime, noteProbabilities } from "../shared/util";

const f = (v: number | null | undefined, digits: number) => (v == null ? "–" : formatNumber(v, { minimumFractionDigits: digits, maximumFractionDigits: digits }));

export function EventPicks({ event: e, timeZone, labelOf }: { event: CatalogEvent; timeZone: string; labelOf: (sid: string) => string }) {
  const t = useT(pickerMessages);
  const probs = noteProbabilities(e.note);
  const key = (x: { sid: string; phase: string }) => `${x.sid}|${x.phase}`;
  const arrivals = new Map((e.origin?.arrivals ?? []).map((a) => [key(a), a]));
  const picks = new Map(e.picks.map((p) => [key(p), p]));
  // An arrival whose pick is gone since the event was located still explains the location.
  const rows = [...new Set([...picks.keys(), ...arrivals.keys()])]
    .map((k) => ({ k, pick: picks.get(k), arrival: arrivals.get(k) }))
    .sort((a, b) => (a.pick ? Date.parse(a.pick.time) : Infinity) - (b.pick ? Date.parse(b.pick.time) : Infinity) || (a.arrival?.distance_km ?? 0) - (b.arrival?.distance_km ?? 0));
  const largest = Math.max(0.2, ...[...arrivals.values()].map((a) => Math.abs(a.residual_s ?? 0)));
  const located = arrivals.size > 0;
  return (
    <Card>
      <CardHeader title={t("picksTitle")} description={e.first_station ? `${t("firstStation")}: ${labelOf(e.first_station)}` : undefined} />
      {rows.length === 0 ? (
        <p className="px-[min(1rem,var(--d-pad))] pb-4 text-sm text-fg-muted">{t("noPicksSaved")}</p>
      ) : (
        <div className="[&_td]:whitespace-nowrap">
          <Table label={t("picksTitle")}>
            <thead>
              <tr>
                <Th>{t("colPhase")}</Th>
                <Th>{t("colStream")}</Th>
                <Th>{t("colTime", { zone: zoneLabel(timeZone) })}</Th>
                <Th>{t("colPickQuality")}</Th>
                {located && (
                  <>
                    <Th align="right">{t("distanceKm")}</Th>
                    <Th align="right">{t("azimuthDeg")}</Th>
                    <Th align="right">{t("residualS")}</Th>
                    <Th align="right">{t("weight")}</Th>
                  </>
                )}
                <Th>{t("colPickSource")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ k, pick: p, arrival: a }) => {
                const probability = p && (p.probability ?? probs.get(`${p.sid.split("_")[1]}|${p.phase}`));
                const quality = [
                  p?.uncertainty_s != null && t("pickUncertainty", { value: formatNumber(p.uncertainty_s, { maximumFractionDigits: 2 }) }),
                  probability != null && t("pickProbability", { value: formatNumber(probability, { maximumFractionDigits: 2 }) }),
                ].filter(Boolean);
                return (
                  <tr key={k}>
                    <Td><span className="font-semibold">{(p ?? a)!.phase}</span></Td>
                    <Td>{labelOf((p ?? a)!.sid)}</Td>
                    <Td>{p ? localTime(p.time, timeZone, true) : "–"}</Td>
                    <Td><span className="text-xs text-fg-muted">{quality.join(" · ") || "–"}</span></Td>
                    {located && (
                      <>
                        <Td align="right">{f(a?.distance_km, 2)}</Td>
                        <Td align="right">{f(a?.azimuth_deg, 0)}</Td>
                        <Td align="right"><Residual value={a?.residual_s ?? null} largest={largest} /></Td>
                        <Td align="right">{f(a?.weight, 2)}</Td>
                      </>
                    )}
                    <Td><span className="text-xs text-fg-muted">{!p ? "–" : p.mode === "automatic" ? t("automatic") : p.author || t("manual")}</span></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  );
}

/** A residual as a bar left (early) or right (late) of zero, red when beyond half a second. */
function Residual({ value, largest }: { value: number | null; largest: number }) {
  if (value === null) return <span className="text-fg-muted">–</span>;
  const w = 96;
  const half = w / 2;
  const len = (Math.min(Math.abs(value), largest) / largest) * half;
  return (
    <span className="inline-flex items-center gap-2">
      <svg aria-hidden width={w} height={10} className="shrink-0">
        <line x1={half} x2={half} y1={0} y2={10} stroke="var(--c-fg-muted)" />
        <rect x={value < 0 ? half - len : half} y={2} width={Math.max(1, len)} height={6} rx={1} fill={Math.abs(value) > 0.5 ? "var(--c-bad)" : "var(--c-accent)"} />
      </svg>
      <span className="w-14">{value >= 0 ? "+" : "−"}{f(Math.abs(value), 3)}</span>
    </span>
  );
}
