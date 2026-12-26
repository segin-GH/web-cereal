import { describe, expect, it } from "vitest";
import { cleanLine, cleanPasted, findNumbers, isPlotValue, newChart, packCharts, readCharts, readValue, uniqueName } from "./plot-rules";

const HEAP = "before q32 init heap: 8bit=305132 bytes, 32bit=382128 bytes, exec=204620 bytes";
const found = (line: string) => findNumbers(line).map(({ name, text }) => [name, text]);
const reads = (pattern: string | null, line: string) => readValue(new RegExp(pattern!), cleanLine(line));

describe("findNumbers", () => {
  it.each([
    [HEAP, [["8bit", "305132"], ["32bit", "382128"], ["exec", "204620"]]],
    ["free heap: 274312 bytes", [["heap", "274312"]]],
    ["temp 21.5C at -3.2e1%", [["temp", "21.5"], ["at", "-3.2e1"]]],
    ["1,-2.5", [["value 1", "1"], ["value 2", "-2.5"]]],
    ["reg=0x1F", [["reg", "0x1F"]]],
    ["app v1.0.3 build 1.0.3 on esp32s3", []],
    ["done in 12.", [["in", "12"]]],
    ["no numbers", []],
  ])("finds the numbers of %j", (line, expected) => expect(found(line)).toEqual(expected));

  it("matches the same message with other numbers", () => {
    const numbers = findNumbers(HEAP);
    const other = `\x1b[0;32mI (99) ${HEAP.replace("305132", "7").replace("382128", "-8.5").replace("204620", "9")}\x1b[0m\r`;
    expect(numbers.map((one) => reads(one.exact, other))).toEqual([7, -8.5, 9]);
    expect(reads(numbers[0].exact, HEAP.replace("before", "after"))).toBeNaN();
  });

  it("matches a label in any message, but not inside another label", () => {
    const [bits8, bits32] = findNumbers(HEAP);
    expect(bits8.label).toBe("8bit=");
    expect(reads(bits8.anywhere, "after init: 8bit = 12")).toBe(12);
    expect(reads(bits32.anywhere, "x32bit=5")).toBeNaN();
  });

  it("offers no label that is missing or used twice", () => {
    expect(findNumbers("a:1 a:2 b 3").map((one) => one.anywhere)).toEqual([null, null, null]);
  });

  it("allows other padding, but keeps numbers apart", () => {
    const [a] = findNumbers("a:  100 (5)");
    expect(reads(a.exact, "a:7 ( 5)")).toBe(7);
    const [first, second] = findNumbers("10 20");
    expect([reads(first.exact, "1   2"), reads(second.exact, "1   2")]).toEqual([1, 2]);
    expect(reads(first.exact, "12")).toBeNaN();
  });

  it("treats the symbols of a line as plain text", () => {
    const line = "[a+b] (x*y)? 5% \\d $1 ^ {2} | /";
    findNumbers(line).forEach((one) => expect(reads(one.exact, line)).toBe(Number(one.text)));
  });
});

it("reads hexadecimal and signed numbers", () => {
  const [one] = findNumbers("a=1");
  expect(["a=0x1f", "a=-0x10", "a=+3", "a=-.5"].map((line) => reads(one.exact, line))).toEqual([31, -16, 3, -0.5]);
});

it("cleans a line copied from the terminal", () => {
  expect(cleanPasted("\n[09:05:07.042] I (812) imu: x:1 \r\nnext")).toBe("imu: x:1");
  expect(cleanPasted("")).toBe("");
});

it("accepts only complete values from storage", () => {
  const good = { name: "a", pattern: "(1)", x: null };
  expect(isPlotValue(good)).toBe(true);
  expect([{ ...good, pattern: "(" }, { name: "a", pattern: "(1)" }, { ...good, x: {} }, null, 5].some(isPlotValue)).toBe(false);
});

it("reads charts from storage, also from earlier versions", () => {
  const good = { name: "a", pattern: "(1)", x: null };
  const read = (saved: unknown) => readCharts(saved).map((one) => one.values);
  const named = readCharts(JSON.parse(JSON.stringify(packCharts([newChart([good], "Heap"), newChart([good])]))));
  expect(named.map((one) => [one.name, one.values])).toEqual([["Heap", [good]], ["", [good]]]);
  expect(readCharts([{ name: 5, values: [good] }])[0].name).toBe("");
  expect(read([[good], [good, good]])).toEqual([[good], [good, good]]);
  expect(read([good])).toEqual([[good]]);
  expect(read([[{ name: "broken" }], [good]])).toEqual([[good]]);
  for (const nothing of [[], [[]], null, 5, [[{}]], ["auto"], [null], [{ name: "a" }]]) expect(read(nothing)).toEqual([]);
  expect(newChart([good]).id).not.toBe(newChart([good]).id);
});

it("numbers repeated names", () => expect(uniqueName("a", ["a", "a 2"])).toBe("a 3"));
