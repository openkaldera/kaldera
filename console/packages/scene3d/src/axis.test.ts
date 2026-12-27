import { expect, it } from "vitest";
import { niceStep, ticks } from "./axis";

it("makes round ticks and steps", () => {
  expect(niceStep(10)).toBe(2);
  expect(niceStep(0)).toBe(1);
  expect(ticks(-3, 3, 6)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
});
