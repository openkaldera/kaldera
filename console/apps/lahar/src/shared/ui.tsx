import { clsx } from "clsx";
import { AlertTriangle, CheckCircle2, Eye, Waves, WifiOff, type LucideIcon } from "lucide-react";
import { formatNumber } from "@openkaldera/app-sdk";
import type { AlarmState, DetectorState, GaugeState, PointKind } from "../api/schemas";
import { useLT, type LT } from "./frame";

const ALARM: Record<AlarmState, { icon: LucideIcon; pill: string; text: string; ground: string; fill: string }> = {
  normal: { icon: CheckCircle2, pill: "bg-ok-soft text-ok", text: "text-ok", ground: "bg-surface", fill: "var(--c-ok)" },
  watch: { icon: Eye, pill: "bg-warn-soft text-warn", text: "text-warn", ground: "bg-warn-soft", fill: "var(--c-warn)" },
  warning: { icon: AlertTriangle, pill: "bg-bad-soft text-bad", text: "text-bad", ground: "bg-bad-soft", fill: "var(--c-bad)" },
  flow: { icon: Waves, pill: "bg-bad text-bad-fg", text: "text-bad", ground: "bg-bad-soft", fill: "var(--c-bad)" },
};
export const alarmStyle = (s: AlarmState) => ALARM[s];

export const alarmLabel = (t: LT, s: AlarmState) => t(`alarm_${s}`);

/** An alarm state as icon and words; never colour alone. */
export function AlarmBadge({ state, size = "md" }: { state: AlarmState; size?: "md" | "lg" }) {
  const t = useLT();
  const { icon: Icon, pill } = ALARM[state];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md font-semibold", pill, size === "lg" ? "px-2.5 py-1 text-sm" : "px-2 py-0.5 text-xs")}>
      <Icon aria-hidden className={size === "lg" ? "size-4" : "size-3.5"} />
      {alarmLabel(t, state)}
    </span>
  );
}

export type Marks = { watch: number; warning: number };

export const levelOf = (value: number, marks: Marks | null): AlarmState => (!marks ? "normal" : value >= marks.warning ? "warning" : value >= marks.watch ? "watch" : "normal");

const scaleTop = (value: number, marks: Marks | null) => Math.max((marks?.warning ?? 0) * 1.25, value * 1.05, 1);

/** The bar alone, with ticks at the watch and warning marks; what it says must also stand beside it in words. */
export function ThresholdTrack({ value, marks, max = scaleTop(value, marks) }: { value: number; marks: Marks | null; max?: number }) {
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const state = levelOf(value, marks);
  return (
    <div aria-hidden className="relative h-1.5 rounded-full bg-tonal">
      <div className="absolute inset-y-0 start-0 rounded-full" style={{ width: pct(value), background: state === "normal" ? "var(--lh-rain-3)" : ALARM[state].fill }} />
      {marks && <div className="absolute -inset-y-0.5 w-0.5 bg-warn" style={{ insetInlineStart: pct(marks.watch) }} />}
      {marks && <div className="absolute -inset-y-0.5 w-0.5 bg-bad" style={{ insetInlineStart: pct(marks.warning) }} />}
    </div>
  );
}

/** Where a value sits against its two thresholds. */
export function ThresholdBar({ label, value, watch, warning, unit = "mm" }: { label: string; value: number; watch: number; warning: number; unit?: string }) {
  const t = useLT();
  const marks = { watch, warning };
  const state = levelOf(value, marks);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-fg-muted">{label}</span>
        <span className={clsx("font-semibold tabular-nums", state === "normal" ? "text-fg" : ALARM[state].text)}>
          {formatNumber(value, { maximumFractionDigits: 1 })} {unit}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(scaleTop(value, marks))}
        aria-valuenow={value}
        aria-valuetext={t("thresholdValueText", { value: formatNumber(value, { maximumFractionDigits: 1 }), watch, warning, unit })}
        className="mt-1"
      >
        <ThresholdTrack value={value} marks={marks} />
      </div>
    </div>
  );
}

const DETECTOR: Record<DetectorState, { icon: LucideIcon; cls: string }> = {
  quiet: { icon: CheckCircle2, cls: "text-ok" },
  elevated: { icon: Eye, cls: "text-warn" },
  flow: { icon: Waves, cls: "text-bad" },
  offline: { icon: WifiOff, cls: "text-fg-muted" },
};
export function DetectorBadge({ state }: { state: DetectorState }) {
  const t = useLT();
  const { icon: Icon, cls } = DETECTOR[state];
  return (
    <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium", cls)}>
      <Icon aria-hidden className="size-3.5" />
      {t(`detector_${state}`)}
    </span>
  );
}

const GAUGE: Record<GaugeState, string> = { reporting: "text-ok", late: "text-warn", stopped: "text-bad" };
export function GaugeStateText({ state }: { state: GaugeState }) {
  const t = useLT();
  return <span className={clsx("text-xs font-medium", GAUGE[state])}>{t(`gauge_${state}`)}</span>;
}

export const pointKindLabel = (t: LT, k: PointKind) => t(`point_${k}`);

export const mm = (v: number | null | undefined) => (v === null || v === undefined ? "–" : formatNumber(v, { maximumFractionDigits: 1 }));
export const km = (v: number | null | undefined) => (v === null || v === undefined ? "–" : formatNumber(v, { maximumFractionDigits: 1 }));
export const volume = (v: number | null | undefined) => (v === null || v === undefined ? "–" : formatNumber(v, { notation: "compact", maximumFractionDigits: 1 }));

/** The rain class swatch (ordinal blue ramp); class 0 is dry. */
export const rainFill = (cls: number) => (cls <= 0 ? "var(--c-surface-2)" : `var(--lh-rain-${cls})`);

export function useMinutesText() {
  const t = useLT();
  return (ms: number) => {
    const m = Math.round(Math.abs(ms) / 60_000);
    if (m < 60) return t("minutes", { n: m });
    const h = Math.floor(m / 60);
    return t("hoursMinutes", { h, m: m % 60 });
  };
}

/** When a front reaches a place: passed, still to come, or past its estimated time without a report that it passed. */
export function useEtaText() {
  const t = useLT();
  const minutes = useMinutesText();
  return (a: { eta: string; passed: boolean }, now: number) => {
    if (a.passed) return t("etaPassed");
    const ms = Date.parse(a.eta) - now;
    return t(ms >= 0 ? "etaIn" : "etaDue", { time: minutes(ms) });
  };
}
