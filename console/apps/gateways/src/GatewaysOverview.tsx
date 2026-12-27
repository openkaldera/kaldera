import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { formatBytes, formatNumber, useT } from "@openkaldera/app-sdk";
import { useGateways, type GatewayReport } from "@openkaldera/sdk";
import { ageSeconds, ageText, Button, Container, EmptyState, ErrorState, type Freshness, ListFilter, Loading, PageHeader, Pager, shortDuration, StatusBadge, StatusGlyph, StatusLegend, StatusMatrix, Table, Td, textMatches, Th, useNow, usePaged, Verdict } from "@openkaldera/ui";
import { gatewaysMessages } from "./messages";
import { coverage, gatewayState, pendingRecovery, problems, verdict, type Coverage } from "./model";
import { GatewayTopology, layerName, usePollHistory } from "./shared";

const PROBLEMS = 5;
const RANK: Freshness[] = ["stopped", "late", "unknown", "ok"];

export function GatewaysOverview() {
  const t = useT(gatewaysMessages);
  const gateways = useGateways();
  usePollHistory(gateways.data); // starts the history each gateway's page draws its rates from
  const now = useNow();
  if (gateways.isPending) return <Loading label={t("loadingAll")} />;
  if (gateways.isError) return <ErrorState error={gateways.error} onRetry={() => gateways.refetch()} />;
  const reports = gateways.data;
  return (
    <>
      <PageHeader title={t("title")} />
      {reports.length === 0 ? (
        <EmptyState headingLevel={2} title={t("noGateways")} description={t("noGatewaysBody")} />
      ) : (
        <OverviewBody reports={reports} now={Math.max(now, Date.now())} />
      )}
    </>
  );
}

