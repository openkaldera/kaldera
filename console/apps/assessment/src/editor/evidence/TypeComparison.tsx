/** Each type's count now beside the previous period's, with the change, largest first. */
import { formatNumber, useT } from "@openkaldera/app-sdk";
import type { Snapshot } from "../../api/schemas";
import { assessmentMessages } from "../../messages";
import { Trend } from "./EvidenceFigures";

export function TypeComparison({ s, typeInfo }: { s: Snapshot; typeInfo: (code: string) => { name: string; color: string } }) {
  const t = useT(assessmentMessages);
  const codes = [...new Set([...Object.keys(s.totals.by_type), ...Object.keys(s.previous.by_type)])];
  const rows = codes
    .map((c) => ({ code: c, now: s.totals.by_type[c] ?? 0, before: s.previous.by_type[c] ?? 0, ...typeInfo(c) }))
    .filter((r) => r.now || r.before)
    .sort((a, b) => b.now - a.now || b.before - a.before);
  if (!rows.length) return <p className="text-sm text-fg-muted">{t("noEventsInPeriod")}</p>;
  const head = "pb-1.5 font-medium";
  const cell = "py-1.5 ps-4 text-end tabular-nums";
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t("byTypeCaption")}</caption>
      <thead>
        <tr className="text-xs text-fg-muted">
          <th scope="col" className={`${head} text-start`}>{t("colType")}</th>
          <th scope="col" className={`${head} ps-4 text-end`}>{t("colThisPeriod")}</th>
          <th scope="col" className={`${head} ps-4 text-end`}>{t("previousPeriod")}</th>
          <th scope="col" className={`${head} ps-4 text-end`}>{t("colChange")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.code} className="border-t border-line">
            <th scope="row" className="py-1.5 text-start font-normal">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: r.color }} />
                <span className="font-medium text-fg">{r.code}</span>
                {r.name !== r.code && <span className="text-xs text-fg-muted">{r.name}</span>}
              </span>
            </th>
            <td className={`${cell} text-fg`}>{formatNumber(r.now)}</td>
            <td className={`${cell} text-fg-muted`}>{formatNumber(r.before)}</td>
            <td className={cell}><Trend now={r.now} before={r.before} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
