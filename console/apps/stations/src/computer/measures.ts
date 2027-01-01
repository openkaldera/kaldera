import type { ComputerHistory, StationComputer } from "@openkaldera/sdk";
import type { ChartSeries, Freshness } from "@openkaldera/ui";

export const COMPUTER_PARTS = ["cpu", "memory", "disk", "temperature"] as const;
export type ComputerPart = (typeof COMPUTER_PARTS)[number];

/**
 * From where a part needs a look, and from where it is a problem. Small computers slow down from about 80 °C. Disk and
 * temperature also raise alarms from these values (platform/cmd/device/computer_alarms.go).
 */
const LIMITS: Record<ComputerPart, [late: number, stopped: number]> = { cpu: [95, Infinity], memory: [90, 97], disk: [90, 97], temperature: [80, 90] };

type Measured = Pick<StationComputer, "cpu_percent" | "memory_used" | "memory_total" | "disk_used" | "disk_total" | "temperature_c">;

const share = (used: number | null, total: number | null) => (used === null || !total ? null : (100 * used) / total);

/** A part's figure: percent of what there is, or degrees Celsius. Null when not measured. */
export function measure(c: Measured, part: ComputerPart): number | null {
  if (part === "cpu") return c.cpu_percent;
  if (part === "temperature") return c.temperature_c;
  return part === "memory" ? share(c.memory_used, c.memory_total) : share(c.disk_used, c.disk_total);
}

export function partState(part: ComputerPart, value: number | null): Freshness {
  if (value === null) return "unknown";
  const [late, stopped] = LIMITS[part];
  return value >= stopped ? "stopped" : value >= late ? "late" : "ok";
}

export function computerTroubles(c: Measured): { part: ComputerPart; state: Freshness }[] {
  return COMPUTER_PARTS.map((part) => ({ part, state: partState(part, measure(c, part)) })).filter((p) => p.state === "late" || p.state === "stopped");
}

/** One part's history for a chart, broken where the station did not report; null without a measurement. */
export function computerSeries({ samples, step_seconds: step }: ComputerHistory, part: ComputerPart): ChartSeries | null {
  const points = samples.flatMap((s) => {
    const v = measure(s, part);
    return v === null ? [] : [{ t: Date.parse(s.time) / 1000, v }];
  });
  if (points.length === 0) return null;
  const values = Float64Array.from(points, (p) => p.v);
  const gaps = points.flatMap((p, i) => {
    const before = points[i - 1];
    return before && p.t - before.t > 2 * step ? [{ start: before.t + step, end: p.t }] : [];
  });
  return { t: Float64Array.from(points, (p) => p.t), min: values, max: values, decimated: false, gaps };
}

/**
 * When the disk is full if it keeps filling as it did over the history: whole days from the last sample, or null when
 * it does not fill, the history is under six hours, or that is over 90 days away.
 */
export function daysUntilFull({ samples }: ComputerHistory): number | null {
  const points = samples.filter((s) => s.disk_used !== null && s.disk_total).map((s) => ({ t: Date.parse(s.time) / 86_400_000, used: s.disk_used!, total: s.disk_total! }));
  const last = points.at(-1);
  if (!last || last.t - points[0]!.t < 0.25) return null;
  const mean = (f: (p: (typeof points)[number]) => number) => points.reduce((n, p) => n + f(p), 0) / points.length;
  const t = mean((p) => p.t);
  const used = mean((p) => p.used);
  const perDay = points.reduce((n, p) => n + (p.t - t) * (p.used - used), 0) / points.reduce((n, p) => n + (p.t - t) ** 2, 0);
  const days = (last.total - last.used) / perDay;
  return perDay > 0 && days <= 90 ? Math.floor(days) : null;
}
