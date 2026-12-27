/** Where a catalogue's events are read. */
import { MAIN } from "../api/catalogues";
import type { Volcano } from "../api/types";
import { zonedDate } from "../shared/range/range";
import { weekSpan, type Activity } from "./activity";
import { PARAM } from "./current";

export function eventsHref(base: string, catalogue: string, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ ...(catalogue === MAIN ? {} : { [PARAM]: catalogue }), ...extra }).toString();
  return `${base}/events${q && `?${q}`}`;
}

/** One week's events, at the volcano that had the most of them. */
export function weekHref(base: string, catalogue: string, activity: Activity, week: number, today: number, volcanoes: Volcano[]): string | null {
  const volcano = volcanoes.find((v) => v.id === activity.weeks[week]!.volcano);
  if (!volcano) return null;
  const { from, to } = weekSpan(week, today);
  return eventsHref(base, catalogue, { volcano: volcano.id, from: zonedDate(from, volcano.timezone), to: zonedDate(to, volcano.timezone) });
}
