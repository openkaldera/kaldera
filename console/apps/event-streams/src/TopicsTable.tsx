import { formatNumber } from "@openkaldera/i18n";
import type { StreamTopic } from "@openkaldera/sdk";
import { Container, Sparkline, StatusBadge, Table, Td, Th } from "@openkaldera/ui";
import { RANK, topicState } from "./model";
import { useStreamText } from "./text";
import type { Selection } from "./selection";

export function TopicsTable({ topics, selected, onSelect }: { topics: StreamTopic[]; selected: Selection; onSelect: (s: Selection) => void }) {
  const x = useStreamText();
  const { t } = x;
  const rows = topics.map((tp) => ({ tp, s: topicState(tp) })).sort((a, b) => RANK[b.s.status] - RANK[a.s.status]);
  return (
    <Container title={t("topicsTitle")} flush>
      <Table label={t("topicsTitle")}>
        <thead>
          <tr>
            <Th>{t("colTopic")}</Th>
            <Th align="right">{t("colRate")}</Th>
            <Th>{t("colTrend")}</Th>
            <Th align="right">{t("colRetained")}</Th>
            <Th>{t("colState")}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ tp, s }) => {
            const active = selected?.kind === "topic" && selected.id === tp.name;
            return (
              <tr key={tp.name} className={active ? "bg-accent-soft" : undefined}>
                <Td mono>
                  <button type="button" className="text-link hover:underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => onSelect(active ? null : { kind: "topic", id: tp.name })} aria-expanded={active}>
                    {tp.name}
                  </button>
                  <div className="font-sans text-xs text-fg-muted">{x.carries(tp.name)}</div>
                </Td>
                <Td align="right" className="tabular-nums font-medium">
                  {x.rate(tp.rate)}
                </Td>
                <Td>
                  {tp.series.length > 1 ? (
                    <Sparkline values={tp.series.map((p) => p.v)} label={t("rateTrend")} width={120} height={24} tone={s.status === "ok" ? "accent" : "warn"} formatValue={(v) => x.rate(v)} />
                  ) : (
                    <span className="text-xs text-fg-subtle">{t("collecting")}</span>
                  )}
                </Td>
                <Td align="right" className="tabular-nums">
                  {formatNumber(tp.retained)}
                  <div className="text-xs text-fg-muted">{x.retention(tp.retention_ms)}</div>
                </Td>
                <Td>
                  <StatusBadge status={s.status}>{s.issue ? t(`link_${s.issue}`) : x.state(s.status)}</StatusBadge>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Container>
  );
}
