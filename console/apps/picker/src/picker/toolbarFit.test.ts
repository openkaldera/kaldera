import { describe, expect, it } from "vitest";
import { toolsToHide, type FitItem } from "./toolbarFit";

const items: FitItem[] = [
  { id: "channel", width: 176, listed: false },
  { id: "hours", width: 70, rank: 3, listed: true },
  { id: "filter", width: 110, rank: 5, listed: true },
  { id: "live", width: 30, rank: 1, end: true, listed: false },
  { id: "amplitude", width: 48, rank: 4, end: true, listed: true },
];
const at = (room: number) => toolsToHide(items, { room, gap: 4, more: 24 });

describe("toolsToHide", () => {
  it("keeps everything while it fits exactly", () => {
    expect(at(446)).toEqual([]);
  });

  it("drops an unlisted tool without making room for the More button", () => {
    expect(at(445)).toEqual(["live"]);
    expect(at(416)).toEqual(["live"]);
  });

  it("counts the More button once a listed tool leaves, and goes on by rank", () => {
    expect(at(415)).toEqual(["hours", "live"]);
    expect(at(365)).toEqual(["hours", "live", "amplitude"]);
  });

  it("never drops a tool without a rank", () => {
    expect(at(50)).toEqual(["hours", "filter", "live", "amplitude"]);
  });
});
