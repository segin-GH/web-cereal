import { describe, expect, it } from "vitest";
import { bytes, rx } from "@/test/fakes";
import { exportLog, LogFormatter } from "./format";
import { SerialLog } from "./log";

const plain = { timestamps: false, showSent: true, color: false };

describe("LogFormatter", () => {
  it("joins a UTF-8 character split across entries", () => {
    const f = new LogFormatter(plain);
    const [a, b] = bytes("é");
    expect(f.push(rx(new Uint8Array([a]))) + f.push(rx(new Uint8Array([b])))).toBe("é");
  });

  it("stamps each line once, even when a line arrives in pieces", () => {
    const f = new LogFormatter({ ...plain, timestamps: true });
    expect(["he", "llo\nwor", "ld\n"].map((t) => f.push(rx(t))).join("")).toBe(
      "[09:05:07.042] hello\n[09:05:07.042] world\n",
    );
  });

  it("colors a log level that arrives one byte at a time", () => {
    const f = new LogFormatter({ ...plain, color: true });
    const out = [..."E (12) sd: no\n"].map((c) => f.push(rx(c))).join("");
    // The prefix is held until "(" confirms the log line.
    expect(out).toBe("\x1b[31mE (12) sd: no\x1b[0m\n");
  });

  it("flushes held text that is not a log line", () => {
    const f = new LogFormatter({ ...plain, color: true });
    expect(f.push(rx("I"))).toBe("");
    expect(f.pending).toBe(true);
    expect(f.flush()).toBe("I");
  });

  it("puts a sent command on its own line", () => {
    const f = new LogFormatter(plain);
    expect(f.push(rx("prompt"))).toBe("prompt");
    expect(f.push({ ...rx("help\r\n"), direction: "tx" })).toBe("\n> help\n");
  });

  it("exports without color codes or carriage returns", () => {
    const log = new SerialLog();
    log.append("rx", bytes("\x1b[0;32mok\x1b[0m\r\n"));
    expect(exportLog(log, plain)).toBe("ok\n");
  });
});
