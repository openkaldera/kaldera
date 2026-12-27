import { formatNumber, useT } from "@openkaldera/app-sdk";
import type { GatewayReport } from "@openkaldera/sdk";
import { Container } from "@openkaldera/ui";
import { gatewaysMessages } from "../messages";
import { groupCounters } from "../model";

const GROUP_KEY = { received: "groupReceived", upload: "groupUpload", integrity: "groupIntegrity", other: "groupOther" } as const;

export function CountersTab({ r }: { r: GatewayReport }) {
  const t = useT(gatewaysMessages);
  const explain = (k: string): string | null => {
    const key = `c_${k}` as Parameters<typeof t>[0];
    const text = t(key);
    return text === `app.gateways.${key}` ? null : text;
  };
  return (
    <Container title={t("tabCounters")}>
      <div className="gap-x-12 xl:columns-2">
        {groupCounters(r.status.counters).map((g) => (
          <section key={g.key} aria-label={t(GROUP_KEY[g.key as keyof typeof GROUP_KEY])} className="mb-6 break-inside-avoid">
            <h3 className="type-subheading mb-2 text-fg">{t(GROUP_KEY[g.key as keyof typeof GROUP_KEY])}</h3>
            <dl className="flex flex-col gap-1.5">
              {g.items.map(([k, value]) => (
                <div key={k} className="flex items-start justify-between gap-[var(--d-gap-s)]">
                  <dt className="min-w-0 text-sm text-fg-muted" title={k}>{explain(k) ?? k}</dt>
                  <dd className={`text-end font-semibold tabular-nums ${value > 0 && (k === "upload_failures" || k === "blocks_lost" || k === "decode_errors") ? "text-bad" : "text-fg"}`}>{formatNumber(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Container>
  );
}
