import { stripAnsi } from "./format";

/** One line of a chart: where to find its value, and what it is drawn against. */
export type PlotValue = {
  name: string;
  /** A regular expression for a cleaned line. Its first group is the value. */
  pattern: string;
  /** Another value of the same line for the x axis, or null for the time. */
  x: { name: string; pattern: string } | null;
};

/** One chart of a plotter. Without values, it draws lines that hold only values. */
export type PlotChart = { id: number; values: PlotValue[] };

let lastId = 0;
export const newChart = (values: PlotValue[] = []): PlotChart => ({ id: ++lastId, values });

/** Reads the charts from storage. The first version stored the values of its only chart. */
export function readCharts(saved: unknown): PlotChart[] {
  if (!Array.isArray(saved)) return [newChart()];
  const lists: unknown[] = Array.isArray(saved[0]) ? saved : [saved];
  const charts = lists.filter(Array.isArray).flatMap((list) => {
    const values = list.filter(isPlotValue);
    // Leaves out a chart that lost all of its values.
    return values.length === 0 && list.length > 0 ? [] : [newChart(values)];
  });
  return charts.length > 0 ? charts : [newChart()];
}

/** A number in a pasted line that can be plotted. */
export type FoundNumber = {
  start: number;
  end: number;
  text: string;
  name: string;
  /** Matches only this message, whatever its numbers are. */
  exact: string;
  /** Matches the label in any message, or null without a label of its own. */
  anywhere: string | null;
  /** The label as it is written, such as "8bit=". */
  label: string | null;
};

const NUMBER = "[-+]?(?:0[xX][0-9a-fA-F]+|(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][-+]?\\d+)?)";
// Leaves out digits inside names ("q32", "8bit=") and versions ("1.0.3").
const NUMBERS = new RegExp(
  `(?<![\\w.])${NUMBER}(?!\\d|\\.\\d|[A-Za-z_]\\w*\\s*[:=]\\s*[-+.\\d])`,
  "g",
);
const LABEL = /([A-Za-z0-9_][\w.-]*)\s*[:=]\s*$/;
const LAST_WORD = /([A-Za-z_][\w.-]*)[^\w]*$/;
const OWN_TIME = /^\[\d\d:\d\d:\d\d\.\d{3}\] /;
const ESP_TIME = /^[IWEDV] \([^)]*\) /;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

/** Drops colors and the parts of a log line that change each time. The ESP-IDF tag stays. */
export function cleanLine(line: string) {
  return stripAnsi(line).trim().replace(ESP_TIME, "");
}

/** The same for a line copied from the terminal, which may show its own times. */
export function cleanPasted(text: string) {
  const line = text.split(/[\r\n]+/).find((one) => one.trim()) ?? "";
  return cleanLine(stripAnsi(line).trim().replace(OWN_TIME, ""));
}

/** The numbers of a cleaned line, with the patterns that find them again. */
export function findNumbers(line: string): FoundNumber[] {
  const matches = [...line.matchAll(NUMBERS)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  // The fixed text around the numbers. Spaces may differ, as in "%5d".
  const texts = [...matches, { start: line.length }].map(({ start }, i) => {
    const text = line.slice(i ? matches[i - 1].end : 0, start);
    const between = i > 0 && i < matches.length;
    if (between && /^\s+$/.test(text)) return "\\s+";
    const middle = text.trim().split(/\s+/).map(escape).join("\\s+");
    return (i > 0 && /^\s/.test(text) ? "\\s*" : "") + middle + (i < matches.length ? "\\s*" : "");
  });
  const labels = matches.map(({ start }, i) => LABEL.exec(line.slice(i ? matches[i - 1].end : 0, start)));

  return matches.map(({ start, end }, i) => {
    const label = labels[i];
    const unique = label && labels.filter((other) => other?.[1] === label[1]).length === 1;
    const before = line.slice(i ? matches[i - 1].end : 0, start);
    return {
      start,
      end,
      text: line.slice(start, end),
      name: label?.[1] ?? LAST_WORD.exec(before)?.[1] ?? `value ${i + 1}`,
      exact: `^${texts.map((text, t) => {
        if (t === matches.length) return text;
        return text + (t === i ? `(${NUMBER})` : NUMBER);
      }).join("")}$`,
      anywhere: unique ? `(?<![\\w.-])${escape(label[1])}\\s*[:=]\\s*(${NUMBER})` : null,
      label: unique ? label[0].trim() : null,
    };
  });
}

/** Reads the first group of a pattern as a number, or NaN if there is none. */
export function readValue(pattern: RegExp, line: string) {
  const text = pattern.exec(line)?.[1];
  if (!text) return NaN;
  const sign = text[0] === "-" ? -1 : 1;
  // Number() reads "0x1f" but not "-0x1f".
  return sign * Number(text.replace(/^[-+]/, ""));
}

function isPattern(value: unknown): value is { name: string; pattern: string } {
  const { name, pattern } = (value ?? {}) as Record<string, unknown>;
  if (typeof name !== "string" || typeof pattern !== "string") return false;
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/** Checks values that come from storage. */
export function isPlotValue(value: unknown): value is PlotValue {
  if (!isPattern(value)) return false;
  const { x } = value as Partial<PlotValue>;
  return x === null || isPattern(x);
}

/** Gives a name that no other line of the chart has. */
export function uniqueName(name: string, taken: string[]) {
  let unique = name;
  for (let n = 2; taken.includes(unique); n++) unique = `${name} ${n}`;
  return unique;
}
