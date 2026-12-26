import { describe, expect, it } from "vitest";
import { axisTicks, formatValue } from "./plot-renderer";

describe("axisTicks", () => {
  it.each([
    [0, 1, [0, 0.5, 1]],
    [-0.4, 0.9, [-0.5, 0, 0.5, 1]],
    [5, 5, [4.5, 5, 5.5]],
  ])("covers %d to %d", (min, max, expected) => {
    const ticks = axisTicks(min, max);
    expect(ticks[0]).toBeLessThanOrEqual(min);
    expect(ticks.at(-1)!).toBeGreaterThanOrEqual(max);
    expect(ticks).toEqual(expected);
  });
});

it("formats values without float noise", () => {
  expect(formatValue(0.1 + 0.2)).toBe("0.3");
  expect(formatValue(NaN)).toBe("-");
});
