import { Link } from "react-router";
import { clsx } from "clsx";
import { Megaphone, Upload } from "lucide-react";
import { buttonClass, Container, EmptyState, ErrorState, FigureStrip, Loading, PageHeader } from "@openkaldera/ui";
import { useBroadcasts, useChannels, useDuplicates, useSummary } from "../api/hooks";
import type { Broadcast, Channel, Summary } from "../api/schemas";
import { ChannelStatus, QuotaMeter } from "../channels/ChannelStatus";
import { deliveryRate } from "../model/delivery";
import { usePerms } from "../shared/perms";
import { BroadcastStatusBadge, ChannelIcons, ChannelName, DeliveryBar, PriorityBadge } from "../shared/ui";
import { fmt, useBT } from "../text";

const DAYS_30 = 30 * 86_400_000;
const failedLately = (b: Broadcast) => b.status === "failed" && Date.now() - Date.parse(b.sent_at ?? b.updated_at) < DAYS_30;

export function HomePage() {
  const t = useBT();
  const perms = usePerms();
  const summary = useSummary();
  const channels = useChannels();
  const broadcasts = useBroadcasts();
  const failed = [summary, channels, broadcasts].find((q) => q.isError);
  return (
    <>
      <PageHeader
        title={t("appName")}
        actions={
          <>
            {perms.can("broadcast.contacts.update") && (
              <Link to="/broadcast/contacts/import" className={buttonClass("secondary")}>
                <Upload aria-hidden className="size-4" />
                {t("importContacts")}
              </Link>
            )}
            {perms.can("broadcast.messages.create") && (
              <Link to="/broadcast/compose" className={buttonClass("primary")}>
                <Megaphone aria-hidden className="size-4" />
                {t("newBroadcast")}
              </Link>
            )}
          </>
        }
      />
      {failed ? (
        <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
      ) : !summary.data || !channels.data || !broadcasts.data ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <Attention summary={summary.data} broadcasts={broadcasts.data} channels={channels.data} />
          <div className="grid grid-cols-1 items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <OpenAndRecent broadcasts={broadcasts.data} />
            <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
              <Channels channels={channels.data} />
              <Quality summary={summary.data} />
            </div>
          </div>
          <Activity summary={summary.data} />
        </div>
      )}
    </>
  );
}

function Attention({ summary, broadcasts, channels }: { summary: Summary; broadcasts: Broadcast[]; channels: Channel[] }) {
  const t = useBT();
  const failed = broadcasts.filter(failedLately).length;
  const notReady = channels.filter((c) => c.status !== "connected");
  return (
    <FigureStrip
      label={t("attention")}
      items={[
        { label: t("lblApprovals"), value: fmt.num(summary.pending_approval), tone: summary.pending_approval ? "warn" : undefined, href: "/broadcast/broadcasts?status=pending_approval" },
        { label: t("lblFailed"), value: fmt.num(failed), tone: failed ? "bad" : undefined, href: "/broadcast/broadcasts?status=failed" },
        { label: t("lblReplies"), value: fmt.num(summary.unhandled_replies), tone: summary.unhandled_replies ? "warn" : undefined, href: "/broadcast/replies" },
        { label: t("lblChannels"), value: fmt.num(notReady.length), tone: notReady.some((c) => c.status === "error") ? "bad" : notReady.length ? "warn" : undefined, href: "/broadcast/channels" },
      ]}
    />
  );
}

