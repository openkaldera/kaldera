import { BellRing } from "lucide-react";
import { Link } from "react-router";
import type { Detection, FamilySummary } from "../api/schemas";
import { familyName, newDetections, num, short, tickLabel, timeTicks, useST, useWidth } from "../shared/frame";

const ROW = 36;
/** Half the largest mark, so events at either end of the range are drawn whole. */
const EDGE = 9;
const CELL = "px-[min(1rem,var(--d-pad))]";

function magnitudes(families: FamilySummary[]): [number, number] {
  const mags = families.flatMap((f) => f.members.map((m) => m.magnitude).filter((v): v is number => v !== null));
  return mags.length ? [Math.min(...mags), Math.max(...mags)] : [0, 1];
}

/** A table with a row per family: its events as dots sized by magnitude on one time axis, rings for template
 * detections that are not catalogue members, then its numbers. */
export function FamilyTimeline({ families, firing, detections, start, end, windowH, volcano }: { families: FamilySummary[]; firing: Set<string>; detections: Detection[]; start: string; end: string; windowH: number; volcano: string }) {
  const t = useST();
  const [ref, w] = useWidth<HTMLDivElement>(480);
  const t0 = Date.parse(start) / 1000;
  const t1 = Date.parse(end) / 1000;
  const at = (s: number) => EDGE + ((s - t0) / Math.max(t1 - t0, 1)) * (w - 2 * EDGE);
  const x = (iso: string) => at(Date.parse(iso) / 1000);
  const [lo, hi] = magnitudes(families);
  const r = (m: number | null) => (m === null ? 3 : 2.5 + (5.5 * (m - lo)) / Math.max(hi - lo, 0.5));
  const ticks = timeTicks(t0, t1, Math.max(2, Math.floor(w / 110)));
  return (
    <div className="overflow-x-auto">
      <table aria-label={t("timelineLabel", { n: families.length })} className="w-full min-w-[64rem] table-fixed text-sm">
        <colgroup>
          <col className="w-56" />
          <col />
          <col className="w-32" />
          <col className="w-20" />
          <col className="w-24" />
          <col className="w-52" />
        </colgroup>
        <thead className="border-b border-line text-xs text-fg-muted">
          <tr>
            <th scope="col" className={`${CELL} py-1.5 text-start font-normal`}>{t("colFamily")}</th>
            <th scope="col" className="py-1.5 font-normal">
              <span className="sr-only">{t("colTimeline")}</span>
              <div ref={ref}>
                <svg aria-hidden width={w} height={16} className="block">
                  {ticks.map((v) => (
                    <text key={v} x={at(v)} y={12} fontSize={12} textAnchor={at(v) < 24 ? "start" : at(v) > w - 24 ? "end" : "middle"} fill="var(--c-fg-muted)">
                      {tickLabel(v, t1 - t0)}
                    </text>
                  ))}
                </svg>
              </div>
            </th>
            <th scope="col" className={`${CELL} py-1.5 text-end font-normal`}>{t("colLast")}</th>
            <th scope="col" className={`${CELL} py-1.5 text-end font-normal`}>{t("colSize")}</th>
            <th scope="col" className={`${CELL} py-1.5 text-end font-normal`}>{t("colMeanCc")}</th>
            <th scope="col" className={`${CELL} py-1.5 text-end font-normal`}>{t("colRecent", { h: windowH })}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/60">
          {families.map((f) => {
            const dets = newDetections(f.members.map((m) => m.time), detections.filter((d) => d.family_id === f.id));
            const on = firing.has(f.id);
            const colour = on ? "var(--c-warn)" : "var(--c-accent)";
            const about = [f.magnitude && t("magnitudeRange", { lo: num(f.magnitude.min, 1), hi: num(f.magnitude.max, 1) }), Object.entries(f.types).map(([k, v]) => `${k} ${v}`).join(", ")].filter(Boolean).join(" · ");
            return (
              <tr key={f.id}>
                <th scope="row" className={`${CELL} py-1 text-start font-normal`}>
                  <Link to={`/similarity/families/${encodeURIComponent(f.id)}?volcano=${encodeURIComponent(volcano)}`} title={familyName(f)} className="block truncate font-medium text-link hover:underline">
                    {familyName(f)}
                  </Link>
                  <span className="block truncate text-xs text-fg-muted" title={about}>{about}</span>
                </th>
                <td className="p-0">
                  <svg width={w} height={ROW} className="block" role="img" aria-label={t("rowLabel", { name: familyName(f), n: f.members.length, d: dets.length, cc: num(f.mean_cc, 2) })}>
                    {ticks.map((v) => (
                      <line key={v} x1={at(v)} x2={at(v)} y1={0} y2={ROW} stroke="var(--c-line)" strokeWidth={0.5} />
                    ))}
                    {dets.map((d) => (
                      <circle key={d.id} cx={x(d.time)} cy={ROW / 2} r={3} fill="none" stroke={colour} strokeWidth={1.2} />
                    ))}
                    {f.members.map((m) => (
                      <circle key={m.id} cx={x(m.time)} cy={ROW / 2} r={r(m.magnitude)} fill={colour} fillOpacity={0.7} stroke="var(--c-surface)" strokeWidth={0.8}>
                        <title>{`${m.id} · ${short(m.time)} · M ${num(m.magnitude, 1)}`}</title>
                      </circle>
                    ))}
                  </svg>
                </td>
                <td className={`${CELL} whitespace-nowrap text-end tabular-nums`}>{f.last ? short(f.last) : "—"}</td>
                <td className={`${CELL} text-end tabular-nums`}>{f.size}</td>
                <td className={`${CELL} text-end tabular-nums`}>{num(f.mean_cc, 2)}</td>
                <td className={`${CELL} text-end tabular-nums`}>
                  {!f.rate ? (
                    on ? <Speeding /> : "—"
                  ) : (
                    <>
                      <span className={on ? "font-semibold text-warn" : undefined}>{f.rate.recent}</span>
                      <span className="text-xs text-fg-muted"> {t("rateAgainst", { thr: num(f.rate.threshold, 1), base: num(f.rate.baseline, 1) })}</span>
                      {on && <Speeding />}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Speeding() {
  const t = useST();
  return (
    <span className="flex items-center justify-end gap-1 text-xs font-semibold text-warn">
      <BellRing aria-hidden className="size-3.5" />
      {t("speedingUp")}
    </span>
  );
}

export function TimelineLegend({ families }: { families: FamilySummary[] }) {
  const t = useST();
  const [lo, hi] = magnitudes(families);
  return (
    <div className={`mt-2 flex flex-wrap items-center gap-x-[var(--d-gap-l)] gap-y-1 text-xs text-fg-muted ${CELL}`}>
      <span className="inline-flex items-center gap-1">
        <svg aria-hidden width={34} height={16}>
          <circle cx={5} cy={8} r={2.5} fill="var(--c-fg-muted)" />
          <circle cx={22} cy={8} r={8} fill="var(--c-fg-muted)" />
        </svg>
        {t("legendMagnitude", { lo: num(lo, 1), hi: num(hi, 1) })}
      </span>
      <span className="inline-flex items-center gap-1">
        <svg aria-hidden width={12} height={12}>
          <circle cx={6} cy={6} r={3} fill="none" stroke="var(--c-fg-muted)" strokeWidth={1.2} />
        </svg>
        {t("legendDetection")}
      </span>
    </div>
  );
}
