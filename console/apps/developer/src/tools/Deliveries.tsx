import { clsx } from "clsx";
import { Send } from "lucide-react";
import { formatDateTime, formatNumber, formatRelative, useNotify, useT } from "@openkaldera/app-sdk";
import { Badge, Button, EmptyState, ErrorNote, ErrorState, Loading, Panel, Select, type Tone } from "@openkaldera/ui";
import { Code } from "../markdown/Markdown";
import { messages } from "../messages";
import { STATUSES, useDeliveries, useDelivery, useRedeliver, type Delivery, type Endpoint } from "./api";
import { eventText } from "./model";
import { OpenRow, statusClass } from "./parts";

const TONE: Record<Delivery["status"], Tone> = { pending: "info", delivered: "ok", failed: "bad", cancelled: "neutral" };

type Props = {
  endpoints: Endpoint[]; canSend: boolean; endpoint: string; status: string; open: string;
  onEndpoint: (id: string) => void; onStatus: (status: string) => void; onOpen: (id: string) => void;
};

export function Deliveries({ endpoints, canSend, endpoint, status, open, onEndpoint, onStatus, onOpen }: Props) {
  const t = useT(messages);
  const shownStatus = STATUSES.find((x) => x === status) ?? "";
  const q = useDeliveries(endpoint, shownStatus);
  const list = q.data?.pages.flatMap((p) => p.deliveries) ?? [];
  const nameOf = (id: string) => endpoints.find((e) => e.id === id)?.display_name ?? id;
  return (
    <Panel
      title={t("deliveries")}
      actions={
        <>
          <Select aria-label={t("endpoint")} value={endpoint} onChange={(e) => onEndpoint(e.target.value)} options={[{ value: "", label: t("allEndpoints") }, ...endpoints.map((e) => ({ value: e.id, label: e.display_name }))]} />
          <Select aria-label={t("deliveryStatus")} value={shownStatus} onChange={(e) => onStatus(e.target.value)} options={[{ value: "", label: t("anyStatus") }, ...STATUSES.map((x) => ({ value: x, label: t(`delivery_${x}`) }))]} />
        </>
      }
    >
      {q.error && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading label={t("loadingDeliveries")} />
      ) : list.length === 0 ? (
        <EmptyState title={t("noDeliveries")} description={t("noDeliveriesBody")} />
      ) : (
        <ul className="mt-1 divide-y divide-line border-t border-line">
          {list.map((d) => (
            <OpenRow
              key={d.id} open={open === d.id} onToggle={() => onOpen(open === d.id ? "" : d.id)}
              summary={
                <>
                  <time dateTime={d.created_at} className="w-48 shrink-0 tabular-nums text-fg-muted">{formatDateTime(d.created_at)}</time>
                  <Badge tone={TONE[d.status]}>{t(`delivery_${d.status}`)}</Badge>
                  <span className="min-w-0 flex-1 basis-48 text-fg">{eventText(t, d.event_type)}</span>
                  <span className="text-xs text-fg-muted">{nameOf(d.endpoint_id)}</span>
                  <span className="w-20 shrink-0 text-end text-xs tabular-nums text-fg-muted">{t("tries", { count: d.tries })}</span>
                </>
              }
            >
              <DeliveryDetail id={d.id} canSend={canSend && !!endpoints.find((e) => e.id === d.endpoint_id)?.active} />
            </OpenRow>
          ))}
        </ul>
      )}
      {q.hasNextPage && <div className="border-t border-line px-2 py-1.5"><Button variant="ghost" size="sm" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{t("olderDeliveries")}</Button></div>}
    </Panel>
  );
}

function DeliveryDetail({ id, canSend }: { id: string; canSend: boolean }) {
  const t = useT(messages);
  const notify = useNotify();
  const q = useDelivery(id);
  const again = useRedeliver();
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loadingDeliveries")} />;
  const d = q.data;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {d.status === "pending" && <p className="text-sm text-fg-muted">{d.next_at && Date.parse(d.next_at) > Date.now() ? t("nextTry", { when: formatRelative(d.next_at) }) : t("sendingNow")}</p>}
        {canSend && <Button size="sm" loading={again.isPending} onClick={() => again.mutate(d.id, { onSuccess: () => notify({ type: "success", header: t("sentAgain") }) })}><Send aria-hidden className="size-3.5" />{t("sendAgain")}</Button>}
        <ErrorNote error={again.error} />
      </div>
      <section aria-label={t("triesTitle")} className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-fg">{t("triesTitle")}</h3>
        {d.attempts.length === 0 && <p className="text-sm text-fg-muted">{t("noTries")}</p>}
        <ol className="flex flex-col gap-2">
          {[...d.attempts].reverse().map((a) => (
            <li key={a.at} className="text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <time dateTime={a.at} className="tabular-nums text-fg-muted">{formatDateTime(a.at)}</time>
                <span className={clsx("rounded-md px-2 py-0.5 font-mono text-xs font-bold", statusClass(a.status))}>{a.status || t("noAnswer")}</span>
                <span className="text-xs tabular-nums text-fg-muted">{t("ms", { n: formatNumber(a.duration_ms) })}</span>
                {a.error && <span className="break-words text-fg">{a.error}</span>}
              </div>
              {a.response && <pre translate="no" tabIndex={0} aria-label={t("answer")} className="mt-1 max-h-40 overflow-auto rounded-md bg-surface p-2 font-mono text-xs text-fg-muted">{a.response}</pre>}
            </li>
          ))}
        </ol>
      </section>
      {d.body && <Code text={JSON.stringify(d.body, null, 2)} lang="json" label={t("whatWasSent")} />}
    </>
  );
}
