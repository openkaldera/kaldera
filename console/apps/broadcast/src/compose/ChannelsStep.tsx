import { clsx } from "clsx";
import { Container, ErrorState, Loading, Toggle } from "@openkaldera/ui";
import { useAudiencePreview, useChannels } from "../api/hooks";
import { CHANNEL_KINDS, EXCLUSION_REASONS, type AudiencePreview, type BroadcastInput, type ChannelKind } from "../api/schemas";
import { ChannelStatus } from "../channels/ChannelStatus";
import { CHANNEL_HUE, CHANNEL_ICON } from "../shared/ui";
import { fmt, useBT } from "../text";

const EX_COLOR = { no_address: "var(--c-surface-2)", opted_out: "var(--c-bad)", no_opt_in: "color-mix(in srgb, var(--c-warn) 55%, var(--c-surface))", suppressed: "var(--c-fg-subtle)" } as const;

export function ChannelsStep({ draft, onChange }: { draft: BroadcastInput; onChange: (d: BroadcastInput) => void }) {
  const t = useBT();
  const channels = useChannels();
  // Reach on every channel, chosen or not, so the choice is made seeing what each would reach.
  const all = useAudiencePreview({ audience: draft.audience, channels: [...CHANNEL_KINDS], content: draft.content, language_mode: draft.language_mode });
  const preview: AudiencePreview | null = all.data ?? null;
  if (channels.isPending) return <Loading />;
  if (channels.isError) return <ErrorState error={channels.error} onRetry={() => channels.refetch()} />;
  const toggle = (c: ChannelKind) => onChange({ ...draft, channels: draft.channels.includes(c) ? draft.channels.filter((x) => x !== c) : CHANNEL_KINDS.filter((k) => k === c || draft.channels.includes(k)) });
  const total = preview?.contacts ?? 0;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {all.isError && <ErrorState error={all.error} onRetry={() => all.refetch()} />}
      <fieldset className="rounded-xl bg-surface">
        <legend className="sr-only">{t("step_channels")}</legend>
        <ul className="divide-y divide-line">
          {channels.data.map((ch) => {
            const on = draft.channels.includes(ch.id);
            const ready = ch.status === "connected";
            const Icon = CHANNEL_ICON[ch.id];
            const r = preview?.channels[ch.id];
            return (
              <li key={ch.id}>
                <label className={clsx("grid gap-x-6 gap-y-2 px-[var(--d-pad)] py-4 md:grid-cols-[13rem_minmax(0,1fr)_14rem]", !ready && !on ? "cursor-not-allowed" : on ? "cursor-pointer bg-accent-soft" : "cursor-pointer hover:bg-surface-2")}>
                  <span className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1 size-4 accent-accent" checked={on} disabled={!ready && !on} onChange={() => toggle(ch.id)} />
                    <Icon aria-hidden className="mt-0.5 size-5" style={{ color: CHANNEL_HUE[ch.id] }} />
                    <span className="font-semibold text-fg">
                      {t(`ch_${ch.id}`)}
                      {ch.provider === "simulated" && (
                        <span className="block text-xs font-normal text-fg-muted" title={t("simulatedHint")}>
                          {t("simulated")}
                        </span>
                      )}
                    </span>
                  </span>
                  {!ready ? (
                    <span className="flex flex-col items-start gap-1 text-sm text-fg-muted md:col-span-2">
                      <ChannelStatus channel={ch} />
                      {t("channelNotReady")}
                    </span>
                  ) : !r ? (
                    <span className="text-sm text-fg-muted md:col-span-2">{all.isPending ? t("counting") : all.isError ? t("reachUnknown") : t("pickAudienceFirst")}</span>
                  ) : (
                    <>
                      <span className="flex min-w-0 flex-col gap-1.5">
                        <span className="flex items-baseline gap-2">
                          <span className="type-figure text-xl text-fg">{fmt.num(r.reachable)}</span>
                          <span className="text-sm text-fg-muted">{t("reachableOf", { total })}</span>
                        </span>
                        <span role="img" aria-label={t("reachBarLabel", { channel: t(`ch_${ch.id}`), reachable: r.reachable, total })} className="flex h-2 overflow-hidden rounded-full bg-tonal">
                          {total > 0 && <span style={{ width: `${(100 * r.reachable) / total}%`, background: CHANNEL_HUE[ch.id] }} />}
                          {EXCLUSION_REASONS.map((x) => (r[x] ? <span key={x} style={{ width: `${(100 * r[x]) / total}%`, background: EX_COLOR[x] }} /> : null))}
                        </span>
                        <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
                          {EXCLUSION_REASONS.filter((x) => r[x] > 0).map((x) => (
                            <span key={x} className="inline-flex items-center gap-1" title={t(`exd_${x}`)}>
                              <span aria-hidden className="inline-block size-2 rounded-sm border border-line" style={{ background: EX_COLOR[x] }} />
                              {t(`ex_${x}`)} {r[x]}
                            </span>
                          ))}
                        </span>
                      </span>
                      <span className="flex flex-col gap-0.5 text-xs text-fg-muted">
                        <span className="text-sm text-fg">{ch.cost_per_message ? t("costEach", { cost: fmt.money(ch.cost_per_message, ch.currency) }) : t("free")}</span>
                        <span>{t("quotaLeft", { left: fmt.num(r.quota_remaining) })}</span>
                        {ch.requires_opt_in && <span>{t("optInRequired")}</span>}
                      </span>
                    </>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <Container title={t("deliveryOptions")}>
        <div className="flex flex-col gap-4">
          <div>
            <Toggle checked={draft.fallback_sms} disabled={!draft.channels.some((c) => c === "whatsapp" || c === "telegram")} onChange={(v) => onChange({ ...draft, fallback_sms: v })}>
              {t("fallbackSms")}
            </Toggle>
            <p className="mt-1 text-xs text-fg-muted">{t("fallbackSmsHint")}</p>
          </div>
          <div>
            <Toggle checked={draft.request_ack} onChange={(v) => onChange({ ...draft, request_ack: v })}>
              {t("requestAck")}
            </Toggle>
            <p className="mt-1 text-xs text-fg-muted">{t("requestAckHint")}</p>
          </div>
        </div>
      </Container>
    </div>
  );
}
