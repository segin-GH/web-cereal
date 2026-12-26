import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bytes } from "@/test/fakes";
import { SerialLog } from "./log";
import { MAX_BACKLOG, SCROLLBACK, TerminalFeed } from "./terminal-feed";

const options = { timestamps: false, showSent: true };
const RESET = "\x1bc";

/** A terminal that finishes its writes only when told to. */
class SlowScreen {
  writes: string[] = [];
  #waiting: (() => void)[] = [];
  write(text: string, done?: () => void) {
    this.writes.push(text);
    if (done) this.#waiting.push(done);
  }
  finish() {
    for (const done of this.#waiting.splice(0)) done();
  }
}

let frames: (() => void)[] = [];
function nextFrame(ms = 40) {
  vi.advanceTimersByTime(ms);
  frames.splice(0).forEach((run) => run());
}

beforeEach(() => {
  frames = [];
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames = [];
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start(before = "") {
  const log = new SerialLog();
  if (before) log.append("rx", bytes(before));
  const screen = new SlowScreen();
  const feed = new TerminalFeed(screen, log, options);
  return { log, screen, feed, say: (text: string) => log.append("rx", bytes(text)) };
}

describe("TerminalFeed", () => {
  it("redraws the history first, and says when that is done", () => {
    const { screen, feed } = start("old\n");
    expect(screen.writes).toEqual([`${RESET}old\n`]);
    expect(feed.replaying).toBe(true);
    screen.finish();
    expect(feed.replaying).toBe(false);
  });

  it("redraws no more lines than the terminal keeps", () => {
    const { screen } = start(Array.from({ length: 9000 }, (_, i) => `line ${i}\n`).join(""));
    const lines = screen.writes[0].trimEnd().split("\n");
    expect(lines.at(-1)).toBe("line 8999");
    expect(lines.length).toBeGreaterThanOrEqual(SCROLLBACK);
    expect(lines.length).toBeLessThan(SCROLLBACK + 500);
  });

  it("writes at once after a quiet moment, without waiting for a frame", () => {
    const { screen, say } = start();
    say("x");
    expect(screen.writes).toEqual([RESET, "x"]);
  });

  it("joins the chunks that follow into one write", () => {
    const { screen, say } = start();
    for (let i = 0; i < 100; i++) say("x");
    expect(screen.writes).toHaveLength(2);
    nextFrame();
    expect(screen.writes).toEqual([RESET, "x", "x".repeat(99)]);
  });

  it("writes about every other frame while output streams", () => {
    const { screen, say } = start();
    for (let i = 0; i < 60; i++) {
      say("x");
      nextFrame(1000 / 60);
    }
    expect(screen.writes.length - 1).toBeGreaterThanOrEqual(29);
    expect(screen.writes.length - 1).toBeLessThanOrEqual(31);
  });

  it("asks for no frames while nothing arrives", () => {
    const { say } = start();
    say("x");
    nextFrame();
    expect(frames).toHaveLength(0);
  });

  it("skips ahead when the terminal is too slow, then shows the newest output", () => {
    const { screen, say } = start();
    screen.finish();
    say("a".repeat(MAX_BACKLOG));
    nextFrame();
    say("too much\n");
    nextFrame();
    expect(screen.writes).toHaveLength(2);
    say("newest\n");
    screen.finish();
    nextFrame();
    expect(screen.writes).toHaveLength(3);
    expect(screen.writes[2].startsWith(RESET)).toBe(true);
    expect(screen.writes[2].endsWith("newest\n")).toBe(true);
    expect(screen.writes[2].length).toBeLessThan(MAX_BACKLOG);
    screen.finish();
    say("live");
    nextFrame();
    expect(screen.writes[3]).toBe("live");
  });

  it("holds a possible log level briefly, then shows it", () => {
    const { screen, say } = start();
    say("I");
    nextFrame();
    expect(screen.writes).toHaveLength(1);
    vi.advanceTimersByTime(60);
    nextFrame();
    expect(screen.writes[1]).toBe("I");
  });

  it("clears the screen with the log", () => {
    const { log, screen, say } = start("old");
    say("gone");
    say("never shown");
    log.clear();
    say("new");
    nextFrame();
    expect(screen.writes.slice(1)).toEqual(["gone", `${RESET}new`]);
  });

  it("writes nothing after dispose", () => {
    const { screen, feed, say } = start();
    say("x");
    say("y");
    feed.dispose();
    say("z");
    nextFrame();
    expect(screen.writes).toEqual([RESET, "x"]);
  });
});
