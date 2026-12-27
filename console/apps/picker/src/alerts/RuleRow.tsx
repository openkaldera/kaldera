/** One rule as a row: its value against its threshold on a scale shared with the others, and its alert while it fires. */
import clsx from "clsx";
import { useLocale, useT } from "@openkaldera/app-sdk";
import { typeInfo, type Alert, type EventType, type RuleStatus } from "../api";
import { pickerMessages } from "../messages";
import { FiringDetails } from "./FiringDetails";
import { SEVERITY_STYLE, formatMeasure, formatWindow, severityOf } from "./format";

/** The bar spans 0 to 1.5 × the threshold, so that how far past it a value is shows too. */
const SPAN = 1.5;

const SEVERITY_KEY = { critical: "severityCritical", warning: "severityWarning", info: "severityInfo" } as const;

export type RuleRowProps = {
  rule: Pick<RuleStatus, "id" | "display_name" | "types" | "measure" | "window_s" | "threshold" | "severity" | "state" | "value" | "ratio">;
  alert?: Alert;
  types: EventType[] | undefined;
  tz: string;
  canAck: boolean;
};

export function RuleRow({ rule: r, alert, types, tz, canAck }: RuleRowProps) {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const severity = severityOf(r.severity);
  const sev = SEVERITY_STYLE[severity];
  const firing = !!alert || r.state === "firing";
  const ratio = Number.isFinite(r.ratio) ? r.ratio : 0;
  const value = formatMeasure(r.measure, r.value);
  const threshold = formatMeasure(r.measure, r.threshold);
  return (
    <li className={clsx("rounded-lg px-3 py-3", firing && sev.box)}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-8 gap-y-2 @3xl:grid-cols-[16rem_minmax(0,1fr)_11rem]">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
            {firing && <sev.Icon aria-hidden className={clsx("size-4 shrink-0", sev.text)} />}
            <span className="min-w-0 break-words">{r.display_name}</span>
          </h3>
          {firing && <p className={clsx("text-xs font-semibold", sev.text)}>{t("ruleFiring")} · {t(SEVERITY_KEY[severity])}</p>}
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-fg-muted">
            {r.types.map((code) => {
              const info = typeInfo(types, code, locale);
              return (
                <span key={code} title={info.name} className="inline-flex items-center gap-1">
                  <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: info.color }} />
                  {code}
                </span>
              );
            })}
          </p>
        </div>
        <div
          role="meter"
          aria-valuemin={0}
          aria-valuemax={r.threshold * SPAN}
          aria-valuenow={Math.min(r.value, r.threshold * SPAN)}
          aria-label={t("ruleGauge", { name: r.display_name, value, threshold, percent: Math.round(ratio * 100) })}
          className="relative order-last col-span-2 h-4 @3xl:order-none @3xl:col-span-1"
        >
          <div className={clsx("absolute inset-x-0 top-1 h-2 overflow-hidden rounded-full", firing ? "bg-surface" : "bg-surface-2")}>
            <div className={clsx("h-full rounded-full", firing ? sev.bar : ratio >= 0.7 ? "bg-warn" : "bg-accent")} style={{ width: `${Math.max(0, Math.min(1, ratio / SPAN)) * 100}%` }} />
          </div>
          <div aria-hidden className="absolute inset-y-0 w-0.5 bg-fg" style={{ left: `${100 / SPAN}%` }} />
        </div>
        <p className="text-end">
          <span className={clsx("type-figure text-fg", firing ? "text-2xl" : "text-lg")}>{value}</span>
          <span className="block text-xs tabular-nums text-fg-muted">{t("ruleOf", { threshold, window: formatWindow(r.window_s) })}</span>
        </p>
      </div>
      {alert && <FiringDetails alert={alert} tz={tz} canAck={canAck} />}
    </li>
  );
}
