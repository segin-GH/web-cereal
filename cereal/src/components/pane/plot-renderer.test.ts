import { expect, it } from "vitest";
import { formatTicks, formatValue, withRoom } from "./plot-renderer";

it("formats values without float noise or lost digits", () => {
  expect(formatValue(0.1 + 0.2)).toBe("0.3");
  expect(formatValue(305132)).toBe("305132");
  expect(formatValue(123456789)).toBe("123456789");
  expect(formatValue(null)).toBe("-");
});

it("labels times as precisely as their distance needs", () => {
  const time = new Date(2024, 0, 1, 9, 5, 7, 42).getTime();
  expect(formatTicks([time], 100)).toEqual(["09:05:07.042"]);
  expect(formatTicks([time - 0.0001], 100)).toEqual(["09:05:07.042"]);
  expect(formatTicks([time], 5000)).toEqual(["09:05:07"]);
  expect(formatTicks([time], 300_000)).toEqual(["09:05"]);
});

it("makes room around a single value", () => {
  expect(withRoom(5, 5, 1)).toEqual([4, 6]);
  expect(withRoom(1, 2, 1)).toEqual([1, 2]);
});
