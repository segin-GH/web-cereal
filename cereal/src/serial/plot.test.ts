import { describe, expect, it, vi } from "vitest";
import { bytes } from "@/test/fakes";
import { SerialLog } from "./log";
import { MAX_SAMPLES, parseSample, PlotData } from "./plot";

const row = (plot: PlotData, index: number) =>
  Object.fromEntries(plot.series.map((s) => [s.name, plot.value(s, index)]));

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
    const plot = new PlotData(log, changed);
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
    expect(row(plot, 0)).toEqual({ a: 50 });
    expect(row(plot, MAX_SAMPLES - 1)).toEqual({ a: MAX_SAMPLES + 49 });
  });

  it("leaves a gap where a series has no value", () => {
    const log = new SerialLog();
    const plot = new PlotData(log);
    log.append("rx", bytes("a:1\nb:2\n"));
    expect(row(plot, 0)).toEqual({ a: 1, b: NaN });
    expect(row(plot, 1)).toEqual({ a: NaN, b: 2 });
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
});
