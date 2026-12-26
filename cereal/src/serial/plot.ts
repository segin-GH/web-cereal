import { stripAnsi } from "./format";
import type { LogEntry, SerialLog } from "./log";
import { cleanLine, readValue, type PlotValue } from "./plot-rules";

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

export const MAX_SAMPLES = 5000;
export const MAX_SERIES = 8;
const MAX_LINE = 4096;
const BACKFILL_BYTES = 256 * 1024;

export type Series = {
  name: string;
  /** One per sample: null where the line had no value for this series. */
  values: (number | null)[];
  /** How many lines had a value, also ones too old to keep. */
  count: number;
};

/** The chosen values that share an x axis value, so that they share samples. */
type Group = { x: RegExp | null; values: { index: number; pattern: RegExp }[] };

function groupValues(values: PlotValue[]) {
  const groups = new Map<string, Group>();
  values.forEach(({ pattern, x }, index) => {
    const key = x?.pattern ?? "";
    if (!groups.has(key)) groups.set(key, { x: x && new RegExp(x.pattern), values: [] });
    groups.get(key)!.values.push({ index, pattern: new RegExp(pattern) });
  });
  return [...groups.values()];
}

/**
 * The newest samples of a log: the chosen values, or without any, those of
 * lines that hold only values. Only an open plotter makes one, so a port that
 * shows just a terminal does no plotting work.
 */
export class PlotData {
  /** In a fixed order, so a series keeps its color. */
  series: Series[] = [];
  #x: number[] = [];
  #log: SerialLog;
  #chosen: PlotValue[];
  #groups: Group[];
  #onChange: () => void;
  #frozen = false;
  #decoder = new TextDecoder();
  #line = "";
  #unsubscribe: () => void;

  constructor(log: SerialLog, chosen: PlotValue[] = [], onChange = () => {}) {
    this.#log = log;
    this.#chosen = chosen;
    this.#groups = groupValues(chosen);
    this.#onChange = onChange;
    this.#unsubscribe = log.subscribe({
      append: (entry) => {
        if (!this.#frozen && this.#read(entry)) this.#onChange();
      },
      clear: () => {
        this.series = [];
        this.#empty();
        this.#onChange();
      },
    });
    this.#empty();
    this.#backfill();
  }

  get length() {
    return Math.min(this.#x.length, MAX_SAMPLES);
  }

  /** The oldest and newest x, and whether older samples were dropped. Only for times. */
  get span() {
    if (this.length === 0) return null;
    const first = this.#x[this.#x.length - this.length];
    return { first, last: this.#x[this.#x.length - 1], full: this.length === MAX_SAMPLES };
  }

  /** The samples in x order: times in milliseconds, or the chosen x values. */
  samples(): { x: number[]; values: (number | null)[][] } {
    const x = this.#x.slice(-MAX_SAMPLES);
    const values = this.series.map((one) => one.values.slice(-MAX_SAMPLES));
    if (!this.#chosen.some((one) => one.x)) return { x, values };
    const order = x.map((_, i) => i).sort((a, b) => x[a] - x[b]);
    const sort = <T>(list: T[]) => order.map((i) => list[i]);
    return { x: sort(x), values: values.map(sort) };
  }

  /** Stops the data for reading. Continuing catches up from the log. */
  freeze(frozen: boolean) {
    if (this.#frozen === frozen) return;
    this.#frozen = frozen;
    if (!frozen) {
      this.#empty();
      this.#backfill();
      this.#onChange();
    }
  }

  dispose() {
    this.#unsubscribe();
  }

  #empty() {
    const names = this.#chosen.length ? this.#chosen : this.series;
    this.series = names.map(({ name }) => ({ name, values: [], count: 0 }));
    this.#x = [];
    this.#line = "";
    this.#decoder = new TextDecoder();
  }

  #backfill() {
    // A chosen line may be rare, so look for it in the whole log.
    this.#log.replay((entry) => this.#read(entry), this.#chosen.length ? Infinity : BACKFILL_BYTES);
  }

  #read({ direction, bytes, time }: LogEntry) {
    if (direction === "tx") return false;
    const lines = (this.#line + this.#decoder.decode(bytes, { stream: true })).split("\n");
    this.#line = lines.pop()!.slice(-MAX_LINE);
    let changed = false;
    for (const line of lines) {
      if (this.#chosen.length ? this.#readChosen(line, time) : this.#readAny(line, time)) changed = true;
    }
    return changed;
  }

  #readChosen(line: string, time: number) {
    const text = cleanLine(line);
    let changed = false;
    for (const { x, values } of this.#groups) {
      const at = x ? readValue(x, text) : time;
      if (Number.isNaN(at)) continue;
      const row: (number | null)[] = this.series.map(() => null);
      let found = false;
      for (const { index, pattern } of values) {
        const value = readValue(pattern, text);
        if (Number.isNaN(value)) continue;
        row[index] = value;
        found = true;
      }
      if (!found) continue;
      this.#add(at, row);
      changed = true;
    }
    return changed;
  }

  #readAny(line: string, time: number) {
    const sample = parseSample(line);
    if (!sample) return false;
    for (const name of Object.keys(sample)) {
      if (this.series.length < MAX_SERIES && !this.series.some((s) => s.name === name)) {
        this.series.push({ name, values: this.#x.map(() => null), count: 0 });
      }
    }
    this.#add(time, this.series.map(({ name }) => sample[name] ?? null));
    return true;
  }

  #add(x: number, row: (number | null)[]) {
    // The computer's clock can be set back, but a chart needs times in order.
    const byTime = !this.#chosen.some((one) => one.x);
    this.#x.push(byTime ? Math.max(x, this.#x.at(-1) ?? x) : x);
    this.series.forEach((one, i) => {
      one.values.push(row[i]);
      if (row[i] !== null) one.count++;
    });
    // Dropping many at once is cheaper than one each time.
    if (this.#x.length < MAX_SAMPLES * 1.5) return;
    const extra = this.#x.length - MAX_SAMPLES;
    this.#x.splice(0, extra);
    for (const { values } of this.series) values.splice(0, extra);
  }
}
