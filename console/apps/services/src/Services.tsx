import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { RefreshCw } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions, useServiceHealth } from "@openkaldera/sdk";
import { Button, Container, PageHeader, Pipeline, Sparkline, StatusBadge, Table, Td, Th, Verdict, type Freshness } from "@openkaldera/ui";
import { servicesMessages } from "./messages";
import { appendLatency, DATA_PATH, downstream, groupOf, linkState, probeState, type GroupKey, type LatencySample } from "./model";

type Health = ReturnType<typeof useServiceHealth>[number];
const GROUP_KEY: Record<GroupKey, "groupAcquisition" | "groupStreams" | "groupData" | "groupPlatform"> = {
  acquisition: "groupAcquisition",
  streams: "groupStreams",
  data: "groupData",
  platform: "groupPlatform",
};
const TROUBLE_FIRST: Freshness[] = ["stopped", "late", "unknown", "ok"];
const COLUMN_KEY = { receive: "columnReceive", process: "columnProcess", serve: "columnServe" } as const;

// Latency per service while the page is open: this browser's probes, every 10 seconds.
const history = new Map<string, LatencySample[]>();
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function useLatencyHistory(health: Health[]): Map<string, LatencySample[]> {
  const key = health.map((h) => `${h.service.id}:${h.checkedAt}`).join(",");
  useEffect(() => {
    let changed = false;
    for (const h of health) {
      const before = history.get(h.service.id) ?? [];
      const after = appendLatency(before, { at: h.checkedAt, ms: h.ok ? h.latencyMs : null });
      if (after !== before) {
        history.set(h.service.id, after);
        changed = true;
      }
    }
    if (changed) {
      version++;
      for (const l of listeners) l();
    }
    // `key` changes exactly when a probe result does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useSyncExternalStore(subscribe, () => version);
  return history;
}

/** Service health: the verdict, every service with trouble first, and the data path between them. */
export function Services() {
  const t = useT(servicesMessages);
  const health = useServiceHealth();
  const qc = useQueryClient();
  const latency = useLatencyHistory(health);
  const canReadLogs = usePlatformPermissions(["logs.lines.read"]).can("logs.lines.read");
  const byId = new Map(health.map((h) => [h.service.id, h]));
  const failing = health.filter((h) => probeState(h) === "stopped");
  const restarting = health.filter((h) => probeState(h) === "late");
  const checking = health.some((h) => h.loading);
  const status = failing.length > 0 ? "stopped" : restarting.length > 0 ? "late" : checking ? "unknown" : "ok";
  const affected = [...new Set(failing.flatMap((h) => downstream(h.service.id)))].filter((id) => !failing.some((f) => f.service.id === id));
  const headline =
    status === "stopped"
      ? t("verdictDown", { count: failing.length, names: failing.map((h) => h.service.name()).join(", ") })
      : status === "late"
        ? t("verdictRestarting", { count: restarting.length, names: restarting.map((h) => h.service.name()).join(", ") })
        : status === "unknown" ? t("verdictChecking") : t("verdictOk", { total: health.length });
  const detail = [
    affected.length > 0 && t("verdictAffected", { names: affected.map((id) => byId.get(id)?.service.name() ?? id).join(", ") }),
    failing.length > 0 && restarting.length > 0 && `${t("verdictRestarting", { count: restarting.length, names: restarting.map((h) => h.service.name()).join(", ") })}.`,
    checking && status !== "unknown" && t("verdictStillChecking"),
  ]
    .filter(Boolean)
    .join(" ");
  const rows = [...health].sort((a, b) => TROUBLE_FIRST.indexOf(probeState(a)) - TROUBLE_FIRST.indexOf(probeState(b)));

  return (
    <>
      <PageHeader
        title={t("services")}
        actions={
          <Button onClick={() => qc.invalidateQueries({ queryKey: ["health"] })}>
            <RefreshCw aria-hidden className="size-4" />
            {t("checkNow")}
          </Button>
        }
      />
      <Verdict status={status} detail={detail || undefined}>
        {headline}
      </Verdict>

      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <Container title={t("platformServices")} description={t("latencyIsMeasuredFrom")} flush>
          <Table label={t("platformServices")}>
            <thead>
              <tr>
                <Th>{t("service")}</Th>
                <Th>{t("status")}</Th>
                <Th>{t("layer")}</Th>
                <Th align="right">{t("latency")}</Th>
                {canReadLogs && <Th align="right">{t("logs")}</Th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => (
                <ServiceRow key={h.service.id} h={h} samples={latency.get(h.service.id) ?? []} logs={canReadLogs} />
              ))}
            </tbody>
          </Table>
        </Container>

        <Container title={t("pathTitle")}>
          <Pipeline
            label={t("pathTitle")}
            columns={DATA_PATH.columns.map((c) => t(COLUMN_KEY[c]))}
            nodes={DATA_PATH.nodes.map((n) => {
              const h = byId.get(n.id);
              return {
                id: n.id,
                column: n.column,
                label: h?.service.name() ?? n.id,
                sublabel: h ? stateWord(t, h) : "",
                status: h ? probeState(h) : "unknown",
              };
            })}
            links={DATA_PATH.links.map((l) => {
              const a = byId.get(l.from);
              const b = byId.get(l.to);
              return { from: l.from, to: l.to, status: linkState(a ? probeState(a) : "unknown", b ? probeState(b) : "unknown") };
            })}
          />
        </Container>
      </div>
    </>
  );
}

type T = (key: keyof (typeof servicesMessages)["en"], values?: Record<string, string | number>) => string;

function stateWord(t: T, h: Health): string {
  if (h.loading) return t("checking");
  switch (h.readiness) {
    case "ready":
      return t("ready");
    case "restarting":
      return t("restarting");
    case "not_answering":
      return t("notAnswering");
    default:
      return h.checks.length > 0 ? t("notReadyChecks", { checks: h.checks.map((c) => c.name).join(", ") }) : typeof h.error === "number" ? t("notReadyHttp", { status: h.error }) : t("notReady");
  }
}

function ServiceRow({ h, samples, logs }: { h: Health; samples: LatencySample[]; logs: boolean }) {
  const t = useT(servicesMessages);
  const st = probeState(h);
  const values = samples.map((s) => s.ms);
  const errors = h.loading ? [] : h.checks.filter((c) => c.error);
  return (
    <tr>
      <Td>
        <span className="block min-w-44 font-medium">{h.service.name()}</span>
        <span className="block text-xs text-fg-muted" title={h.service.prefix}>{h.service.role()}</span>
      </Td>
      <Td>
        <StatusBadge status={st}>{stateWord(t, h)}</StatusBadge>
        {errors.length > 0 && (
          <ul className="mt-1 max-w-md px-2 text-xs text-fg-muted">
            {errors.map((c) => (
              <li key={c.name} className="break-words">{`${c.name}: ${c.error}`}</li>
            ))}
          </ul>
        )}
      </Td>
      <Td className="text-fg-muted">{t(GROUP_KEY[groupOf(h.service.id)])}</Td>
      <Td align="right">
        <span className="flex items-center justify-end gap-3">
          {values.filter((v) => v !== null).length > 1 && (
            <span className="w-24 shrink-0 max-md:hidden">
              <Sparkline values={values} label={t("latencyTrend", { service: h.service.name() })} width={96} height={20} tone={st === "stopped" ? "bad" : "muted"} formatValue={(v) => t("ms", { latencyMs: Math.round(v) })} />
            </span>
          )}
          <span className="min-w-16 whitespace-nowrap">{h.latencyMs === null || h.readiness === "not_answering" ? "—" : t("ms", { latencyMs: h.latencyMs })}</span>
        </span>
      </Td>
      {logs && (
        <Td align="right">
          <Link to={`/logs?service=${encodeURIComponent(h.service.id)}`} aria-label={t("logsOf", { service: h.service.name() })} className="text-link hover:underline">
            {t("logs")}
          </Link>
        </Td>
      )}
    </tr>
  );
}
