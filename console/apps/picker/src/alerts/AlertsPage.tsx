/**
 * Activity alerts: every rule against its threshold with the firing ones first, then history and routing.
 * Alerts are decision support: they never change the alert level.
 */
import { useState } from "react";
import clsx from "clsx";
import { Check } from "lucide-react";
import { useDisplayZone, useT } from "@openkaldera/app-sdk";
import { useChosenVolcano, VolcanoMissing } from "@openkaldera/registry";
import { usePermissions, usePlatformPermissions } from "@openkaldera/sdk";
import { Button, Card, CardHeader, EmptyState, ErrorState, Loading, PageHeader, Pager, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { formatInstant, zoneLabel } from "@openkaldera/wavecharts";
import { catalogueResource, MAIN, useAlertRules, useAlerts, useEventStream, useEventTypes, useVolcanoes, type Alert, type RuleStatus } from "../api";
import { pickerMessages } from "../messages";
import { formatDuration } from "../shared/util";
import { SEVERITY_STYLE, formatMeasure, severityOf, type Severity } from "./format";
import { Routing } from "./Routing";
import { RuleRow, type RuleRowProps } from "./RuleRow";

const ORDER: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
/** Quiet rules shown at first, those closest to their threshold. */
const QUIET = 10;

export function AlertsPage() {
  const t = useT(pickerMessages);
  const volcanoes = useVolcanoes();
  const { volcano, missing } = useChosenVolcano(volcanoes.data);
  const rules = useAlertRules(volcano?.id ?? null);
  const firing = useAlerts(volcano?.id ?? null, "firing");
  const history = useAlerts(volcano?.id ?? null, "resolved", 50);
  const types = useEventTypes();
  const main = usePermissions(catalogueResource(MAIN), ["events.alerts.acknowledge"]);
  const platform = usePlatformPermissions(["events.alertRouting.test"]);
  useEventStream(volcano?.id ?? null);
  const tz = useDisplayZone(volcano?.timezone);
  const [all, setAll] = useState(false);

  if (volcanoes.isPending) return <Loading label={t("loading")} />;
  if (volcanoes.isError) return <ErrorState error={volcanoes.error} onRetry={() => volcanoes.refetch()} />;
  if (missing) return <VolcanoMissing volcano={missing} app={t("appName")} headingLevel={1} />;
  if (!volcano) return <EmptyState headingLevel={1} title={t("noVolcano")} description={t("noVolcanoBody")} />;

  const alerts = [...(firing.data ?? [])].sort((a, b) => ORDER[severityOf(a.severity)] - ORDER[severityOf(b.severity)]);
  const known = new Map((rules.data ?? []).map((r) => [r.id, r]));
  // The alert carries what its rule had, so it still shows when the rule is gone or the rules cannot be read.
  const fired = alerts.map((a) => ({ alert: a, rule: known.get(a.rule_id) ?? { ...a, id: a.rule_id, ratio: a.threshold ? a.value / a.threshold : 0 } }));
  const firingIds = new Set(alerts.map((a) => a.rule_id));
  const closeness = (r: RuleStatus) => (r.state === "firing" ? Infinity : Number.isFinite(r.ratio) ? r.ratio : 0);
  const quiet = (rules.data ?? []).filter((r) => !firingIds.has(r.id)).sort((a, b) => (closeness(b) > closeness(a) ? 1 : closeness(b) < closeness(a) ? -1 : 0));
  const shown = all ? quiet : quiet.slice(0, QUIET);
  const row = (rule: RuleRowProps["rule"], alert?: Alert) => <RuleRow key={alert?.id ?? rule.id} rule={rule} alert={alert} types={types.data} tz={tz} canAck={main.can("events.alerts.acknowledge")} />;

  return (
    <>
      <PageHeader
        title={t("alertsTitle")}
        description={t("alertsDescription")}
        meta={
          firing.isSuccess &&
          (alerts.length > 0 ? (
            <span className={clsx("font-semibold", SEVERITY_STYLE[severityOf(alerts[0]!.severity)].text)}>{t("bannerFiring", { count: alerts.length })}</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-ok"><Check aria-hidden className="size-4" />{t("alertsNoneFiring")}</span>
          ))
        }
      />
      <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
        {firing.isError && <ErrorState error={firing.error} onRetry={() => firing.refetch()} />}
        <Card className="@container">
          <CardHeader title={t("alertsRules")} />
          <div className="px-1 pb-3">
            {fired.length > 0 && <ul className="mb-1 flex flex-col gap-1">{fired.map((x) => row(x.rule, x.alert))}</ul>}
            {rules.isError ? (
              <div className="px-3"><ErrorState error={rules.error} onRetry={() => rules.refetch()} /></div>
            ) : rules.isPending ? (
              <Loading label={t("loading")} />
            ) : rules.data.length === 0 && fired.length === 0 ? (
              <EmptyState title={t("alertsNoRules")} description={t("alertsNoRulesBody")} />
            ) : shown.length > 0 && (
              <ul className="flex flex-col">{shown.map((r) => row(r))}</ul>
            )}
            {quiet.length > shown.length && (
              <div className="px-3 pt-1">
                <Button size="sm" variant="ghost" onClick={() => setAll(true)}>{t("alertsMoreRules", { count: quiet.length - shown.length })}</Button>
              </div>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title={t("alertsHistory")} />
          {history.isError ? (
            <div className="px-4 pb-4"><ErrorState error={history.error} onRetry={() => history.refetch()} /></div>
          ) : history.isPending ? (
            <Loading label={t("loading")} />
          ) : history.data.length === 0 ? (
            <p className="px-[min(1rem,var(--d-pad))] pb-4 text-sm text-fg-muted">{t("alertsHistoryEmpty")}</p>
          ) : (
            <History alerts={history.data} tz={tz} />
          )}
        </Card>
        <Routing canTest={platform.can("events.alertRouting.test")} />
      </div>
    </>
  );
}

function History({ alerts, tz }: { alerts: Alert[]; tz: string }) {
  const t = useT(pickerMessages);
  const { rows, pager } = usePaged(alerts, "", 25);
  return (
    <>
      <div className="[&_td]:whitespace-nowrap">
        <Table label={t("alertsHistory")}>
          <thead>
            <tr>
              <Th>{t("colRule")}</Th>
              <Th>{t("colStarted", { zone: zoneLabel(tz) })}</Th>
              <Th align="right">{t("colLasted")}</Th>
              <Th align="right">{t("colPeak")}</Th>
              <Th>{t("colAcknowledged")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const sev = SEVERITY_STYLE[severityOf(a.severity)];
              const lasted = a.resolved_at ? (Date.parse(a.resolved_at) - Date.parse(a.started_at)) / 1000 : null;
              return (
                <tr key={a.id}>
                  <Td>
                    <span className="inline-flex items-center gap-2">
                      <sev.Icon aria-hidden className={clsx("size-4", sev.text)} />
                      <span className="font-medium">{a.display_name}</span>
                    </span>
                  </Td>
                  <Td>{formatInstant(Date.parse(a.started_at), tz, false)}</Td>
                  <Td align="right">{lasted !== null ? formatDuration(lasted) : "–"}</Td>
                  <Td align="right">{formatMeasure(a.measure, a.peak)}</Td>
                  <Td className="text-xs text-fg-muted">{a.acknowledged_by || "–"}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </div>
      {alerts.length > 25 && <Pager {...pager} noun={t("alertsNoun")} />}
    </>
  );
}
