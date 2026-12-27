import { useMemo } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import { Container, FigureStrip } from "@openkaldera/ui";
import type { Broadcast, Recipient, Stats } from "../api/schemas";
import { CHANNEL_KINDS } from "../api/schemas";
import { deliveryRate } from "../model/delivery";
import { CELL, HEAD } from "../shared/list";
import { ChannelName, DeliveryBar, DeliveryLegend } from "../shared/ui";
import { fmt, useBT } from "../text";

export const recipientsHref = (id: string, status = "") => `/broadcast/broadcasts/${id}?tab=recipients${status && `&status=${status}`}`;
const onTheWay = (s: Stats) => s.queued + (s.sent - s.delivered - s.failed);

export function KeyFigures({ b }: { b: Broadcast }) {
  const t = useBT();
  const s = b.totals;
  const denom = Math.max(1, s.total - s.cancelled);
  const moving = onTheWay(s);
  return (
    <FigureStrip
      label={t("tabDelivery")}
      items={[
        {
          lead: true,
          label: t("kDelivered"),
          value: `${fmt.pct(deliveryRate(s))}%`,
          tone: deliveryRate(s) >= 0.9 ? "ok" : s.total ? "warn" : undefined,
          hint: (
            <>
              {t("kOfRecipients", { delivered: fmt.num(s.delivered), total: fmt.num(s.total - s.cancelled) })}
              {s.cancelled > 0 && ` · ${t("kCancelled", { count: s.cancelled })}`}
              {s.excluded > 0 && (
                <>
                  {" · "}
                  <Link to={recipientsHref(b.id)} className="text-link hover:underline">
                    {t("kLeftOut", { count: s.excluded })}
                  </Link>
                </>
              )}
            </>
          ),
        },
        { label: t("kFailed"), value: fmt.num(s.failed), tone: s.failed ? "bad" : undefined, href: s.failed ? recipientsHref(b.id, "failed") : undefined },
        moving > 0
          ? { label: t("kQueued"), value: fmt.num(moving), tone: "info" as const }
          : { label: t("kRead"), value: `${fmt.pct(s.read / denom)}%`, hint: fmt.num(s.read) },
        ...(b.request_ack
          ? [{ label: t("kAcknowledged"), value: fmt.num(b.acknowledged), hint: t("kReplies", { count: b.replies }), href: recipientsHref(b.id, "acknowledged") }]
          : []),
      ]}
    />
  );
}

