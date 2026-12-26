import uPlot from "uplot";
import { formatTime } from "@/serial/format";
import type { SerialLog } from "@/serial/log";
import { MAX_SERIES, PlotData } from "@/serial/plot";
import type { PlotValue } from "@/serial/plot-rules";
import type { PlotGroup } from "./plot-group";

const LEGEND_MS = 100;
/** Fewer samples than one per this many pixels are drawn as dots as well. */
const DOT_SPACE = 10;

export const seriesColor = (index: number) => `var(--series-${index + 1})`;

export type Legend = {
  series: { name: string; value: number | null; hidden: boolean }[];
  /** The place on the x axis under the mouse, or null when showing the latest values. */
  at: string | null;
  zoomed: boolean;
};

export type Range = [min: number, max: number];

export const NO_LEGEND: Legend = { series: [], at: null, zoomed: false };

/** Whole numbers stay exact, and others lose their float noise. */
export const formatValue = (n: number | null) =>
  n === null ? "-" : String(Number.isInteger(n) ? n : Number(n.toPrecision(7)));

/** Labels for the time axis, as precise as the distance between them. */
export function formatTicks(times: number[], step: number) {
  return times.map((time) => formatTime(Math.round(time)).slice(0, step < 1000 ? 12 : step < 60_000 ? 8 : 5));
}

/** One value still needs an axis with some length. */
export function withRoom(min: number, max: number, room: number): Range {
  return min === max ? [min - room, max + room] : [min, max];
}

/**
 * Draws one chart of a log's values with uPlot. Its group decides when, and
 * which times to show.
 */
