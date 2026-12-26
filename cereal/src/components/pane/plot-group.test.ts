import { expect, it } from "vitest";
import { sharedRange } from "./plot-group";

const span = (first: number, last: number, full = false) => ({ first, last, full });

it("shows all times of charts that dropped nothing", () => {
  expect(sharedRange([span(100, 900), span(500, 1000)])).toEqual([100, 1000]);
});

it("starts where charts that dropped samples still have data", () => {
  expect(sharedRange([span(0, 1000), span(700, 990, true), span(400, 995, true)])).toEqual([700, 1000]);
});

it("makes room for a single time, and needs none without data", () => {
  expect(sharedRange([span(1000, 1000)])).toEqual([500, 1500]);
  expect(sharedRange([])).toBeNull();
});
