import { LogFormatter, type FormatOptions } from "./format";
import type { LogEntry, SerialLog } from "./log";

export const SCROLLBACK = 5000;
/** The scrollback and a tall screen. Older lines would be drawn and then dropped. */
const REPLAY_LINES = SCROLLBACK + 200;
const MAX_REPLAY_BYTES = 512 * 1024;
/** Text that may wait for the terminal before the feed skips ahead. */
export const MAX_BACKLOG = 1024 * 1024;
const HOLD_MS = 50;
/** Redrawing is the main cost of a busy port, and 30 times a second looks live. */
const WRITE_GAP_MS = 1000 / 30;
const FULL_RESET = "\x1bc";

type Screen = { write(text: string, done?: () => void): void };

/**
 * Shows a log on a terminal, with at most 30 writes a second however many
 * chunks arrive. If the terminal cannot keep up, or the tab is in the
 * background, it skips ahead to the newest output. The log still has everything.
 */
export class TerminalFeed {
  #screen: Screen;
  #log: SerialLog;
  #options: FormatOptions;
  #formatter: LogFormatter;
  #text = "";
  #writing = 0;
  #behind = false;
  #replays = 0;
  #frame = 0;
  #lastWrite = -Infinity;
  #holdTimer: ReturnType<typeof setTimeout> | undefined;
  #unsubscribe: () => void;
  #disposed = false;

  constructor(screen: Screen, log: SerialLog, options: Omit<FormatOptions, "color">) {
    this.#screen = screen;
    this.#log = log;
    this.#options = { ...options, color: true };
    this.#formatter = new LogFormatter(this.#options);
    this.#unsubscribe = log.subscribe({
      append: (entry) => this.#append(entry),
      clear: () => this.#clear(),
    });
    this.#replay();
  }

  /** True while old output is redrawn. The terminal must not answer it. */
  get replaying() {
    return this.#replays > 0;
  }

  dispose() {
    this.#disposed = true;
    this.#unsubscribe();
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#holdTimer);
  }

  #append(entry: LogEntry) {
    if (this.#behind) return;
    this.#text += this.#formatter.push(entry);
    if (this.#text.length + this.#writing > MAX_BACKLOG) {
      this.#behind = true;
      this.#text = "";
    }
    this.#schedule();
  }

  #clear() {
    this.#restart();
    this.#text = FULL_RESET;
    this.#schedule();
  }

  #restart() {
    this.#formatter = new LogFormatter(this.#options);
    this.#text = "";
    this.#behind = false;
  }

  #replay() {
    this.#restart();
    let text = FULL_RESET;
    this.#log.replay((entry) => {
      text += this.#formatter.push(entry);
    }, Math.min(MAX_REPLAY_BYTES, this.#log.bytesInLastLines(REPLAY_LINES)));
    this.#replays++;
    this.#screen.write(text, () => {
      this.#replays--;
    });
    this.#releaseHeld();
  }

  #schedule() {
    if (this.#frame) return;
    // Output after a quiet moment shows at once, so typing feels direct.
    if (this.#writeIfDue()) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      if (!this.#writeIfDue()) this.#schedule();
    });
  }

  #writeIfDue() {
    const now = performance.now();
    if (now - this.#lastWrite < WRITE_GAP_MS - 2) return false;
    this.#lastWrite = now;
    this.#flush();
    return true;
  }

  #flush() {
    if (this.#behind) {
      if (this.#writing === 0) this.#replay();
      return;
    }
    if (this.#text) {
      const { length } = this.#text;
      this.#writing += length;
      this.#screen.write(this.#text, () => {
        this.#writing -= length;
        if (this.#behind && !this.#disposed) this.#schedule();
      });
      this.#text = "";
    }
    this.#releaseHeld();
  }

  /** Shows a held "I" or "W" if the rest of a log line does not follow soon. */
  #releaseHeld() {
    clearTimeout(this.#holdTimer);
    if (!this.#formatter.pending) return;
    this.#holdTimer = setTimeout(() => {
      this.#text += this.#formatter.flush();
      this.#schedule();
    }, HOLD_MS);
  }
}