export class PlotRenderer {
  readonly byTime: boolean;
  /** The room that the labels of the y axis need. */
  axisWidth = 0;
  #group: PlotGroup;
  #container: HTMLElement;
  #data: PlotData;
  #xName: string | null;
  #onLegend: (legend: Legend) => void;
  #observer: ResizeObserver;
  #chart: uPlot | null = null;
  /** The series the chart was made for. */
  #names = "";
  #hidden = new Set<string>();
  /** What an x axis of values is zoomed to. The group zooms the time. */
  #zoom: Range | null = null;
  #width = 0;
  #height = 0;
  #lastLegend = 0;
  #legendTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    group: PlotGroup,
    container: HTMLElement,
    log: SerialLog,
    values: PlotValue[],
    onLegend: (legend: Legend) => void,
  ) {
    this.#group = group;
    this.#container = container;
    this.#onLegend = onLegend;
    this.#xName = values.find((one) => one.x)?.x?.name ?? null;
    this.byTime = this.#xName === null;
    this.#data = new PlotData(log, values, () => group.schedule());
    this.#observer = new ResizeObserver(([entry]) => {
      this.#width = Math.floor(entry.contentRect.width);
      this.#height = Math.floor(entry.contentRect.height);
      if (this.#chart) this.#chart.setSize({ width: this.#width, height: this.#height });
      else group.schedule();
    });
    this.#observer.observe(container);
    container.addEventListener("pointerenter", this.#enter);
    container.addEventListener("pointerleave", this.#leave);
    group.add(this);
    this.#updateLegend();
  }

  get span() {
    return this.#data.span;
  }

  pause(paused: boolean) {
    this.#data.freeze(paused);
  }

  toggle(name: string) {
    if (!this.#hidden.delete(name)) this.#hidden.add(name);
    const index = this.#data.series.findIndex((one) => one.name === name);
    if (index >= 0) this.#chart?.setSeries(index + 1, { show: !this.#hidden.has(name) });
    this.#sendLegend();
  }

  resetZoom() {
    this.#setZoom(null);
  }

  /** Tells the other charts which time is under the mouse. */
  lead() {
    const left = this.#chart?.cursor.left ?? -10;
    this.#group.point(this, left < 0 ? null : this.#chart!.posToVal(left, "x"));
  }

  /** Shows the same time as the chart under the mouse, or no time. */
  pointAt(time: number | null) {
    const chart = this.#chart;
    if (!chart) return;
    const left = time === null ? -10 : chart.valToPos(time, "x");
    chart.setCursor({ left, top: time === null ? -10 : 0 }, false);
    this.#updateLegend();
  }

  dispose() {
    this.#group.remove(this);
    this.#container.removeEventListener("pointerenter", this.#enter);
    this.#container.removeEventListener("pointerleave", this.#leave);
    this.#data.dispose();
    this.#observer.disconnect();
    this.#chart?.destroy();
    clearTimeout(this.#legendTimer);
  }

  draw() {
    this.#updateLegend();
    if (this.#width <= 0 || this.#height <= 0) return;
    const { x, values } = this.#data.samples();
    const names = JSON.stringify(this.#data.series.map((one) => one.name));
    if (names !== this.#names) {
      this.#names = names;
      this.#chart?.destroy();
      this.#chart = null;
    }
    if (this.#data.series.length === 0) return;
    if (!this.#chart) {
      this.#chart = new uPlot(this.#options(), [x, ...values], this.#container);
    } else {
      this.#chart.setData([x, ...values]);
    }
  }

  /** Lays the chart out again after the shared width of the y axes changed. */
  align() {
    this.#chart?.redraw(true, true);
  }

  #enter = () => this.#group.enter(this);
  #leave = () => this.#group.leave(this);

  #setZoom(range: Range | null) {
    if (this.byTime) return this.#group.setZoom(range);
    this.#zoom = range;
    this.#group.schedule();
  }

  #options(): uPlot.Options {
    const style = getComputedStyle(this.#container);
    const color = (name: string) => style.getPropertyValue(name).trim();
    const colors = Array.from({ length: MAX_SERIES }, (_, i) => color(`--series-${i + 1}`));
    const { byTime } = this;
    const axis: uPlot.Axis = {
      stroke: color("--muted-foreground"),
      font: `12px ${style.fontFamily}`,
      grid: { stroke: color("--border"), width: 1 },
      ticks: { show: false },
      gap: 8,
    };

    return {
      width: this.#width,
      height: this.#height,
      ms: 1,
      padding: [8, 12, 0, 0],
      legend: { show: false },
      scales: {
        x: {
          time: byTime,
          range: (_, min, max) => {
            if (byTime) return this.#group.range() ?? [min, max];
            if (this.#zoom) return this.#zoom;
            // An empty chart has no limits yet.
            if (min === null || max === null) return [null, null];
            return withRoom(min, max, Math.abs(min) * 0.1 || 1);
          },
        },
      },
      axes: [
        {
          ...axis,
          size: 30,
          space: 90,
          ...(byTime
            ? { values: (_: uPlot, times: number[], _axis: number, _space: number, step: number) => formatTicks(times, step) }
            : {
                values: (_: uPlot, ticks: number[]) => ticks.map(formatValue),
                label: this.#xName!,
                labelSize: 20,
                labelFont: axis.font,
              }),
        },
        {
          ...axis,
          values: (_, ticks) => ticks.map(formatValue),
          // Wide enough for the longest label of every chart, so that their times line up.
          size: (_, labels) => {
            this.axisWidth = Math.max(40, ...(labels ?? []).map((text) => text.length * 7.5 + 14));
            return this.#group.axisWidth();
          },
        },
      ],
      series: [
        {},
        ...this.#data.series.map(({ name }, i): uPlot.Series => ({
          label: name,
          show: !this.#hidden.has(name),
          stroke: colors[i],
          width: 2,
          // Each line holds some of the values, so a missing one is no break.
          spanGaps: true,
          // Samples in x order are not in the order they came, so no line joins them.
          ...(byTime ? {} : { paths: () => null }),
          points: { size: 5, width: 0, fill: colors[i], show: byTime ? isSparse : true },
        })),
      ],
      cursor: {
        y: false,
        hover: { skip: [null] },
        drag: { x: true, y: false, setScale: false },
        points: { size: 9, width: 2, stroke: color("--card"), fill: (_, i) => colors[i - 1] },
        bind: {
          dblclick: () => () => {
            this.resetZoom();
            return null;
          },
        },
      },
      hooks: {
        setCursor: [
          () => {
            this.#updateLegend();
            // It also runs while uPlot is still being made.
            if (this.#chart) this.lead();
          },
        ],
        setSelect: [
          (chart) => {
            const { left, width } = chart.select;
            if (width <= 0) return;
            chart.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
            this.#setZoom([chart.posToVal(left, "x"), chart.posToVal(left + width, "x")]);
          },
        ],
      },
    };
  }

  /** The legend is ordinary page text, and nobody reads it faster than this. */
  #updateLegend() {
    if (this.#legendTimer) return;
    const wait = Math.max(0, LEGEND_MS - (performance.now() - this.#lastLegend));
    this.#legendTimer = setTimeout(() => {
      this.#legendTimer = undefined;
      this.#sendLegend();
    }, wait);
  }

  #sendLegend() {
    this.#lastLegend = performance.now();
    const cursor = this.#chart?.cursor;
    const index = cursor && cursor.left! >= 0 ? cursor.idx : null;
    const x = index == null ? undefined : this.#chart!.data[0][index];
    const hovers = x !== undefined;
    this.#onLegend({
      series: this.#data.series.map(({ name, values }, i) => {
        const at = hovers ? cursor!.idxs?.[i + 1] : null;
        const value = hovers
          ? at == null ? null : this.#chart!.data[i + 1]?.[at]
          : values.findLast((one) => one !== null);
        return { name, value: value ?? null, hidden: this.#hidden.has(name) };
      }),
      at: !hovers ? null : this.#xName === null ? formatTime(x) : `${this.#xName}: ${formatValue(x)}`,
      zoomed: (this.byTime ? this.#group.zoom : this.#zoom) !== null,
    });
  }
}

/** Whether a series has so few values in view that each can have a dot. */
function isSparse(chart: uPlot, series: number, first: number, last: number) {
  let left = chart.over.clientWidth / DOT_SPACE;
  const values = chart.data[series];
  for (let i = first; i <= last && left >= 0; i++) if (values[i] != null) left--;
  return left >= 0;
}
