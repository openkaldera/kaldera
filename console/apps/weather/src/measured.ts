import type { Hour, Reading } from "./api";
import { HOUR, turn, windAt } from "./model";

export const STEP = 600_000;

/** The air at one time and place; toward is where the wind blows to. */
export type Air = { speed: number | null; toward: number | null; temperature: number | null };

/** How much colder the air is per metre up, °C. */
const LAPSE = 0.0065;

/**
 * The forecast air at a station's height; near the ground at the volcano when the height is unknown. The temperature is
 * the one near the ground at the volcano, moved to the station's height: free air has no warm day and cold night.
 */
export function forecastAir(h: Hour, elevationM: number | null, volcanoM: number | null): Air {
  const wind = elevationM === null ? null : windAt(h.levels, elevationM);
  return {
    speed: wind?.speed ?? h.speed_ms,
    toward: wind?.toward ?? (h.direction_deg === null ? null : turn(h.direction_deg + 180)),
    temperature: h.temperature_c === null || elevationM === null || volcanoM === null ? h.temperature_c : h.temperature_c + LAPSE * (volcanoM - elevationM),
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Where winds blow to together, as the sum of their vectors; null when they cancel out. */
export function meanToward(winds: { speed: number; toward: number }[]): number | null {
  const u = winds.reduce((s, w) => s + w.speed * Math.sin(rad(w.toward)), 0);
  const v = winds.reduce((s, w) => s + w.speed * Math.cos(rad(w.toward)), 0);
  return Math.hypot(u, v) < 1e-6 ? null : turn((Math.atan2(u, v) * 180) / Math.PI);
}

/** The air measured in the hour around a time; a quantity needs two thirds of the hour. */
export function measuredAir(records: Reading[], at: number): Air {
  const near = records.filter((r) => Date.parse(r.at) >= at - HOUR / 2 && Date.parse(r.at) < at + HOUR / 2);
  const enough = (xs: number[]) => (xs.length >= 4 ? mean(xs) : null);
  const winds = near.flatMap((r) => (r.speed_ms === null || r.direction_deg === null ? [] : [{ speed: r.speed_ms, toward: turn(r.direction_deg + 180) }]));
  return {
    speed: enough(near.flatMap((r) => r.speed_ms ?? [])),
    toward: winds.length >= 4 ? meanToward(winds) : null,
    temperature: enough(near.flatMap((r) => r.temperature_c ?? [])),
  };
}

export type RainBin = { from: number; measured: number | null; forecast: number | null };

/** Rain in steps of some hours. A forecast hour's rain fell in the hour before its time. */
export function rainBins(records: Reading[], hours: Hour[], from: number, to: number, stepH: number): RainBin[] {
  const add = (sum: number | null, v: number | null) => (v === null ? sum : (sum ?? 0) + v);
  const bins: RainBin[] = Array.from({ length: Math.ceil((to - from) / (stepH * HOUR)) }, (_, i) => ({ from: from + i * stepH * HOUR, measured: null, forecast: null }));
  const at = (ms: number) => bins[Math.floor((ms - from) / (stepH * HOUR))];
  for (const r of records) {
    const b = at(Date.parse(r.at));
    if (b) b.measured = add(b.measured, r.rain_mm);
  }
  for (const h of hours) {
    const b = at(Date.parse(h.at) - HOUR);
    if (b) b.forecast = add(b.forecast, h.rain_mm);
  }
  return bins;
}

export type Pair = { measured: number; forecast: number; hours: number };
export type Comparison = { speed: Pair | null; toward: Pair | null; temperature: Pair | null; rain: Pair | null };

/** Forecast against measured over the hours that have both: means, the mean direction, and the rain of those hours. */
export function compare(records: Reading[], hours: Hour[], elevationM: number | null, volcanoM: number | null): Comparison {
  const air = hours.map((h) => ({ m: measuredAir(records, Date.parse(h.at)), f: forecastAir(h, elevationM, volcanoM) }));
  const means = (k: "speed" | "temperature"): Pair | null => {
    const both = air.filter((a) => a.m[k] !== null && a.f[k] !== null);
    return both.length ? { measured: mean(both.map((a) => a.m[k]!))!, forecast: mean(both.map((a) => a.f[k]!))!, hours: both.length } : null;
  };
  const windy = air.filter((a) => a.m.speed !== null && a.m.toward !== null && a.f.speed !== null && a.f.toward !== null);
  const side = (k: "m" | "f") => meanToward(windy.map((a) => ({ speed: a[k].speed!, toward: a[k].toward! })));
  const measured = side("m");
  const forecast = side("f");
  const wet = hours.flatMap((h) => {
    const end = Date.parse(h.at);
    const rain = records.filter((r) => r.rain_mm !== null && Date.parse(r.at) >= end - HOUR && Date.parse(r.at) < end).map((r) => r.rain_mm!);
    return rain.length >= 5 && h.rain_mm !== null ? [{ m: rain.reduce((a, b) => a + b, 0), f: h.rain_mm }] : [];
  });
  return {
    speed: means("speed"),
    toward: measured === null || forecast === null ? null : { measured, forecast, hours: windy.length },
    temperature: means("temperature"),
    rain: wet.length ? { measured: wet.reduce((s, x) => s + x.m, 0), forecast: wet.reduce((s, x) => s + x.f, 0), hours: wet.length } : null,
  };
}

/** The turn from one direction to another, −180 to 180: positive is clockwise. */
export const turnBetween = (from: number, to: number) => turn(to - from + 180) - 180;

/** Round axis values that cover low to high. */
export function axisTicks(low: number, high: number): number[] {
  const span = Math.max(high - low, 0.5);
  const raw = span / 3;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * size).find((s) => s >= raw)!;
  const first = Math.floor(low / step);
  const last = Math.max(first + 1, Math.ceil(high / step));
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}
