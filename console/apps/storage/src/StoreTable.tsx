import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { useEventStreams, type Store } from "@openkaldera/sdk";
import { Container, StatusBadge, StatusGlyph, Table, Td, Th, type Freshness } from "@openkaldera/ui";
import { ByteBars } from "./ByteBars";
import { daysUntilFull, storeState } from "./model";
import { useStorageText } from "./text";

/** Every store on one row: size, growth, room on its disk and the last 30 days. A store's name opens its details. */
export function StoreTable({ stores, open, onOpen }: { stores: Store[]; open: string | null; onOpen: (id: string | null) => void }) {
  const { t } = useStorageText();
  return (
    <Container flush>
      <Table label={t("storesLabel")}>
        <thead>
          <tr>
            <Th>{t("colStore")}</Th>
            <Th align="right">{t("colSize")}</Th>
            <Th align="right">{t("colGrowth")}</Th>
            <Th>{t("colDisk")}</Th>
            <Th>{t("addedTitle")}</Th>
          </tr>
        </thead>
        <tbody>
          {stores.map((s) => (
            <StoreRow key={s.id} s={s} active={open === s.id} onOpen={() => onOpen(open === s.id ? null : s.id)} />
          ))}
          <KafkaRow />
        </tbody>
      </Table>
    </Container>
  );
}

function StoreRow({ s, active, onOpen }: { s: Store; active: boolean; onOpen: () => void }) {
  const x = useStorageText();
  const { t } = x;
  const st = storeState(s);
  const left = daysUntilFull(s);
  if (!s.configured || s.error) {
    return (
      <tr>
        <Td>
          <StoreName status={st.status} holds={x.holds(s.id)}>
            <span className="font-medium text-fg">{x.name(s.id)}</span>
          </StoreName>
        </Td>
        <Td colSpan={4}>
          <StatusBadge status={st.status}>{s.error ? t("measureFailed") : t("notMeasured")}</StatusBadge>
          <p className="mt-1 max-w-prose text-xs text-fg-muted">{s.error ? t("errorDetail", { error: s.error }) : t("helpNotMeasuredBody")}</p>
        </Td>
      </tr>
    );
  }
  return (
    <tr className={active ? "bg-surface-2" : "hover:bg-surface-2/60"}>
      <Td>
        <StoreName status={st.status} holds={x.holds(s.id)}>
          <button type="button" onClick={onOpen} aria-expanded={active} aria-label={t("select", { store: x.name(s.id) })} className="inline-flex items-center gap-1 rounded font-medium text-link hover:underline">
            {x.name(s.id)}
            <ChevronRight aria-hidden className={`size-4 ${active ? "rotate-90" : ""}`} />
          </button>
        </StoreName>
      </Td>
      <Td align="right" className="whitespace-nowrap tabular-nums">
        <span className="font-medium text-fg">{x.bytes(s.bytes)}</span>
        <span className="block text-xs text-fg-muted">{x.items(s)}</span>
      </Td>
      <Td align="right" className="whitespace-nowrap tabular-nums">
        {s.growth_per_day !== null ? t("perDay", { bytes: x.bytes(s.growth_per_day) }) : <span className="text-fg-muted">{s.id === "postgres" ? t("noGrowth") : t("growthUnknown")}</span>}
      </Td>
      <Td>
        {s.disk ? (
          <div className="min-w-44">
            <DiskBar used={s.disk.total - s.disk.free} total={s.disk.total} status={st.status} />
            <p className="mt-1 text-xs text-fg-muted">
              {t("diskUsed", { used: x.bytes(s.disk.total - s.disk.free), total: x.bytes(s.disk.total) })}
              {left !== null && ` · ${t("daysLeft", { days: x.days(left) })}`}
            </p>
            {st.status !== "ok" && <StatusBadge status={st.status} className="mt-1">{x.state(st.status)}</StatusBadge>}
          </div>
        ) : (
          <span className="text-fg-muted">{t("diskUnknown")}</span>
        )}
      </Td>
      <Td>
        {s.by_day.length > 0 && s.growth_per_day !== null ? (
          <div className="w-44">
            <ByteBars label={t("addedTitle")} days={s.by_day} height={32} compact tone={st.status === "stopped" ? "bad" : st.status === "late" ? "warn" : "accent"} />
          </div>
        ) : (
          <span className="text-fg-muted">—</span>
        )}
      </Td>
    </tr>
  );
}

/** Kafka keeps messages for replay; its sizes are in messages (Event streams has the details). */
function KafkaRow() {
  const { t } = useStorageText();
  const q = useEventStreams();
  const v = q.data?.configured && q.data.at ? q.data : null;
  return (
    <tr>
      <Td>
        <StoreName status={v ? "ok" : "unknown"} holds={t("holds_kafka")}>
          <span className="font-medium text-fg">{t("store_kafka")}</span>
        </StoreName>
      </Td>
      <Td align="right" className="whitespace-nowrap tabular-nums">
        {v ? (
          <>
            <span className="font-medium text-fg">{t("kafkaRetained", { count: v.topics.reduce((n, tp) => n + tp.retained, 0) })}</span>
            <span className="block text-xs text-fg-muted">{t("kafkaTopics", { count: v.topics.length })}</span>
          </>
        ) : (
          <span className="text-fg-muted">{q.isPending ? "…" : q.isError ? t("measureFailed") : t("notMeasured")}</span>
        )}
      </Td>
      <Td colSpan={3}>
        <Link to="/event-streams" className="text-link hover:underline">
          {t("openEventStreams")}
        </Link>
      </Td>
    </tr>
  );
}

function StoreName({ status, holds, children }: { status: Freshness; holds: string; children: ReactNode }) {
  return (
    <div className="flex min-w-48 items-start gap-2">
      <StatusGlyph status={status} className="mt-1" />
      <div className="min-w-0">
        {children}
        <p className="text-xs text-fg-muted">{holds}</p>
      </div>
    </div>
  );
}

/** The used share of a disk; the bar is coloured by the store's state. */
function DiskBar({ used, total, status }: { used: number; total: number; status: Freshness }) {
  const x = useStorageText();
  const pct = total > 0 ? Math.min(100, (100 * used) / total) : 0;
  const fill = status === "stopped" ? "bg-bad" : status === "late" ? "bg-warn" : "bg-accent";
  return (
    <div role="img" aria-label={x.t("diskUsed", { used: x.bytes(used), total: x.bytes(total) })} className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
