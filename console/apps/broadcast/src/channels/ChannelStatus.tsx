import { Status } from "@openkaldera/ui";
import type { Channel } from "../api/schemas";
import { fmt, useBT } from "../text";

const STATUS_TONE = { connected: "ok", not_configured: "neutral", error: "bad" } as const;

export function ChannelStatus({ channel }: { channel: Channel }) {
  const t = useBT();
  return <Status tone={STATUS_TONE[channel.status]}>{t(`status_${channel.status}`)}</Status>;
}

/** Share of the daily quota used, turning amber past 70% and red past 90%. */
export function QuotaMeter({ channel }: { channel: Channel }) {
  const t = useBT();
  const ratio = channel.daily_quota > 0 ? Math.min(1, channel.used_today / channel.daily_quota) : 0;
  const tone = ratio >= 0.9 ? "var(--c-bad)" : ratio >= 0.7 ? "var(--c-warn)" : "var(--c-ok)";
  return (
    <div className="flex flex-col gap-1">
      <div
        role="meter"
        aria-label={t("quotaLabel", { channel: t(`ch_${channel.id}`) })}
        aria-valuemin={0}
        aria-valuemax={channel.daily_quota}
        aria-valuenow={channel.used_today}
        aria-valuetext={t("quotaToday", { used: fmt.num(channel.used_today), quota: fmt.num(channel.daily_quota) })}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
      >
        <div className="h-full rounded-full" style={{ width: `${ratio * 100}%`, background: tone, minWidth: channel.used_today ? 3 : 0 }} />
      </div>
      <div className="text-xs tabular-nums text-fg-muted">{t("quotaToday", { used: fmt.num(channel.used_today), quota: fmt.num(channel.daily_quota) })}</div>
    </div>
  );
}
