/** What each catalogue holds, week by week over the same year, so that catalogues can be read against one another. */
import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { seismicityQuery, type Seismicity } from "../api/seismicity";
import type { Catalogue } from "../api/catalogues";
import type { Volcano } from "../api/types";
import { volcanoesOf } from "./current";

export const WEEKS = 52;
const DAY = 86_400_000;

export type Week = {
  total: number;
  types: Record<string, number>;
  /** The volcano with the most events that week: where a link to the week opens. */
  volcano: string | null;
};

export type Activity = {
  /** Oldest first; the last week ends today. */
  weeks: Week[];
  total: number;
  types: Record<string, number>;
  volcanoes: Record<string, number>;
  /** Events in the fullest week. */
  peak: number;
  /** The last day with an event, as its start in the volcano's zone. */
  last: { day: number; timezone: string } | null;
};

/** The first and last day of a week, as instants within them, counted back from `today`. */
export function weekSpan(week: number, today: number): { from: number; to: number } {
  const to = today - (WEEKS - 1 - week) * 7 * DAY;
  return { from: to - 6 * DAY, to };
}

/** One catalogue's daily counts, over the volcanoes it covers, gathered into weeks. */
export function gatherWeeks(parts: Pick<Seismicity, "volcano" | "timezone" | "bins" | "counts">[]): Activity {
  const weeks: Week[] = Array.from({ length: WEEKS }, () => ({ total: 0, types: {}, volcano: null }));
  const most = weeks.map(() => 0);
  const types: Record<string, number> = {};
  const volcanoes: Record<string, number> = {};
  let last: Activity["last"] = null;
  for (const p of parts) {
    const days = p.bins.map((b) => Date.parse(b));
    const today = days.at(-1);
    if (today === undefined) continue;
    const here = weeks.map(() => 0);
    for (const [type, counts] of Object.entries(p.counts)) {
      counts.forEach((n, i) => {
        const w = WEEKS - 1 - Math.floor(Math.round((today - days[i]!) / DAY) / 7);
        if (!n || w < 0) return;
        const week = weeks[w]!;
        week.total += n;
        week.types[type] = (week.types[type] ?? 0) + n;
        types[type] = (types[type] ?? 0) + n;
        here[w]! += n;
        if (!last || days[i]! > last.day) last = { day: days[i]!, timezone: p.timezone };
      });
    }
    volcanoes[p.volcano] = here.reduce((a, b) => a + b, 0);
    here.forEach((n, w) => {
      if (n > most[w]!) {
        most[w] = n;
        weeks[w]!.volcano = p.volcano;
      }
    });
  }
  return { weeks, total: weeks.reduce((n, w) => n + w.total, 0), types, volcanoes, peak: Math.max(...weeks.map((w) => w.total)), last };
}

/** Each catalogue's activity by id: undefined while it loads, null when it could not be read. */
export function useActivities(list: Catalogue[], volcanoes: Volcano[] | undefined): Map<string, Activity | null | undefined> {
  const end = Math.ceil(Date.now() / 3_600_000) * 3_600_000;
  const pairs = volcanoes ? list.flatMap((c) => volcanoesOf(volcanoes, c).map((v) => ({ catalogue: c.id, volcano: v.id }))) : [];
  const { data, failed } = useQueries({
    queries: pairs.map((p) => ({ ...seismicityQuery({ ...p, start: end - WEEKS * 7 * DAY, end, bin: "day" }), staleTime: 300_000 })),
    combine: (results) => ({ data: results.map((r) => r.data), failed: results.map((r) => r.isError) }),
  });
  const ids = list.map((c) => c.id).join();
  return useMemo(() => {
    const out = new Map<string, Activity | null | undefined>();
    for (const c of list) {
      const mine = pairs.flatMap((p, i) => (p.catalogue === c.id ? [i] : []));
      const parts = mine.flatMap((i) => data[i] ?? []);
      out.set(c.id, !volcanoes ? undefined : mine.some((i) => failed[i]) || mine.length === 0 ? null : parts.length < mine.length ? undefined : gatherWeeks(parts));
    }
    return out;
  }, [ids, volcanoes, data, failed]); // eslint-disable-line react-hooks/exhaustive-deps
}