function OverviewBody({ reports, now }: { reports: GatewayReport[]; now: number }) {
  const t = useT(gatewaysMessages);
  const v = verdict(reports, now);
  const probs = problems(reports, now);
  const cov = useMemo(() => coverage(reports, now), [reports, now]);
  const [query, setQuery] = useState("");
  const { rows: shown, pager } = usePaged(reports.filter((r) => textMatches(query, r.id)).sort((a, b) => RANK.indexOf(gatewayState(a, now)) - RANK.indexOf(gatewayState(b, now)) || a.id.localeCompare(b.id)), query);
  const [all, setAll] = useState(false);
  const headline =
    v.status === "ok"
      ? t("verdictOk", { total: v.total })
      : v.online === 0
        ? t("verdictNone")
        : t("verdict", { online: v.online, total: v.total, reading: v.readingFrom, backlog: v.backlogBytes > 0 ? t("backlogWaiting", { bytes: formatBytes(v.backlogBytes) }) : t("noBacklog") });

  return (
    <div className="flex flex-col gap-[var(--d-gap-l)]">
      <Verdict status={v.status}>{headline}</Verdict>

      {probs.length > 0 && (
        <Container
          title={t("problems")}
          actions={probs.length > PROBLEMS && <Button size="sm" variant="link" onClick={() => setAll(!all)}>{all ? t("fewer") : t("allProblems", { count: probs.length })}</Button>}
        >
          <ul className="flex flex-col gap-2.5">
            {(all ? probs : probs.slice(0, PROBLEMS)).map((p) => (
              <li key={`${p.gatewayId}-${p.type}`} className="flex gap-2 text-sm">
                <StatusGlyph status="stopped" className="mt-1" />
                <span className="min-w-0">
                  <Link to={`/gateways/${encodeURIComponent(p.gatewayId)}?tab=conditions`} className="font-medium text-link hover:underline">
                    {p.type === "Report" ? t("problemNotReporting", { gateway: p.gatewayId }) : t("problemLine", { gateway: p.gatewayId, type: p.type, reason: p.reason || p.type })}
                  </Link>
                  <span className="block text-xs text-fg-muted" title={p.since}>
                    {[t("layerCause", { layer: layerName(p.layer), cause: p.cause || "—" }), t("since", { time: shortDuration(ageSeconds(p.since, now) ?? 0) })].join(" · ")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Container>
      )}

      <Container title={t("topology")}>
        <GatewayTopology reports={reports} now={now} label={t("topology")} />
      </Container>

      <Container title={t("list")} actions={<ListFilter count={reports.length} value={query} onChange={setQuery} />} flush>
        <Table label={t("list")}>
          <thead>
            <tr>
              <Th>{t("gateway")}</Th>
              <Th>{t("state")}</Th>
              <Th>{t("lastReport")}</Th>
              <Th align="right">{t("streams")}</Th>
              <Th align="right">{t("backlog")}</Th>
              <Th>{t("colSourcesConnected")}</Th>
              <Th align="right">{t("pendingRecovery")}</Th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const s = gatewayState(r, now);
              return (
                <tr key={r.id}>
                  <Td>
                    <Link to={`/gateways/${encodeURIComponent(r.id)}`} className="whitespace-nowrap font-mono font-medium text-link hover:underline">
                      {r.id}
                    </Link>
                  </Td>
                  <Td>
                    <StatusBadge status={s} />
                  </Td>
                  <Td>
                    <span className="whitespace-nowrap" title={r.received_at}>{t("reportAge", { time: shortDuration(ageSeconds(r.received_at, now) ?? 0) })}</span>
                  </Td>
                  <Td align="right">{formatNumber(r.status.streams.length)}</Td>
                  <Td align="right" className="whitespace-nowrap">{formatBytes(r.status.buffer_pending_bytes)}</Td>
                  <Td>
                    <span title={r.status.sources.map((x) => `${x.id} ${x.addr}`).join(", ")}>
                      {t("sourcesConnected", { connected: r.status.sources.filter((x) => x.connected).length, total: r.status.sources.length })}
                    </span>
                  </Td>
                  <Td align="right">{formatNumber(pendingRecovery(r))}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {reports.length > 25 && <Pager {...pager} noun={t("gatewaysNoun")} />}
      </Container>

      <Container title={t("coverage")} description={t("coverageDescription")}>
        <CoverageMatrix cov={cov} now={now} />
      </Container>
    </div>
  );
}

const STATE_KEY: Record<Freshness, "legendOk" | "legendLate" | "legendStopped" | "legendMissing"> = { ok: "legendOk", late: "legendLate", stopped: "legendStopped", unknown: "legendMissing" };

function CoverageMatrix({ cov, now }: { cov: Coverage; now: number }) {
  const t = useT(gatewaysMessages);
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-[var(--d-gap-s)]">
      <div className="flex flex-wrap items-center justify-between gap-[var(--d-gap-s)]">
        <StatusLegend
          label={t("coverage")}
          items={(["ok", "late", "stopped", "unknown"] as Freshness[]).filter((s) => [...cov.cells.values()].some((c) => c.parts.some((p) => p.status === s))).map((s) => ({ status: s, text: t(STATE_KEY[s]) }))}
        />
        <span className="text-xs text-fg-muted">{t("legendOrder", { order: cov.gateways.join(" | ") })}</span>
      </div>
      <StatusMatrix
        label={t("coverage")}
        rowHeader={t("stations")}
        rows={cov.rows.map((r) => ({ key: r.key, label: r.station, sublabel: r.network }))}
        columns={cov.columns.map((c) => ({ key: c, label: c }))}
        emptyLabel={(row, column) => t("cellEmpty", { row, column })}
        cell={(row, col) => {
          const c = cov.cells.get(`${row}|${col}`);
          if (!c) return null;
          const words = c.parts.map((p) => (p.stream ? t("cellPart", { gateway: p.gatewayId, state: t(STATE_KEY[p.status]).toLowerCase() }) : t("cellMissing", { gateway: p.gatewayId }))).join(", ");
          const detail = c.parts
            .map((p) =>
              p.stream
                ? t("cellDetailPart", {
                    gateway: p.gatewayId,
                    age: ageText(Math.max(0, p.stream.latency_seconds), p.status === "unknown" ? "ok" : p.status),
                    arrival: shortDuration(ageSeconds(p.stream.last_arrival, now) ?? 0),
                  })
                : t("cellDetailMissing", { gateway: p.gatewayId }),
            )
            .join(" · ");
          return {
            parts: c.parts.map((p) => ({ key: p.gatewayId, status: p.status })),
            label: t("cellLabel", { code: c.code, parts: words }),
            detail: t("cellDetail", { sid: c.sid, parts: detail }),
            flagged: c.missingOn.length > 0,
            onActivate: () => navigate(`/live?ch=${encodeURIComponent(c.code)}`),
          };
        }}
      />
      {cov.perGateway.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-[var(--d-gap)] gap-y-1 text-xs text-fg-muted">
          <span>{t("ownStreams")}</span>
          {cov.perGateway.map((p) => (
            <span key={p.sid} className="inline-flex items-center gap-1.5" title={p.sid}>
              <StatusGlyph status={p.status} />
              {t("ownStream", { gateway: p.gatewayId, age: t("reportAge", { time: shortDuration(ageSeconds(p.arrival, now) ?? 0) }) })}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
