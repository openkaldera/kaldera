/** A stream's way to the archive: at each hop its state, the last sample, when it arrived, how late, and how many records. */
import { formatDateTime, formatNumber, useT } from "@openkaldera/app-sdk";
import { useArchiveWatermarks, useGateways, useIngestWatermarks, type Hop } from "@openkaldera/sdk";
import { shortDuration, StatusGlyph, Table, Td, Th } from "@openkaldera/ui";
import { streamHealthMessages } from "../messages";
import type { HopPart } from "../model";
import { HOP_KEY, hopWord, LEGEND } from "../shared/labels";

export function HopTable({ sid, parts }: { sid: string; parts: HopPart[] }) {
  const t = useT(streamHealthMessages);
  const ingest = useIngestWatermarks();
  const archive = useArchiveWatermarks();
  const gateways = useGateways();
  const marks: Record<Hop, { last_arrival: string; latency_seconds: number; records: number } | undefined> = {
    gateway: (gateways.data ?? []).flatMap((g) => g.status.streams).find((s) => s.sid === sid),
    ingest: ingest.data?.find((s) => s.sid === sid),
    archive: archive.data?.streams.find((s) => s.sid === sid),
  };
  return (
    <Table label={t("detailPath", { sid })}>
      <thead>
        <tr>
          <Th>{t("rawHop")}</Th>
          <Th>{t("rawLastEnd")}</Th>
          <Th>{t("rawArrival")}</Th>
          <Th align="right">{t("rawLatency")}</Th>
          <Th align="right">{t("rawRecords")}</Th>
        </tr>
      </thead>
      <tbody>
        {parts.map((p) => {
          const m = marks[p.hop];
          return (
            <tr key={p.hop}>
              <Td className="font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <StatusGlyph status={p.status} />
                  {t(HOP_KEY[p.hop])}
                  <span className="sr-only">: {t(LEGEND[p.status])}</span>
                </span>
              </Td>
              <Td><span title={p.end ? formatDateTime(p.end) : undefined}>{hopWord(t, p)}</span></Td>
              <Td>{m ? formatDateTime(m.last_arrival) : "–"}</Td>
              <Td align="right">{m ? shortDuration(Math.max(0, m.latency_seconds)) : "–"}</Td>
              <Td align="right">{m ? formatNumber(m.records) : "–"}</Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
