import { stripAnsi } from "./format";
import type { LogEntry, SerialLog } from "./log";

const NUMBER = "[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?";
const ESP_PREFIX = /^[IWEDV] \([^)]*\) [^:]+: /;
const PAIRS = new RegExp(`^(?:[A-Za-z_][\\w.-]*\\s*[:=]\\s*${NUMBER}(?:[\\s,;]+|$))+$`);
const PAIR = new RegExp(`([A-Za-z_][\\w.-]*)\\s*[:=]\\s*(${NUMBER})`, "g");
const VALUES = new RegExp(`^${NUMBER}(?:[\\s,;]+${NUMBER})*[\\s,;]*$`);

export type Sample = Record<string, number>;

/**
 * Reads "temp:21.5 hum:40" or "21.5,40", with or without an ESP-IDF log prefix.
 * The whole line must be values, so ordinary log text is never plotted.
 */
export function parseSample(line: string): Sample | null {
  const text = stripAnsi(line).trim().replace(ESP_PREFIX, "");
  if (PAIRS.test(text)) {
    return Object.fromEntries([...text.matchAll(PAIR)].map((m) => [m[1], Number(m[2])]));
  }
  if (VALUES.test(text)) {
    return Object.fromEntries(
      text.split(/[\s,;]+/).filter(Boolean).map((v, i) => [`value ${i + 1}`, Number(v)]),
    );
  }
  return null;
}

export const MAX_SAMPLES = 300;
export const MAX_SERIES = 8;
const MAX_LINE = 4096;
const BACKFILL_BYTES = 64 * 1024;

export type Series = { name: string; values: Float64Array };

/**
 * The newest samples of a log. Only an open plotter makes one, so a port that
 * shows just a terminal does no plotting work.
 */
export class PlotData {
  /** In order of first appearance, so a series keeps its color. */
  series: Series[] = [];
  length = 0;
  #first = 0;
  #log: SerialLog;
  #onChange: () => void;
  #frozen = false;
  #decoder = new TextDecoder();
  #line = "";
  #unsubscribe: () => void;

  constructor(log: SerialLog, onChange = () => {}) {
    this.#log = log;
    this.#onChange = onChange;
    this.#unsubscribe = log.subscribe({
      append: (entry) => {
        if (!this.#frozen && this.#read(entry)) this.#onChange();
      },
      clear: () => {
        this.#reset();
        this.#onChange();
      },
    });
    this.#backfill();
  }

  /** A sample by age order: 0 is the oldest. NaN where the series had no value. */
  value(series: Series, index: number) {
    return series.values[(this.#first + index) % MAX_SAMPLES];
  }

  /** Stops the data for reading. Continuing catches up from the log. */
  freeze(frozen: boolean) {
    if (this.#frozen === frozen) return;
    this.#frozen = frozen;
    if (!frozen) {
      this.#backfill();
      this.#onChange();
    }
  }

  dispose() {
    this.#unsubscribe();
  }

  #reset() {
    this.series = [];
    this.length = this.#first = 0;
    this.#line = "";
    this.#decoder = new TextDecoder();
  }

  #backfill() {
    this.length = this.#first = 0;
    for (const { values } of this.series) values.fill(NaN);
    this.#line = "";
    this.#decoder = new TextDecoder();
    this.#log.replay((entry) => this.#read(entry), BACKFILL_BYTES);
  }

  #read({ direction, bytes }: LogEntry) {
    if (direction === "tx") return false;
    const lines = (this.#line + this.#decoder.decode(bytes, { stream: true })).split("\n");
    this.#line = lines.pop()!.slice(-MAX_LINE);
    let changed = false;
    for (const line of lines) {
      const sample = parseSample(line);
      if (!sample) continue;
      this.#add(sample);
      changed = true;
    }
    return changed;
  }

  #add(sample: Sample) {
    for (const name of Object.keys(sample)) {
      if (this.series.length < MAX_SERIES && !this.series.some((s) => s.name === name)) {
        this.series.push({ name, values: new Float64Array(MAX_SAMPLES).fill(NaN) });
      }
    }
    const slot = (this.#first + this.length) % MAX_SAMPLES;
    for (const { name, values } of this.series) values[slot] = sample[name] ?? NaN;
    if (this.length < MAX_SAMPLES) this.length++;
    else this.#first = (this.#first + 1) % MAX_SAMPLES;
  }
}
