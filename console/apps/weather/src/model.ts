import type { Hour, Level } from "./api";

export const HOUR = 3_600_000;

/** Wind at one height: its speed and where it blows to, degrees from north. */
export type Wind = { speed: number; toward: number };

const rad = (deg: number) => (deg * Math.PI) / 180;
export const turn = (deg: number) => ((deg % 360) + 360) % 360;

const vector = (l: Level) => ({ u: -l.speed_ms * Math.sin(rad(l.direction_deg)), v: -l.speed_ms * Math.cos(rad(l.direction_deg)) });

/** The wind between two levels, averaged as a vector; the lowest level's under it, none over the highest. */
export function windAt(levels: Level[], heightM: number): Wind | null {
  const top = levels.at(-1);
  if (!top || heightM > top.height_m) return null;
  const i = levels.findIndex((l) => heightM <= l.height_m);
  const above = levels[i]!;
  const below = levels[i - 1];
  const b = vector(above);
  const a = below ? vector(below) : b;
  const f = below ? (heightM - below.height_m) / (above.height_m - below.height_m) : 1;
  const u = a.u + (b.u - a.u) * f;
  const v = a.v + (b.v - a.v) * f;
  return { speed: Math.hypot(u, v), toward: turn((Math.atan2(u, v) * 180) / Math.PI) };
}

const DIRS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type Dir = (typeof DIRS)[number];
export const compass = (deg: number): Dir => DIRS[Math.round(turn(deg) / 45) % 8]!;

/** Speed classes, m/s: each is drawn darker than the one before. */
export const SPEEDS = [0, 5, 10, 20, 30] as const;
export const speedClass = (ms: number): number => SPEEDS.reduce<number>((k, from, i) => (ms >= from ? i : k), 0);

/** The height in hundreds of feet, as pilots name it, to the nearest ten; none over FL600, where no airliner flies. */
export const flightLevel = (heightM: number): string | null => {
  const fl = Math.round(heightM / 304.8) * 10;
  return fl > 600 ? null : `FL${String(fl).padStart(3, "0")}`;
};

/** The hour nearest a time, when one is within an hour of it. */
export function hourAt(hours: Hour[], ms: number): Hour | null {
  const best = hours.reduce<Hour | null>((b, h) => (!b || Math.abs(Date.parse(h.at) - ms) < Math.abs(Date.parse(b.at) - ms) ? h : b), null);
  return best && Math.abs(Date.parse(best.at) - ms) <= HOUR ? best : null;
}

/** Rain from a time over the hours after it; null when the forecast does not reach that far. */
export function rainAfter(hours: Hour[], from: number, span: number): number | null {
  const inside = hours.filter((h) => Date.parse(h.at) > from && Date.parse(h.at) <= from + span);
  if (inside.length < span / HOUR - 1 || inside.some((h) => h.rain_mm === null)) return null;
  return inside.reduce((s, h) => s + h.rain_mm!, 0);
}