function Channels({ channels }: { channels: Channel[] }) {
  const t = useBT();
  const allSimulated = channels.length > 0 && channels.every((c) => c.provider === "simulated");
  return (
    <Container title={t("channelsHealth")} description={allSimulated ? t("simulatedHint") : undefined} flush actions={<Link to="/broadcast/channels" className="text-sm text-link hover:underline">{t("viewAll")}</Link>}>
      <ul className="divide-y divide-line">
        {channels.map((c) => (
          <li key={c.id} className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-4 px-[var(--d-pad)] py-2.5 text-sm">
            <span className="flex min-w-0 flex-col">
              <ChannelName channel={c.id} className="font-medium text-fg" />
              {!allSimulated && c.provider === "simulated" && (
                <span className="text-xs text-fg-muted" title={t("simulatedHint")}>
                  {t("simulated")}
                </span>
              )}
            </span>
            {c.status === "connected" ? (
              <QuotaMeter channel={c} />
            ) : (
              <span className="min-w-0">
                <ChannelStatus channel={c} />
                <span className="block text-xs text-fg-muted">{c.status_detail || t("noSender")}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </Container>
  );
}

const RANK: Partial<Record<Broadcast["status"], number>> = { pending_approval: 0, sending: 2, approved: 3 };
const rankOf = (b: Broadcast) => (failedLately(b) ? 1 : (RANK[b.status] ?? 4));

/** What waits, failed or is on its way first, then the latest. */
function OpenAndRecent({ broadcasts }: { broadcasts: Broadcast[] }) {
  const t = useBT();
  const list = [...broadcasts].sort((a, b) => rankOf(a) - rankOf(b) || Date.parse(b.sent_at ?? b.updated_at) - Date.parse(a.sent_at ?? a.updated_at)).slice(0, 8);
  return (
    <Container title={t("openAndRecent")} flush actions={<Link to="/broadcast/broadcasts" className="text-sm text-link hover:underline">{t("viewAll")}</Link>}>
      {list.length === 0 ? (
        <EmptyState icon={Megaphone} title={t("noBroadcastsYet")} description={t("noBroadcastsBody")} />
      ) : (
        <ul className="divide-y divide-line">
          {list.map((b) => {
            const sent = b.totals.total > b.totals.cancelled;
            const at = b.scheduled_at ?? b.sent_at;
            return (
              <li key={b.id} className="grid gap-x-6 gap-y-2 px-[var(--d-pad)] py-3 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center">
                <div className="min-w-0">
                  <Link to={`/broadcast/broadcasts/${b.id}`} className="block break-words text-sm font-medium text-link hover:underline">
                    {b.title}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
                    <PriorityBadge priority={b.priority} />
                    <ChannelIcons channels={b.channels} />
                    {at && <span className="tabular-nums">{fmt.dateTime(at)}</span>}
                  </div>
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <BroadcastStatusBadge status={b.status} />
                  {sent && (
                    <>
                      <DeliveryBar stats={b.totals} label={b.title} height="h-1.5" />
                      <span className="flex flex-wrap justify-between gap-x-3 text-xs tabular-nums text-fg-muted">
                        <span>
                          {t("deliveredOf", { delivered: fmt.num(b.totals.delivered), total: fmt.num(b.totals.total - b.totals.cancelled) })} · {fmt.pct(deliveryRate(b.totals))}%
                        </span>
                        {b.totals.failed > 0 && (
                          <Link to={`/broadcast/broadcasts/${b.id}?tab=recipients&status=failed`} className="text-bad hover:underline">
                            {t("failedN", { count: b.totals.failed })}
                          </Link>
                        )}
                      </span>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Container>
  );
}

function Activity({ summary }: { summary: Summary }) {
  const t = useBT();
  const max = Math.max(1, ...summary.daily.map((d) => d.sent));
  const sent = summary.daily.reduce((n, d) => n + d.sent, 0);
  const failed = summary.daily.reduce((n, d) => n + d.failed, 0);
  return (
    <Container title={t("messages14d")} description={summary.broadcasts_30d ? t("deliveryRate30", { rate: fmt.pct(summary.delivery_rate_30d), count: summary.broadcasts_30d }) : undefined}>
      {sent === 0 ? (
        <p className="py-4 text-sm text-fg-muted">{t("noMessages14d")}</p>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
          <div aria-hidden className="flex flex-col justify-between text-end text-xs leading-none tabular-nums text-fg-muted">
            <span>{fmt.num(max)}</span>
            <span>0</span>
          </div>
          <div role="img" aria-label={t("messagesChart", { sent, failed })} className="flex h-32 items-end gap-1 border-b border-line">
            {summary.daily.map((d) => (
              <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${fmt.date(d.day)}: ${d.sent}`}>
                <div className="w-full max-w-10 bg-bad" style={{ height: `${(100 * d.failed) / max}%` }} />
                <div className="w-full max-w-10 bg-accent/70" style={{ height: `${(100 * (d.sent - d.failed)) / max}%`, minHeight: d.sent > d.failed ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="col-start-2 mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-fg-muted">
            <span>{fmt.date(summary.daily[0]?.day ?? Date.now())}</span>
            <ul aria-hidden className="flex gap-4">
              <li className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm bg-accent/70" />
                {t("sentLegend")}
              </li>
              {failed > 0 && (
                <li className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2.5 rounded-sm bg-bad" />
                  {t("failedLegend")}
                </li>
              )}
            </ul>
            <span>{fmt.date(summary.daily[summary.daily.length - 1]?.day ?? Date.now())}</span>
          </div>
        </div>
      )}
    </Container>
  );
}

function Quality({ summary }: { summary: Summary }) {
  const t = useBT();
  const dups = useDuplicates();
  const rows = [
    { key: "missing_consent", label: t("dqMissingConsent"), count: summary.missing_consent, to: "/broadcast/contacts?quality=missing_consent" },
    { key: "no_address", label: t("dqNoAddress"), count: summary.missing_address, to: "/broadcast/contacts?quality=no_address" },
    { key: "opted_out", label: t("dqOptedOut"), count: summary.opted_out, to: "/broadcast/contacts?quality=opted_out" },
    { key: "dups", label: t("dqDuplicates"), count: dups.data ? dups.data.length : null, to: "/broadcast/contacts/duplicates" },
  ].filter((r) => r.count !== 0);
  return (
    <Container title={t("dataQuality")} flush={rows.length > 0}>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("dqClear")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.key} className="flex items-baseline justify-between gap-4 px-[var(--d-pad)] py-2.5 text-sm">
              <Link to={r.to} className="min-w-0 text-link hover:underline">
                {r.label}
              </Link>
              <span className={clsx("shrink-0 tabular-nums", r.count === null ? "text-fg-muted" : "font-semibold text-warn")}>{r.count === null ? (dups.isError ? t("dqUnknown") : "…") : fmt.num(r.count)}</span>
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}