export function ByChannel({ b }: { b: Broadcast }) {
  const t = useBT();
  const rows = CHANNEL_KINDS.flatMap((c) => {
    const s = b.stats[c];
    return s && s.total > 0 ? [{ c, s }] : [];
  });
  if (!rows.length) return null;
  const moving = rows.some((r) => onTheWay(r.s) > 0);
  const num = clsx(CELL, "text-end tabular-nums");
  return (
    <Container title={t("byChannelTitle")} actions={<DeliveryLegend stats={rows.map((r) => r.s)} />} flush>
      <div className="overflow-x-auto">
        <table aria-label={t("byChannelTitle")} className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={HEAD}>{t("colChannel")}</th>
              <th scope="col" className={clsx(HEAD, "w-2/5 max-md:hidden")}><span className="sr-only">{t("colDelivery")}</span></th>
              <th scope="col" className={clsx(HEAD, "text-end")}>{t("kRecipients")}</th>
              <th scope="col" className={clsx(HEAD, "text-end")}>{t("kDelivered")}</th>
              <th scope="col" className={clsx(HEAD, "text-end")}>{t("colReadOpened")}</th>
              {moving && <th scope="col" className={clsx(HEAD, "text-end")}>{t("kQueued")}</th>}
              <th scope="col" className={clsx(HEAD, "text-end")}>{t("kFailed")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ c, s }) => (
              <tr key={c}>
                <th scope="row" className={CELL}><ChannelName channel={c} className="font-medium text-fg" /></th>
                <td className={clsx(CELL, "max-md:hidden")}><DeliveryBar stats={s} label={t(`ch_${c}`)} height="h-2.5" /></td>
                <td className={num}>{fmt.num(s.total)}</td>
                <td className={num}>{fmt.num(s.delivered)}</td>
                <td className={num}>{c === "sms" ? <span className="text-xs text-fg-muted">{t("noReadReceipts")}</span> : fmt.num(s.read)}</td>
                {moving && <td className={num}>{fmt.num(onTheWay(s))}</td>}
                <td className={clsx(num, s.failed > 0 && "font-semibold text-bad")}>{fmt.num(s.failed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Container>
  );
}

/** Cumulative delivered, read and failed messages over time since the broadcast started. */
export function DeliveryOverTime({ recipients, start }: { recipients: Recipient[]; start: number }) {
  const t = useBT();
  const series = useMemo(() => {
    const ev = { delivered: [] as number[], read: [] as number[], failed: [] as number[] };
    for (const r of recipients)
      for (const e of r.events) {
        if (e.status === "delivered" || e.status === "read" || e.status === "failed") ev[e.status].push(Date.parse(e.at));
      }
    for (const k of Object.keys(ev) as (keyof typeof ev)[]) ev[k].sort((a, b) => a - b);
    const end = Math.max(start + 60_000, ...ev.delivered, ...ev.read, ...ev.failed);
    return { ev, end };
  }, [recipients, start]);
  const total = recipients.length;
  if (!total || series.ev.delivered.length + series.ev.failed.length === 0) return null;
  const W = 600;
  const H = 160;
  const x = (ms: number) => ((ms - start) / (series.end - start)) * W;
  const y = (n: number) => H - (n / total) * H;
  const path = (times: number[]) => {
    let d = `M0,${H}`;
    times.forEach((tm, i) => (d += ` L${x(tm).toFixed(1)},${y(i).toFixed(1)} L${x(tm).toFixed(1)},${y(i + 1).toFixed(1)}`));
    return d + ` L${W},${y(times.length).toFixed(1)}`;
  };
  const lines = [
    { key: "delivered", color: "var(--c-ok)", label: t("rs_delivered"), n: series.ev.delivered.length },
    { key: "read", color: "var(--c-accent)", label: t("rs_read"), n: series.ev.read.length },
    { key: "failed", color: "var(--c-bad)", label: t("rs_failed"), n: series.ev.failed.length },
  ] as const;
  const span = series.end - start;
  return (
    <Container title={t("overTimeTitle")} description={t("overTimeHint", { total })}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
        <div aria-hidden className="flex flex-col justify-between text-end text-xs leading-none tabular-nums text-fg-muted">
          {[100, 50, 0].map((n) => (
            <span key={n}>{t("percent", { value: n })}</span>
          ))}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full overflow-visible" role="img" aria-label={t("overTimeLabel", { delivered: series.ev.delivered.length, read: series.ev.read.length, failed: series.ev.failed.length, total, span: fmt.num(Math.round(span / 60_000)) })} preserveAspectRatio="none">
          {[0, 0.5, 1].map((f) => (
            <line key={f} x1={0} x2={W} y1={H - f * H} y2={H - f * H} className="stroke-line" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          {lines.map((l) => (
            <path key={l.key} d={path(series.ev[l.key])} fill="none" stroke={l.color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <div className="col-start-2 mt-1.5 flex justify-between text-xs tabular-nums text-fg-muted">
          <span>{fmt.time(start)}</span>
          <span>{t("minutesAfter", { n: fmt.num(Math.round(span / 60_000)) })}</span>
        </div>
      </div>
      <ul aria-hidden className="mt-2 flex flex-wrap gap-4 text-xs text-fg-muted">
        {lines.filter((l) => l.n > 0).map((l) => (
          <li key={l.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4" style={{ background: l.color }} />
            {l.label} {fmt.num(l.n)}
          </li>
        ))}
      </ul>
    </Container>
  );
}

export function FailureReasons({ id, recipients }: { id: string; recipients: Recipient[] }) {
  const t = useBT();
  const reasons = new Map<string, { n: number; retryable: number }>();
  for (const r of recipients) {
    if (r.status !== "failed") continue;
    const x = reasons.get(r.reason) ?? { n: 0, retryable: 0 };
    reasons.set(r.reason, { n: x.n + 1, retryable: x.retryable + (r.retryable ? 1 : 0) });
  }
  if (reasons.size === 0) return null;
  return (
    <Container
      title={t("failuresTitle")}
      description={t("failuresHint")}
      flush
      actions={
        <Link to={recipientsHref(id, "failed")} className="text-sm text-link hover:underline">
          {t("seeFailed")}
        </Link>
      }
    >
      <ul aria-label={t("failuresTitle")} className="divide-y divide-line">
        {[...reasons]
          .sort((a, b) => b[1].n - a[1].n)
          .map(([k, { n, retryable }]) => (
            <li key={k} className="flex items-baseline justify-between gap-4 px-[var(--d-pad)] py-2.5 text-sm">
              <span className="min-w-0 text-fg">
                {t(`fail_${k as "unreachable"}`)} <span className="text-xs text-fg-muted">{retryable > 0 ? t("retryable") : t("permanent")}</span>
              </span>
              <span className="font-semibold tabular-nums text-bad">{fmt.num(n)}</span>
            </li>
          ))}
      </ul>
    </Container>
  );
}
