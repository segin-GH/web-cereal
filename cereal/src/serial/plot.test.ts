import { describe, expect, it, vi } from "vitest";
import { bytes } from "@/test/fakes";
import { SerialLog } from "./log";
import { MAX_SAMPLES, parseSample, PlotData } from "./plot";
import { findNumbers, type PlotValue } from "./plot-rules";

const row = (plot: PlotData, index: number) =>
  Object.fromEntries(plot.series.map((s, i) => [s.name, plot.samples().values[i][index]]));

/** Picks numbers of a line by position, against the time or another number. */
function pick(line: string, indexes: number[], x?: number): PlotValue[] {
  const numbers = findNumbers(line);
  const one = (i: number) => ({ name: numbers[i].name, pattern: numbers[i].exact });
  return indexes.map((i) => ({ ...one(i), x: x === undefined ? null : one(x) }));
}

describe("parseSample", () => {
  it.each([
    ["x:0.12 y:-1.5", { x: 0.12, y: -1.5 }],
    ["temp=21.5, hum=40\r", { temp: 21.5, hum: 40 }],
    ["\x1b[0;32mI (812) imu: x:1 y:2\x1b[0m", { x: 1, y: 2 }],
    ["1,2.5,-3e2", { "value 1": 1, "value 2": 2.5, "value 3": -300 }],
  ])("reads %j", (line, sample) => expect(parseSample(line)).toEqual(sample));

  it.each(["", "rst:0x1 (POWERON),boot:0x8", "I (402) wifi: mode : sta", "free heap: 274312 bytes", "12:30:45"])(
    "ignores %j",
    (line) => expect(parseSample(line)).toBeNull(),
  );
});

describe("PlotData", () => {
  it("reads a line split across chunks", () => {
    const log = new SerialLog();
    const changed = vi.fn();
    const plot = new PlotData(log, [], changed);
    log.append("rx", bytes("a:1 b"));
    expect(changed).not.toHaveBeenCalled();
    log.append("rx", bytes(":2\na:3"));
    expect(changed).toHaveBeenCalledOnce();
    expect(plot.length).toBe(1);
    expect(row(plot, 0)).toEqual({ a: 1, b: 2 });
  });

  it("starts with values that arrived before it opened", () => {
    const log = new SerialLog();
    log.append("rx", bytes("a:1\na:2\n"));
    expect(new PlotData(log).length).toBe(2);
  });

  it("keeps only the newest samples, oldest first", () => {
    const log = new SerialLog();
    const plot = new PlotData(log);
    for (let i = 0; i < MAX_SAMPLES + 50; i++) log.append("rx", bytes(`a:${i}\n`));
    expect(plot.length).toBe(MAX_SAMPLES);
    expect(plot.samples().x).toHaveLength(MAX_SAMPLES);
    expect(row(plot, 0)).toEqual({ a: 50 });
    expect(row(plot, MAX_SAMPLES - 1)).toEqual({ a: MAX_SAMPLES + 49 });
  });

  it("holds nothing where a series has no value", () => {
    const log = new SerialLog();
    const plot = new PlotData(log);
    log.append("rx", bytes("a:1\nb:2\n"));
    expect(row(plot, 0)).toEqual({ a: 1, b: null });
    expect(row(plot, 1)).toEqual({ a: null, b: 2 });
  });

  it("holds still while frozen, then catches up", () => {
    const log = new SerialLog();
    const plot = new PlotData(log);
    log.append("rx", bytes("a:1\n"));
    plot.freeze(true);
    log.append("rx", bytes("a:2\n"));
    expect(plot.length).toBe(1);
    plot.freeze(false);
    expect(plot.length).toBe(2);
  });

  it("empties when the log is cleared, and stops after dispose", () => {
    const log = new SerialLog();
    const plot = new PlotData(log);
    log.append("rx", bytes("a:1\n"));
    log.clear();
    expect(plot.series).toEqual([]);
    plot.dispose();
    log.append("rx", bytes("a:1\n"));
    expect(plot.length).toBe(0);
  });

  it("plots only the chosen values, also from before it opened", () => {
    const heap = (n: number) => `I (${n}) app: heap: 8bit=${n} bytes, 32bit=${n * 2} bytes\n`;
    const log = new SerialLog();
    log.append("rx", bytes(heap(1) + "temp:21\n" + heap(2)), 1000);
    const plot = new PlotData(log, pick("app: heap: 8bit=9 bytes, 32bit=9 bytes", [0, 1]));
    log.append("rx", bytes(heap(3)), 2000);
    expect(plot.samples()).toEqual({ x: [1000, 1000, 2000], values: [[1, 2, 3], [2, 4, 6]] });
    expect(plot.series[0].count).toBe(3);
  });

  it("keeps the chosen values when the log is cleared", () => {
    const log = new SerialLog();
    const plot = new PlotData(log, pick("a:1 up", [0]));
    log.append("rx", bytes("a:1 up\n"));
    log.clear();
    expect(plot.series).toEqual([{ name: "a", values: [], count: 0 }]);
    log.append("rx", bytes("a:2 up\n"));
    expect(row(plot, 0)).toEqual({ a: 2 });
  });

  it("keeps times in order when the clock is set back", () => {
    const log = new SerialLog();
    log.append("rx", bytes("a:1\n"), 2000);
    log.append("rx", bytes("a:2\n"), 1000);
    expect(new PlotData(log).samples().x).toEqual([2000, 2000]);
  });

  it("tells which times it holds, and whether it dropped some", () => {
    const log = new SerialLog();
    const plot = new PlotData(log);
    expect(plot.span).toBeNull();
    for (let i = 0; i < 3; i++) log.append("rx", bytes(`a:${i}\n`), 100 + i);
    expect(plot.span).toEqual({ first: 100, last: 102, full: false });
    for (let i = 3; i < MAX_SAMPLES + 10; i++) log.append("rx", bytes(`a:${i}\n`), 100 + i);
    expect(plot.span).toEqual({ first: 110, last: MAX_SAMPLES + 109, full: true });
  });

  it("sorts samples by a chosen x value", () => {
    const log = new SerialLog();
    log.append("rx", bytes("v=3 i=30\nv=1 i=10\nv=2 i=20\n"));
    const plot = new PlotData(log, pick("v=0 i=0", [1], 0));
    expect(plot.samples()).toEqual({ x: [1, 2, 3], values: [[10, 20, 30]] });
  });
});
