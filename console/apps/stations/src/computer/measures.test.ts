import { expect, it } from "vitest";
import type { ComputerHistory } from "@openkaldera/sdk";
import { computerSeries, computerTroubles, daysUntilFull, measure } from "./measures";

const none = { cpu_percent: null, memory_used: null, memory_total: null, disk_used: null, disk_total: null, temperature_c: null, agent_memory: null };
const sample = (minutes: number, over: Partial<ComputerHistory["samples"][number]> = {}) => ({ ...none, time: new Date(Date.UTC(2027, 0, 1) + minutes * 60_000).toISOString(), ...over });

it("gives memory and disk as a share, and nothing for what is not measured", () => {
  expect(measure({ ...none, memory_used: 1, memory_total: 4 }, "memory")).toBe(25);
  expect([measure(none, "disk"), measure(none, "cpu"), computerTroubles(none)]).toEqual([null, null, []]);
});

it("tells what needs a look from what is a problem", () => {
  expect(computerTroubles({ ...none, cpu_percent: 99, memory_used: 97, memory_total: 100, disk_used: 91, disk_total: 100, temperature_c: 60 })).toEqual([
    { part: "cpu", state: "late" },
    { part: "memory", state: "stopped" },
    { part: "disk", state: "late" },
  ]);
});

it("breaks the line where the station did not report", () => {
  const s = computerSeries({ step_seconds: 60, samples: [0, 1, 10].map((m) => sample(m, { cpu_percent: m })) }, "cpu")!;
  expect([...s.max]).toEqual([0, 1, 10]);
  expect(s.gaps).toEqual([{ start: s.t[1]! + 60, end: s.t[2] }]);
  expect(computerSeries({ step_seconds: 60, samples: [sample(0)] }, "cpu")).toBeNull();
});

it("says when a filling disk is full, and only from enough history", () => {
  const filling = (minutes: number[], perDay: number) => ({ step_seconds: 3600, samples: minutes.map((m) => sample(m, { disk_used: 50 + (perDay * m) / 1440, disk_total: 100 })) });
  expect(daysUntilFull(filling([0, 720, 1440], 10))).toBe(4);
  expect(daysUntilFull(filling([0, 60], 10))).toBeNull();
  expect(daysUntilFull(filling([0, 720, 1440], 0))).toBeNull();
  expect(daysUntilFull(filling([0, 720, 1440], -5))).toBeNull();
  expect(daysUntilFull(filling([0, 720, 1440], 0.1))).toBeNull();
});
