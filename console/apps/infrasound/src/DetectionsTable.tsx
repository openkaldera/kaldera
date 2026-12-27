import { formatDateTime, formatNumber } from "@openkaldera/i18n";
import { useT } from "@openkaldera/app-sdk";
import { Link } from "react-router";
import { Badge, Pager, usePaged } from "@openkaldera/ui";
import type { Detection } from "./api";
import { infrasoundMessages } from "./messages";

const n = (v: number | null, d = 1) => (v === null ? "—" : formatNumber(v, { maximumFractionDigits: d }));

export function KindMark({ kind }: { kind: Detection["kind"] }) {
  const t = useT(infrasoundMessages);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {kind === "explosion" ? (
        <svg aria-hidden width={10} height={10}>
          <path d="M0 0 L10 0 L5 10 Z" className="fill-bad" />
        </svg>
      ) : (
        <span aria-hidden className="inline-block h-1.5 w-3 bg-warn" />
      )}
      {t(`kind_${kind}`)}
    </span>
  );
}

/** Detections, newest first, with the catalogue event each explosion became. `arrays` names them when there are several. */
export function DetectionsTable({ rows: all, arrays, resetKey }: { rows: Detection[]; arrays: Map<string, string> | null; resetKey: string }) {
  const t = useT(infrasoundMessages);
  const { rows, pager } = usePaged(all, resetKey);
  const simulated = all.every((d) => d.simulated);
  const head = "whitespace-nowrap px-[min(0.75rem,var(--d-pad))] py-2 font-normal";
  const cell = "px-[min(0.75rem,var(--d-pad))] py-2 max-sm:flex max-sm:justify-between max-sm:gap-[var(--d-gap-s)] max-sm:py-0.5 max-sm:before:text-fg-muted max-sm:before:content-[attr(data-label)]";
  return (
    <>
      {simulated && <Badge tone="info">{t("allSimulated")}</Badge>}
      <div className="max-lg:max-h-[28rem] max-lg:overflow-auto">
        <table className="w-full text-sm tabular-nums max-sm:block">
          <caption className="sr-only">{t("detectionsTitle")}</caption>
          <thead className="sticky top-0 bg-surface text-xs text-fg-muted max-sm:sr-only">
            <tr className="border-b border-line text-start">
              <th scope="col" className={`${head} text-start`}>{t("colKind")}</th>
              <th scope="col" className={`${head} text-start`}>{t("colOnset")}</th>
              {arrays && <th scope="col" className={`${head} text-start`}>{t("colArray")}</th>}
              <th scope="col" className={`${head} text-end`}>{t("colBaz")}</th>
              <th scope="col" className={`${head} text-end`}>{t("colVelocity")}</th>
              <th scope="col" className={`${head} text-end`}>{t("colCorrelation")}</th>
              <th scope="col" className={`${head} text-end`}>{t("colPeak")}</th>
              <th scope="col" className={`${head} text-end`}>{t("colReduced")}</th>
              <th scope="col" className={`${head} text-end`}>{t("colAsr")}</th>
              <th scope="col" className={`${head} text-start`}>{t("colEvent")}</th>
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {rows.map((d) => (
              <tr key={d.id} className="border-b border-line last:border-0 max-sm:block max-sm:px-[min(0.75rem,var(--d-pad))] max-sm:py-2">
                <td className={cell} data-label={t("colKind")}>
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <KindMark kind={d.kind} />
                    {d.simulated && !simulated && <Badge tone="info">{t("simulated")}</Badge>}
                  </span>
                </td>
                <td className={`${cell} whitespace-nowrap`} data-label={t("colOnset")}>
                  {formatDateTime(d.onset, { dateStyle: "short", timeStyle: "medium" })}
                  <span className="ms-1 text-xs text-fg-muted">{t("durationS", { s: n(d.duration_s, 0) })}</span>
                </td>
                {arrays && <td className={cell} data-label={t("colArray")}>{arrays.get(d.array_id) ?? d.array_id}</td>}
                <td className={`${cell} text-end`} data-label={t("colBaz")}>
                  {n(d.baz_deg, 0)}°<span className="ms-1 text-xs text-fg-muted">({d.baz_dev_deg >= 0 ? "+" : ""}{n(d.baz_dev_deg, 1)}°)</span>
                </td>
                <td className={`${cell} text-end`} data-label={t("colVelocity")}>{n(d.velocity_m_s, 0)}</td>
                <td className={`${cell} text-end`} data-label={t("colCorrelation")}>{n(d.correlation, 2)}</td>
                <td className={`${cell} text-end`} data-label={t("colPeak")}>{n(d.peak_pa, 2)}</td>
                <td className={`${cell} text-end font-medium`} data-label={t("colReduced")}>{n(d.reduced_pa, 1)}</td>
                <td className={`${cell} text-end`} data-label={t("colAsr")}>{d.asr === null ? "—" : formatNumber(d.asr, { notation: "compact", maximumFractionDigits: 1 })}</td>
                <td className={cell} data-label={t("colEvent")}>
                  {d.event_id ? (
                    <Link className="text-link hover:underline" to={`/seismic/events/${encodeURIComponent(d.event_id)}`}>
                      {t(`catalogue_${d.catalogue === "merged" ? "merged" : d.catalogue === "matched" ? "matched" : "created"}`)}
                    </Link>
                  ) : d.catalogue === "failed" ? (
                    <span className="text-warn">{t("catalogue_failed")}</span>
                  ) : (
                    <span className="text-fg-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {all.length > 25 && <Pager {...pager} noun={t("detectionsNoun")} />}
    </>
  );
}
