import type { LogEntry, SerialLog } from "./log";

export type FormatOptions = {
  timestamps: boolean;
  showSent: boolean;
  color: boolean;
};

const RESET = "\x1b[0m";
const DIM = "\x1b[90m";
const SENT = "\x1b[94m";
const LEVELS: Record<string, string> = {
  I: "\x1b[32m",
  W: "\x1b[33m",
  E: "\x1b[31m",
};

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

export function formatTime(time: number) {
  const d = new Date(time);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/**
 * Turns log entries into terminal text. It is stateful because serial data
 * arrives in arbitrary pieces: lines and UTF-8 characters can span entries.
 */
export class LogFormatter {
  #options: FormatOptions;
  #decoder = new TextDecoder();
  #atLineStart = true;
  #colored = false;
  #held = "";
  #heldTime = 0;

  constructor(options: FormatOptions) {
    this.#options = options;
  }

  /** True while the start of a possible ESP-IDF log line is being held back. */
  get pending() {
    return this.#held !== "";
  }

  push(entry: LogEntry): string {
    if (entry.direction === "tx") {
      return this.#options.showSent ? this.#sent(entry) : "";
    }
    return this.#received(entry);
  }

  flush(): string {
    const text = this.#held;
    this.#held = "";
    return text ? this.#line(text, this.#heldTime) : "";
  }

  #stamp(time: number) {
    if (!this.#options.timestamps) return "";
    const text = `[${formatTime(time)}] `;
    return this.#options.color ? DIM + text + RESET : text;
  }

  #sent(entry: LogEntry) {
    const before = this.flush();
    const lineBreak = this.#atLineStart ? "" : this.#endLine() + "\n";
    const text = `> ${new TextDecoder().decode(entry.bytes).replace(/[\r\n]+$/, "")}`;
    this.#atLineStart = true;
    const body = this.#options.color ? SENT + text + RESET : text;
    return before + lineBreak + this.#stamp(entry.time) + body + "\n";
  }

  #received(entry: LogEntry) {
    const text = this.#held + this.#decoder.decode(entry.bytes, { stream: true });
    this.#held = "";
    let out = "";
    for (const part of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
      // "I" or "I " alone may become "I (123) tag:", so wait for more.
      if (this.#options.color && this.#atLineStart && /^[IWE] ?$/.test(part)) {
        this.#held = part;
        this.#heldTime = entry.time;
      } else {
        out += this.#line(part, entry.time);
      }
    }
    return out;
  }

  #line(part: string, time: number) {
    let out = "";
    if (this.#atLineStart) {
      out += this.#stamp(time);
      if (this.#options.color && /^[IWE] \(/.test(part)) {
        out += LEVELS[part[0]];
        this.#colored = true;
      }
    }
    if (!part.endsWith("\n")) {
      this.#atLineStart = false;
      return out + part;
    }
    this.#atLineStart = true;
    return out + part.slice(0, -1) + this.#endLine() + "\n";
  }

  #endLine() {
    if (!this.#colored) return "";
    this.#colored = false;
    return RESET;
  }
}

const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
export const stripAnsi = (text: string) => text.replace(ANSI, "");

export function exportLog(log: SerialLog, options: Omit<FormatOptions, "color">) {
  const formatter = new LogFormatter({ ...options, color: false });
  let text = "";
  log.replay((entry) => {
    text += formatter.push(entry);
  });
  return stripAnsi(text).replace(/\r\n/g, "\n");
}
