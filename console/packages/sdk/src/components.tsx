import { Link } from "react-router";
import { formatBytes, formatRelative, StatusIndicator, Table, Td, Th } from "@openkaldera/ui";
import { useT } from "@openkaldera/i18n";
import { BACKLOG_ATTENTION_BYTES } from "./format";
import { sdkMessages } from "./messages";
import type { StationRow } from "./schemas";

// Station views shared by several apps (overview, stations, network). Station pages live in the stations app,
// so the links point there.

/** `to` is where each station leads; its own page when left out. */
export function StationTable({ rows, label, to = (id) => `/stations/${encodeURIComponent(id)}` }: { rows: StationRow[]; label: string; to?: (id: string) => string }) {
  const t = useT(sdkMessages);
  return (
    <Table label={label}>
      <thead>
        <tr>
          <Th>{t("station")}</Th>
          <Th>{t("status")}</Th>
          <Th>{t("lastSeen")}</Th>
          <Th align="right">{t("uploadBacklog")}</Th>
          <Th>{t("agentVersion")}</Th>
          <Th align="right">{t("channels")}</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.station_id} className="hover:bg-surface-2/60">
            <Td>
              <Link to={to(s.station_id)} className="font-medium text-link hover:underline">
                {s.station_id}
              </Link>
            </Td>
            <Td>
              <StatusIndicator status={s.status} />
            </Td>
            <Td className="text-fg-muted">{formatRelative(s.last_seen)}</Td>
            <Td align="right" className={s.pending_bytes > BACKLOG_ATTENTION_BYTES ? "font-medium text-warn" : undefined}>
              {formatBytes(s.pending_bytes)}
            </Td>
            <Td mono className="text-fg-muted">
              {s.agent_version || "—"}
            </Td>
            <Td align="right">{s.channels.length}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

