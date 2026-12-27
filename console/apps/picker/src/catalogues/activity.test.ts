import { describe, expect, it } from "vitest";
import { gatherWeeks, WEEKS, weekSpan } from "./activity";

const DAY = 86_400_000;
const TODAY = Date.parse("2026-12-26T17:00:00Z");
const bins = (n: number, today = TODAY) => Array.from({ length: n }, (_, i) => new Date(today - (n - 1 - i) * DAY).toISOString());
const part = (volcano: string, counts: Record<string, number[]>) => ({ volcano, timezone: "Asia/Jakarta", bins: bins(Object.values(counts)[0]!.length), counts });

describe("gatherWeeks", () => {
  it("counts back from today: the last seven days are the last week", () => {
    const a = gatherWeeks([part("v1", { VTA: [5, 1, 1, 1, 1, 1, 1, 1] })]);
    expect(a.weeks).toHaveLength(WEEKS);
    expect(a.weeks.slice(-2).map((w) => w.total)).toEqual([5, 7]);
    expect(a).toMatchObject({ total: 12, peak: 7, types: { VTA: 12 } });
  });

  it("leaves out days before the first week, and finds the last day with an event", () => {
    const counts = Array.from({ length: WEEKS * 7 + 1 }, () => 0);
    counts[0] = 9;
    counts[WEEKS * 7 - 2] = 2;
    const a = gatherWeeks([part("v1", { MP: counts })]);
    expect(a.total).toBe(2);
    expect(a.last).toEqual({ day: TODAY - 2 * DAY, timezone: "Asia/Jakarta" });
  });

  it("adds volcanoes together and names the one with the most events in a week", () => {
    const a = gatherWeeks([part("v1", { VTA: [0, 2], VTB: [1, 0] }), part("v2", { VTA: [4, 0] })]);
    expect(a.weeks.at(-1)).toEqual({ total: 7, types: { VTA: 6, VTB: 1 }, volcano: "v2" });
    expect(a.volcanoes).toEqual({ v1: 3, v2: 4 });
  });

  it("is empty, not broken, without events", () => {
    expect(gatherWeeks([])).toMatchObject({ total: 0, peak: 0, last: null });
  });
});

it("a week spans seven days and the last one ends today", () => {
  expect(weekSpan(WEEKS - 1, TODAY)).toEqual({ from: TODAY - 6 * DAY, to: TODAY });
  expect(weekSpan(WEEKS - 2, TODAY).to).toBe(TODAY - 7 * DAY);
});
