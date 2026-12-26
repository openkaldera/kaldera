import { wallInstant, wallTime } from "@openkaldera/app-sdk";
import type { Priority, Settings } from "../api/schemas";

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** A wall-clock date and time in a zone ("2026-12-01", "07:30") as epoch milliseconds. */
export const zonedToEpoch = (date: string, time: string, tz: string): number => wallInstant(`${date}T${time}`, tz);

/** Epoch milliseconds as the wall-clock date and time in a zone. */
export function epochToZoned(ms: number, tz: string): { date: string; time: string } {
  const wall = wallTime(ms, tz);
  return { date: wall.slice(0, 10), time: wall.slice(11, 16) };
}

/** The policy's zones to act on: an empty one is the observatory's. */
export const quietHours = (s: Settings): Settings["quiet_hours"] => ({ ...s.quiet_hours, timezone: s.quiet_hours.timezone || s.observatory_timezone });
export const defaultZone = (s: Settings): string => s.default_timezone || s.observatory_timezone;

/** Warnings and emergencies go out at any hour; routine messages and advisories wait for the quiet hours to end. */
export const overridesQuietHours = (p: Priority) => p === "warning" || p === "emergency";

/** When a message due at `at` may leave: `at` itself, or the end of the quiet hours it falls in. */
export function releaseTime(at: number, q: Settings["quiet_hours"], priority: Priority): number {
  if (!q.enabled || overridesQuietHours(priority)) return at;
  const { date, time } = epochToZoned(at, q.timezone);
  const local = minutes(time);
  const s = minutes(q.start);
  const e = minutes(q.end);
  const inside = s <= e ? local >= s && local < e : local >= s || local < e;
  if (!inside) return at;
  const day = new Date(Date.parse(`${date}T00:00Z`) + (local >= e ? 86_400_000 : 0)).toISOString().slice(0, 10);
  return Math.max(at, zonedToEpoch(day, q.end, q.timezone));
}
