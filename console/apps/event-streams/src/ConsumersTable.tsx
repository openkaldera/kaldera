import type { ConsumerGroup, ConsumerTopic } from "@openkaldera/sdk";
import { Container, Sparkline, StatusBadge, Table, Td, Th, type Freshness } from "@openkaldera/ui";
import { consumerState, groupState, RANK, type ConsumerIssue } from "./model";
import { useStreamText } from "./text";
import type { Selection } from "./selection";

type Row = { g: ConsumerGroup; c: ConsumerTopic | null; s: { status: Freshness; issue: ConsumerIssue }; first: boolean };

/** One row per group and topic it reads, worst group first; the group is named on its first row. */
export function ConsumersTable({ groups, selected, onSelect }: { groups: ConsumerGroup[]; selected: Selection; onSelect: (s: Selection) => void }) {
  const x = useStreamText();
  const { t } = x;
  const rows: Row[] = [...groups]
    .sort((a, b) => RANK[groupState(b)] - RANK[groupState(a)])
    .flatMap((g): Row[] =>
      g.topics.length > 0
        ? g.topics
            .map((c) => ({ g, c, s: consumerState(g, c) }))
            .sort((a, b) => RANK[b.s.status] - RANK[a.s.status])
            .map((r, i) => ({ ...r, first: i === 0 }))
        : [{ g, c: null, s: { status: groupState(g), issue: g.members === 0 ? "noMembers" : null }, first: true }],
    );
  return (
    <Container title={t("consumersTitle")} flush>
      {rows.length === 0 ? (
        <p className="p-[var(--d-pad)] text-sm text-fg-muted">{t("noConsumers")}</p>
      ) : (
        <Table label={t("consumersTitle")}>
          <thead>
            <tr>
              <Th>{t("colGroup")}</Th>
              <Th>{t("colTopic")}</Th>
              <Th align="right">{t("colBehind")}</Th>
              <Th align="right">{t("colConsumed")}</Th>
              <Th>{t("colLagTrend")}</Th>
              <Th>{t("colState")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ g, c, s, first }) => {
              const active = selected?.kind === "group" && selected.id === g.id;
              return (
                <tr key={`${g.id}/${c?.topic ?? ""}`} className={active ? "bg-accent-soft" : undefined}>
                  <Td mono>
                    {first ? (
                      <button type="button" className="text-link hover:underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => onSelect(active ? null : { kind: "group", id: g.id })} aria-expanded={active}>
                        {g.id}
                      </button>
                    ) : (
                      <span className="sr-only">{g.id}</span>
                    )}
                    {first && g.members === 0 && <div className="font-sans text-xs text-bad">{t("noMembers")}</div>}
                  </Td>
                  <Td mono className="text-fg-muted">
                    {c?.topic ?? "—"}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    <span className={`font-medium ${s.status === "late" ? "text-warn" : s.status === "stopped" ? "text-bad" : ""}`}>{c ? x.behind(c.lag_seconds) : "—"}</span>
                    {c && <div className="text-xs text-fg-muted">{t("messages", { count: c.lag })}</div>}
                    {c && c.uncommitted > 0 && <div className="text-xs text-fg-muted">{t("uncommitted", { count: c.uncommitted })}</div>}
                    {c && c.expired > 0 && <div className="text-xs font-medium text-bad">{t("expired", { count: c.expired })}</div>}
                  </Td>
                  <Td align="right" className="tabular-nums">
                    {c ? x.rate(c.rate) : "—"}
                  </Td>
                  <Td>
                    {c && c.series.length > 1 ? (
                      <Sparkline
                        values={c.series.map((p) => p.v)}
                        label={t("lagTrend", { group: g.id, topic: c.topic })}
                        width={120}
                        height={24}
                        tone={s.status === "stopped" ? "bad" : s.status === "late" ? "warn" : "accent"}
                        formatValue={(v) => t("messages", { count: Math.round(v) })}
                      />
                    ) : (
                      <span className="text-xs text-fg-subtle">{t("collecting")}</span>
                    )}
                  </Td>
                  <Td>
                    <StatusBadge status={s.status}>{s.issue === "noMembers" && s.status === "unknown" ? t("stateIdle") : x.state(s.status)}</StatusBadge>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Container>
  );
}
