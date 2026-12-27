import { formatNumber } from "@openkaldera/app-sdk";
import { useQc, useSohHistory } from "@openkaldera/sdk";
import { Card, CardHeader, Loading, MassPositionBars, Sparkline } from "@openkaldera/ui";
import { useForecasts } from "../api/client";
import type { NodeState } from "../api/schemas";
import { useTT } from "../shared/condition";
import { ForecastChart, metricText } from "../shared/ForecastChart";
import { metricItems } from "../network/NodePanel";

/** Condition now (or as replayed), the trends ahead with their limits, and QC's last day of state of health. */
export function ConditionTab({ id, qcStation, state, asOf, where }: { id: string; qcStation: string; state: NodeState | undefined; asOf: boolean; where: string }) {
  const t = useTT();
  const fc = useForecasts(id);
  const qc = useQc();
  const soh = useSohHistory(asOf ? null : qcStation, 24);
  const live = qc.data?.soh.find((s) => s.station === qcStation);
  const limits = qc.data?.limits;
  const m = state?.metrics;
  const items = metricItems(t, state);
  const forecasts = fc.data ?? [];
  const mass = live && !asOf ? Object.entries(live.mass_position_pct) : [];
  const readings = (
    <Card>
      <CardHeader title={t("condNow")} description={asOf ? t("condAsOf") : undefined} />
      <div className={forecasts.length ? "flex flex-col gap-6 px-4 pb-4" : "grid gap-x-10 gap-y-6 px-4 pb-4 lg:grid-cols-3"}>
        {items.length > 0 && (
          <dl className="flex flex-col gap-1.5 text-sm">
            {items.map((x) => (
              <div key={x.label} className="flex items-baseline justify-between gap-3">
                <dt className="text-fg-muted">{x.label}</dt>
                <dd className="font-medium tabular-nums text-fg">{x.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {mass.length > 0 ? (
          <section>
            <h3 className="mb-2 text-xs font-medium text-fg-muted">{t("condMass")}</h3>
            <MassPositionBars
              warnPct={limits?.mass_position_warning_pct ?? null}
              items={mass.map(([component, pct]) => ({ component, pct, state: limits?.mass_position_warning_pct && Math.abs(pct) >= limits.mass_position_warning_pct ? "late" : "ok" }))}
            />
          </section>
        ) : (m?.mass_max_pct ?? null) === null ? (
          <p className="text-sm text-fg-muted">{t("condNoMass")}</p>
        ) : null}
        {!asOf && (
          <section>
            <h3 className="mb-2 text-xs font-medium text-fg-muted">{t("condLastDay")}</h3>
            {soh.isPending ? (
              <Loading label={t("loading")} />
            ) : (soh.data ?? []).length === 0 ? (
              <p className="text-sm text-fg-muted">{t("condNoSoh")}</p>
            ) : (
              <div className="flex flex-col gap-2 text-sm text-fg-muted">
                <div className="flex items-center justify-between gap-3">{t("mBattery")}<Sparkline label={t("mBattery")} values={soh.data!.map((s) => s.battery_v)} formatValue={(v) => t("unitV", { v: formatNumber(v, { maximumFractionDigits: 2 }) })} /></div>
                <div className="flex items-center justify-between gap-3">{t("mTemperature")}<Sparkline label={t("mTemperature")} tone="muted" values={soh.data!.map((s) => s.temperature_c)} formatValue={(v) => t("unitC", { v: formatNumber(v, { maximumFractionDigits: 1 }) })} /></div>
              </div>
            )}
          </section>
        )}
      </div>
    </Card>
  );
  if (fc.isPending) return <Loading label={t("loading")} />;
  if (forecasts.length === 0)
    return (
      <div className="flex flex-col gap-[var(--d-gap)]">
        {readings}
        <p className="text-sm text-fg-muted">{t("forecastsNoneHint")}</p>
      </div>
    );
  return (
    <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Card>
        <CardHeader title={t("forecastsCardTitle")} />
        <div className="flex flex-col gap-6 px-4 pb-4">
          {forecasts.map((f, i) => (
            <figure key={f.id} className="min-w-0">
              <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-fg">{t("fcTitle", { metric: metricText(t, f), unit: f.unit })}</span>
                <span className="text-xs text-fg-muted">{t("fcSlope", { v: formatNumber(f.slope_per_day, { maximumFractionDigits: 3, signDisplay: "exceptZero" }), unit: f.unit, pct: Math.round(f.confidence * 100) })}</span>
              </figcaption>
              <ForecastChart forecast={f} where={where} height={i === 0 ? 260 : 180} />
            </figure>
          ))}
        </div>
      </Card>
      {readings}
    </div>
  );
}
