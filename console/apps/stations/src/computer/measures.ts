import type { ComputerHistory, DiskForecast, StationComputer } from "@openkaldera/sdk";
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

/** Days until the disk is full, from which that is worth a look and a problem. They raise alarms too (platform/cmd/device/disk_forecast.go). */
const FULL_IN: [late: number, stopped: number] = [7, 2];

/** The disk by how full it is or how soon it will be, whichever is worse. */
export function diskState(value: number | null, forecast: DiskForecast | null): Freshness {
  const now = partState("disk", value);
  if (!forecast || now === "stopped") return now;
  const [late, stopped] = FULL_IN;
  return forecast.days <= stopped ? "stopped" : forecast.days <= late ? "late" : now;
}

export function computerTroubles(c: Measured, forecast: DiskForecast | null): { part: ComputerPart; state: Freshness }[] {
  return COMPUTER_PARTS.map((part) => ({ part, state: part === "disk" ? diskState(measure(c, part), forecast) : partState(part, measure(c, part)) })).filter((p) => p.state === "late" || p.state === "stopped");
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
