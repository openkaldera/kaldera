import { Link } from "react-router";
import { formatDateTime, formatNumber } from "@openkaldera/i18n";
import { useT } from "@openkaldera/app-sdk";
import { Pager, Table, Td, Th, usePaged } from "@openkaldera/ui";
import type { CameraDetection, Roi } from "./api";
import { domeMessages } from "./messages";

const KIND_CLASS = { rockfall: "text-warn", incandescence: "text-bad" } as const;

/** The regions with detections to choose from; nothing when there is only one. */
export function RegionFilter({ detections, rois, selected, onSelect }: { detections: CameraDetection[]; rois: Roi[]; selected: string | null; onSelect: (roi: string | null) => void }) {
  const t = useT(domeMessages);
  const ids = [...new Set([...rois.map((r) => r.id), ...detections.map((d) => d.roi_id)])];
  if (ids.length < 2) return null;
  return (
    <div role="group" aria-label={t("detRegion")} className="flex flex-wrap gap-1 px-4 pb-2">
      {[null, ...ids].map((id) => (
        <button key={id ?? "all"} type="button" aria-pressed={selected === id} onClick={() => onSelect(id)} className={`rounded-md px-2 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-accent ${selected === id ? "bg-accent-soft font-medium text-fg" : "bg-surface-2 text-fg-muted hover:bg-tonal-hover"}`}>
          {id === null ? t("detAllRegions") : rois.find((r) => r.id === id)?.name || id}
        </button>
      ))}
    </div>
  );
}

/** The camera's detections over the range, newest first: when, where, how strong and the seismic event it joined. */
export function DetectionList({ detections, rois, selected }: { detections: CameraDetection[]; rois: Roi[]; selected: string | null }) {
  const t = useT(domeMessages);
  const shown = detections.filter((d) => selected === null || d.roi_id === selected).reverse();
  const { rows, pager } = usePaged(shown, selected ?? "");
  if (shown.length === 0) return <p className="px-4 pb-4 text-sm text-fg-muted">{t("detNone")}</p>;
  const value = (d: CameraDetection) => (d.kind === "rockfall" ? formatNumber(d.value, { style: "percent", maximumFractionDigits: 1 }) : t("detHotPx", { n: formatNumber(d.value, { maximumFractionDigits: 0 }) }));
  return (
    <>
      <Table label={t("detTitle", { n: shown.length })}>
        <thead>
          <tr>
            <Th>{t("detTime")}</Th>
            <Th>{t("detRegion")}</Th>
            <Th align="right">{t("detValue")}</Th>
            <Th>{t("detEvent")}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <Td><span className="whitespace-nowrap tabular-nums">{formatDateTime(d.time, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span></Td>
              <Td>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={t(`kind_${d.kind}`)}>
                  <span aria-hidden className={`inline-block size-2 shrink-0 rounded-full bg-current ${KIND_CLASS[d.kind]}`} />
                  {rois.find((r) => r.id === d.roi_id)?.name || d.roi_id}
                  <span className="sr-only">{t(`kind_${d.kind}`)}</span>
                </span>
              </Td>
              <Td align="right"><span className="whitespace-nowrap tabular-nums">{value(d)}</span></Td>
              <Td>
                {d.event_id ? (
                  <Link to={`/seismic/picker?event=${encodeURIComponent(d.event_id)}`} className="text-link hover:underline">
                    {d.event_type || t("detEventLink")}
                  </Link>
                ) : (
                  <span className="text-fg-muted">—</span>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {shown.length > 25 && <Pager {...pager} noun={t("detNoun")} />}
    </>
  );
}
