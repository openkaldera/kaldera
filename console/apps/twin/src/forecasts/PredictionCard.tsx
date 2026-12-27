import { useState } from "react";
import { Link } from "react-router";
import { BatteryWarning, Cable, ChevronDown, ChevronUp, Gauge, HardDrive, type LucideIcon } from "lucide-react";
import { formatDateTime, formatRelative } from "@openkaldera/app-sdk";
import { Badge, Button, buttonClass } from "@openkaldera/ui";
import { useRestorePrediction } from "../api/client";
import type { Forecast, Prediction, PredictionKind } from "../api/schemas";
import { useTT, type TT } from "../shared/condition";
import { ForecastChart } from "../shared/ForecastChart";
import { plannerTaskHref, useBase } from "../shared/links";
import { suggestedTitle } from "../shared/tasks";

const ICON: Record<PredictionKind, LucideIcon> = { battery: BatteryWarning, mass_recentre: Gauge, storage: HardDrive, link: Cable };
const TITLE_KEY = { battery: "predBattery", mass_recentre: "predMass", storage: "predStorage", link: "predLink" } as const;
export const predictionTitle = (t: TT, p: Prediction, where: string) => t(TITLE_KEY[p.kind], { where });
const STATE_KEY = { open: "stateOpen", planned: "statePlanned", dismissed: "stateDismissed", closed: "stateClosed" } as const;
export const predictionStateText = (t: TT, s: Prediction["state"]) => t(STATE_KEY[s]);

export function PredictionCard({ p, forecast, where, canPlan, canUpdate, planReason, onPlan, onDismiss, defaultOpen, linkStation = true }: { p: Prediction; forecast: Forecast | undefined; where: string; canPlan: boolean; canUpdate: boolean; planReason?: string; onPlan: () => void; onDismiss: () => void; defaultOpen?: boolean; linkStation?: boolean }) {
  const t = useTT();
  const base = useBase();
  const restore = useRestorePrediction();
  const [open, setOpen] = useState(!!defaultOpen);
  const Icon = ICON[p.kind];
  const facts = [
    t("predCrosses", { at: formatDateTime(p.crosses_at, { dateStyle: "medium" }) }),
    ...(p.state === "open" ? [t("predDue", { when: formatRelative(p.due) })] : []),
    t("confidencePct", { pct: Math.round(p.confidence * 100) }),
  ];
  return (
    <article id={`prediction-${p.id}`} aria-label={predictionTitle(t, p, where)} className="px-4 py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <Icon aria-hidden className={`mt-0.5 size-4.5 shrink-0 ${p.severity === "fault" ? "text-bad" : "text-warn"}`} />
        <div className="min-w-48 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="type-subheading break-words text-fg">
              {linkStation && p.station ? <Link to={`${base}/stations/${encodeURIComponent(p.station)}`} title={t("predOpenStation", { station: p.station })} className="hover:underline">{predictionTitle(t, p, where)}</Link> : predictionTitle(t, p, where)}
            </h3>
            <Badge tone={p.severity === "fault" ? "bad" : "warn"}>{p.severity === "fault" ? t("sevFault") : t("sevWarning")}</Badge>
            {p.state !== "open" && <Badge tone="neutral">{predictionStateText(t, p.state)}</Badge>}
          </div>
          <p className="mt-0.5 text-sm text-fg-muted">{facts.join(" · ")}</p>
          {p.state === "dismissed" && <p className="mt-1 text-sm text-fg-muted">{t("predDismissedBy", { who: p.dismissed_by, reason: p.dismissed_reason })}</p>}
          {p.state === "planned" && p.task_id && <Link to={plannerTaskHref(p.task_id)} className="mt-1 inline-block text-sm text-link hover:underline">{t("predTask")}</Link>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {forecast && (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={buttonClass("ghost", "sm")}>
              {open ? <ChevronUp aria-hidden className="size-4" /> : <ChevronDown aria-hidden className="size-4" />}
              {open ? t("predHideTrend") : t("predShowTrend")}
            </button>
          )}
          {p.state === "open" && (
            <>
              <Button size="sm" variant="ghost" onClick={onDismiss} disabled={!canUpdate} disabledReason={planReason}>{t("dismiss")}</Button>
              <Button size="sm" variant="secondary" onClick={onPlan} disabled={!canPlan} disabledReason={planReason}>{t("predPlan")}</Button>
            </>
          )}
          {p.state === "dismissed" && (
            <Button size="sm" variant="secondary" loading={restore.isPending} disabled={!canUpdate} disabledReason={planReason} onClick={() => restore.mutate(p.id)}>{t("restore")}</Button>
          )}
        </div>
      </div>
      {forecast && open && (
        <div className="mt-3">
          <ForecastChart forecast={forecast} where={where} />
          <p className="mt-1 text-xs text-fg-muted">{t("predSuggested", { title: suggestedTitle(t, p, where) })}</p>
        </div>
      )}
    </article>
  );
}
