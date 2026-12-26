import { describe, expect, it, vi } from "vitest";
import { bytes, text } from "@/test/fakes";
import { SerialLog, type LogEntry } from "./log";

function read(log: SerialLog, maxBytes?: number) {
  const entries: { direction: string; time: number; text: string }[] = [];
  log.replay(({ direction, time, bytes }: LogEntry) => {
    entries.push({ direction, time, text: text(bytes) });
  }, maxBytes);
  return entries;
}

describe("SerialLog", () => {
  it("gives entries back in order with their times", () => {
    const log = new SerialLog();
    log.append("rx", bytes("one"), 1);
    log.append("tx", bytes("two"), 2);
    expect(read(log)).toEqual([
      { direction: "rx", time: 1, text: "one" },
      { direction: "tx", time: 2, text: "two" },
    ]);
  });

  it("joins received chunks from one millisecond, but not sent commands", () => {
    const log = new SerialLog();
    log.append("rx", bytes("a"), 1);
    log.append("rx", bytes("b"), 1);
    log.append("tx", bytes("c"), 1);
    log.append("tx", bytes("d"), 1);
    expect(read(log).map((e) => e.text)).toEqual(["ab", "c", "d"]);
  });

  it("copies the bytes, since the browser may reuse its buffer", () => {
    const log = new SerialLog();
    const chunk = bytes("safe");
    log.append("rx", chunk, 1);
    chunk.fill(0);
    expect(read(log)[0].text).toBe("safe");
  });

  it("keeps a chunk that is larger than a block", () => {
    const log = new SerialLog();
    log.append("rx", new Uint8Array(200_000).fill(65), 1);
    expect(read(log).reduce((sum, e) => sum + e.text.length, 0)).toBe(200_000);
  });

  it("never grows past its limit, and drops the oldest first", () => {
    const log = new SerialLog(2);
    for (let i = 0; i < 1000; i++) log.append("rx", bytes(`${i} `.padEnd(1000, "x")), i);
    const full = log.reserved;
    for (let i = 1000; i < 5000; i++) log.append("rx", bytes(`${i} `.padEnd(1000, "x")), i);
    expect(log.reserved).toBe(full);
    const entries = read(log);
    expect(entries.at(-1)!.time).toBe(4999);
    expect(entries[0].time).toBe(4999 - entries.length + 1);
    expect(log.size).toBe(entries.length * 1000);
  });

  it("has the same limit when every chunk is a single byte", () => {
    const log = new SerialLog(2);
    for (let i = 0; i < 50_000; i++) log.append("rx", new Uint8Array([65]), i);
    expect(log.reserved).toBeLessThan(256 * 1024);
    expect(read(log).at(-1)!.time).toBe(49_999);
  });

  it("replays only the end, from the start of a line", () => {
    const log = new SerialLog();
    for (let i = 0; i < 100; i++) log.append("rx", bytes(`line ${i}\n`), i);
    const tail = read(log, 20).map((e) => e.text).join("");
    expect(tail).toBe("line 98\nline 99\n");
  });

  it("measures the last lines, also across blocks", () => {
    const log = new SerialLog();
    for (let i = 0; i < 3000; i++) log.append("rx", bytes(`${i}`.padEnd(99, ".") + "\n"), i);
    const lines = read(log, log.bytesInLastLines(1000)).map((e) => e.text).join("").split("\n");
    expect(lines).toHaveLength(1001);
    expect(lines[0]).toMatch(/^2000\./);
    expect(log.bytesInLastLines(9999)).toBe(log.size);
  });

  it("uses no memory until data arrives, and frees it on clear", () => {
    const log = new SerialLog();
    expect(log.reserved).toBe(0);
    log.append("rx", bytes("x"));
    log.clear();
    expect([log.reserved, log.size]).toEqual([0, 0]);
  });

  it("tells listeners until they leave", () => {
    const log = new SerialLog();
    const listener = { append: vi.fn(), clear: vi.fn() };
    const leave = log.subscribe(listener);
    log.append("rx", bytes("x"));
    log.clear();
    leave();
    log.append("rx", bytes("x"));
    expect(listener.append).toHaveBeenCalledOnce();
    expect(listener.clear).toHaveBeenCalledOnce();
  });
});
