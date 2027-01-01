import { describe, expect, it } from "vitest";
import type { StreamInfo } from "@openkaldera/sdk";
import { archiveRows, cliCommand, clipSpans, commandNames, dataMarks, DAY, firstStation, fitsOneFile, gapMarks, HOUR, previewWindow, rangeProblem } from "./model";

const T = Date.UTC(2027, 0, 1);
const stream = (channel: string): StreamInfo => ({ sid: `FDSN:XX_ST01_00_${channel.split("").join("_")}`, network: "XX", station: "ST01", location: "00", channel, kind: "waveform", sample_rate: 100, sensor: "" });
const iso = (t: number) => new Date(t).toISOString();

describe("the archive's coverage", () => {
  it("keeps the part of each span inside the period, in order and joined", () => {
    expect(clipSpans([{ start: 5, end: 8 }, { start: -4, end: 2 }, { start: 1, end: 3 }, { start: 20, end: 30 }], 0, 10)).toEqual([{ start: 0, end: 3 }, { start: 5, end: 8 }]);
  });

  it("gives each stream its share of the period and its breaks, and keeps streams without data", () => {
    const found = [{ network: "XX", station: "ST01", location: "00", channel: "HHZ", timespans: [[iso(T - HOUR), iso(T + 6 * HOUR)], [iso(T + 12 * HOUR), iso(T + DAY)]] as [string, string][] }];
    const rows = archiveRows([stream("HHZ"), stream("HHE")], found, T, T + DAY);
    expect(rows.map((r) => [r.name, r.covered, r.gaps])).toEqual([["XX.ST01.00.HHE", 0, 0], ["XX.ST01.00.HHZ", 0.75, 1]]);
  });

  it("draws a short gap wide enough to see, and not the minutes still on their way", () => {
    const marks = gapMarks([{ start: T, end: T + 12 * HOUR }, { start: T + 12 * HOUR + 1000, end: T + DAY - 60_000 }], T, T + DAY, 0.01);
    expect(marks).toHaveLength(1);
    expect(marks[0]!.end - marks[0]!.start).toBeCloseTo(0.01);
    expect(gapMarks([], T, T + DAY)).toEqual([{ start: 0, end: 1 }]);
    expect(gapMarks([{ start: T, end: T + 12 * HOUR }], T, T + DAY)[0]!.start).toBeCloseTo(0.5, 2);
  });

  it("draws a short gap in full data, and a little data in an empty period", () => {
    const full = dataMarks([{ start: T, end: T + 12 * HOUR }, { start: T + 12 * HOUR + 1000, end: T + DAY }], T, T + DAY, 0.01);
    expect(full).toHaveLength(2);
    expect(full[1]!.start - full[0]!.end).toBeCloseTo(0.01);
    const last = dataMarks([{ start: T + DAY - 1000, end: T + DAY }], T, T + DAY, 0.01);
    expect(last).toHaveLength(1);
    expect(last[0]!.end - last[0]!.start).toBeCloseTo(0.01);
    expect(last[0]!.end).toBe(1);
    expect(dataMarks([], T, T + DAY)).toEqual([]);
    expect(dataMarks([{ start: T, end: T + DAY }], T, T + DAY)).toEqual([{ start: 0, end: 1 }]);
  });

  it("opens with a station that records fast, not a status channel", () => {
    expect(firstStation([{ ...stream("LYC"), station: "GWA", sample_rate: 1 }, stream("HHZ")])).toBe("ST01");
    expect(firstStation([])).toBeUndefined();
  });
});

describe("the archive's period", () => {
  it("is refused when it ends before it starts or is longer than a year", () => {
    expect(rangeProblem(T, T)).toBe("order");
    expect(rangeProblem(NaN, T)).toBe("order");
    expect(rangeProblem(T, T + 367 * DAY)).toBe("long");
    expect(rangeProblem(T, T + 366 * DAY)).toBeNull();
    expect(fitsOneFile(T, T + 31 * DAY)).toBe(true);
    expect(fitsOneFile(T, T + 31 * DAY + 1)).toBe(false);
  });

  it("previews a short period whole and a long one by the day in the chosen zone", () => {
    expect(previewWindow(T, T, T + 6 * HOUR, "UTC")).toEqual({ start: T, end: T + 6 * HOUR });
    // Midnight in Jakarta is 17:00 UTC.
    expect(previewWindow(T + 2 * DAY, T, T + 7 * DAY, "Asia/Jakarta")).toEqual({ start: T + DAY + 17 * HOUR, end: T + 2 * DAY + 17 * HOUR });
    expect(previewWindow(T, T, T + 7 * DAY, "Asia/Jakarta")).toEqual({ start: T, end: T + 17 * HOUR });
  });

  it("gives the command for the same data", () => {
    expect(cliCommand(["XX.ST01.00.HHZ", "XX.ST02.00.HHZ"], T, T + 60 * DAY, "miniseed")).toBe(
      "kaldera waveforms download XX.ST01.00.HHZ XX.ST02.00.HHZ --from 2027-01-01T00:00:00Z --to 2027-03-02T00:00:00Z --format miniseed",
    );
  });

  it("names a whole station once, and the streams of a partly chosen one", () => {
    const other = { ...stream("HHZ"), sid: "FDSN:XX_ST02_00_H_H_Z", station: "ST02" };
    const all = [stream("HHE"), stream("HHZ"), other];
    expect(commandNames(all, all)).toEqual(["ST01", "ST02"]);
    expect(commandNames([stream("HHZ"), other], all)).toEqual(["XX.ST01.00.HHZ", "ST02"]);
  });
});
