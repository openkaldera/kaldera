import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { formatNumber } from "@openkaldera/i18n";
import { useEventStreams, type EventStreams as View } from "@openkaldera/sdk";
import { Button, Container, ErrorState, Loading, PageHeader, Verdict, type Freshness } from "@openkaldera/ui";
import { ConsumersTable } from "./ConsumersTable";
import { Detail } from "./Detail";
import { FlowDiagram } from "./FlowDiagram";
import { LATE_AFTER_S, totalRate, verdict, worst } from "./model";
import { useSelection } from "./selection";
import { TopicsTable } from "./TopicsTable";
import { useStreamText } from "./text";

/** Event streams: verdict → flow → consumers and topics, one of them open beside the page. */
export function EventStreams() {
  const x = useStreamText();
  const { t } = x;
  const q = useEventStreams();
  const qc = useQueryClient();
  const [sel, setSel] = useSelection();
  const v = q.data;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { seconds: v?.interval_seconds || 15 })}
        meta={v?.at ? <ClusterFacts v={v} /> : undefined}
        actions={
          <Button onClick={() => qc.invalidateQueries({ queryKey: ["event-streams"] })}>
            <RefreshCw aria-hidden className="size-4" />
            {t("refresh")}
          </Button>
        }
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError || !v ? (
        <ErrorState error={q.error} />
      ) : (
        <Body v={v} sel={sel} onSelect={setSel} />
      )}
    </>
  );
}

function ClusterFacts({ v }: { v: View }) {
  const { t } = useStreamText();
  const rate = totalRate(v.topics);
  const controller = v.brokers.find((b) => b.controller);
  return (
    <>
      <span className="tabular-nums">{rate === null ? t("factRateUnknown") : t("factRate", { rate: formatNumber(rate, { maximumFractionDigits: rate < 10 ? 1 : 0 }) })}</span>
      <span className="tabular-nums">{t("factPartitions", { count: v.topics.reduce((s, tp) => s + tp.partitions, 0) })}</span>
      <span className="tabular-nums">{controller ? t("factBrokersController", { count: v.brokers.length, host: controller.host }) : t("factBrokers", { count: v.brokers.length })}</span>
    </>
  );
}

function Body({ v, sel, onSelect }: { v: View; sel: ReturnType<typeof useSelection>[0]; onSelect: ReturnType<typeof useSelection>[1] }) {
  const x = useStreamText();
  const { t } = x;
  const r = verdict(v);
  const [status, headline, detail]: [Freshness, string, string] =
    r.kind === "notConfigured"
      ? ["unknown", t("verdictNotConfigured"), t("verdictNotConfiguredDetail")]
      : r.kind === "unreachable"
        ? ["stopped", t("verdictUnreachable"), r.error]
        : r.kind === "collecting"
          ? ["unknown", t("verdictCollecting"), ""]
          : r.kind === "stale"
            ? ["late", t("verdictStale"), t("verdictStaleDetail", { at: x.time(r.at), error: r.error })]
            : r.kind === "ok"
              ? ["ok", t("verdictOk", { consumers: r.consumers, topics: r.topics }), t("verdictRateDetail", { seconds: LATE_AFTER_S })]
              : [worst(r.problems.map((p) => p.status)), t("verdictProblems", { count: r.problems.length, first: x.problem(r.problems[0]!) }), r.problems.slice(1, 4).map(x.problem).join(" · ")];

  return (
    <>
      <Verdict status={status} detail={detail || undefined}>
        {headline}
      </Verdict>
      {v.at && (
        <>
          <Container title={t("flowTitle")} description={t("flowDescription")}>
            <FlowDiagram v={v} onSelect={onSelect} />
          </Container>
          <div className="mt-[var(--d-gap-l)]">
            <ConsumersTable groups={v.groups} selected={sel} onSelect={onSelect} />
          </div>
          <div className="mt-[var(--d-gap-l)]">
            <TopicsTable topics={v.topics} selected={sel} onSelect={onSelect} />
          </div>
          {sel && <Detail v={v} sel={sel} onClose={() => onSelect(null)} />}
        </>
      )}
    </>
  );
}
