import uPlot from "uplot";
import { formatTime } from "@/serial/format";
import type { SerialLog } from "@/serial/log";
import { MAX_SERIES, PlotData } from "@/serial/plot";
import type { PlotValue } from "@/serial/plot-rules";

const FRAME_MS = 1000 / 30;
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

export const NO_LEGEND: Legend = { series: [], at: null, zoomed: false };

/** Whole numbers stay exact, and others lose their float noise. */
export const formatValue = (n: number | null) =>
  n === null ? "-" : String(Number.isInteger(n) ? n : Number(n.toPrecision(7)));

/** Labels for the time axis, as precise as the distance between them. */
export function formatTicks(times: number[], step: number) {
  return times.map((time) => formatTime(time).slice(0, step < 1000 ? 12 : step < 60_000 ? 8 : 5));
}

/** One value still needs an axis with some length. */
export function withRoom(min: number, max: number, room: number): [number, number] {
  return min === max ? [min - room, max + room] : [min, max];
}

/**
 * Draws a log's values with uPlot. It draws at most 30 times a second, only
 * after a change, and not at all while the browser tab is hidden.
 */
export class PlotRenderer {
  #container: HTMLElement;
  #data: PlotData;
  #xName: string | null;
  #onLegend: (legend: Legend) => void;
  #observer: ResizeObserver;
  #chart: uPlot | null = null;
  /** The series the chart was made for. */
  #names = "";
  #hidden = new Set<string>();
  #zoomed = false;
  #width = 0;
  #height = 0;
  #frame = 0;
  #lastDraw = 0;
  #lastLegend = 0;
  #legendTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    container: HTMLElement,
    log: SerialLog,
    values: PlotValue[],
    onLegend: (legend: Legend) => void,
  ) {
    this.#container = container;
    this.#onLegend = onLegend;
    this.#xName = values.find((one) => one.x)?.x?.name ?? null;
    this.#data = new PlotData(log, values, () => this.#schedule());
    this.#observer = new ResizeObserver(([entry]) => {
      this.#width = Math.floor(entry.contentRect.width);
      this.#height = Math.floor(entry.contentRect.height);
      if (this.#chart) this.#chart.setSize({ width: this.#width, height: this.#height });
      else this.#draw();
    });
    this.#observer.observe(container);
    this.#updateLegend();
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
    this.#zoomed = false;
    this.#draw();
    this.#sendLegend();
  }

  dispose() {
    this.#data.dispose();
    this.#observer.disconnect();
    this.#chart?.destroy();
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#legendTimer);
  }

  #schedule() {
    this.#frame ||= requestAnimationFrame((now) => {
      this.#frame = 0;
      if (now - this.#lastDraw < FRAME_MS - 2) return this.#schedule();
      this.#lastDraw = now;
      this.#draw();
    });
  }

  #draw() {
    this.#updateLegend();
    if (this.#width <= 0 || this.#height <= 0) return;
    const { x, values } = this.#data.samples();
    const names = JSON.stringify(this.#data.series.map((one) => one.name));
    if (names !== this.#names) {
      this.#names = names;
      this.#zoomed = false;
      this.#chart?.destroy();
      this.#chart = null;
    }
    if (this.#data.series.length === 0) return;
    if (!this.#chart) {
      this.#chart = new uPlot(this.#options(), [x, ...values], this.#container);
    } else {
      this.#chart.setData([x, ...values], !this.#zoomed);
      if (this.#zoomed) this.#chart.redraw();
    }
  }

  #options(): uPlot.Options {
    const style = getComputedStyle(this.#container);
    const color = (name: string) => style.getPropertyValue(name).trim();
    const colors = Array.from({ length: MAX_SERIES }, (_, i) => color(`--series-${i + 1}`));
    const byTime = this.#xName === null;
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
          range: (chart, min, max) => {
            // An empty chart has no limits yet.
            if (min === null || max === null) return [null, null];
            // For a single time, uPlot would show a whole day.
            const all = chart.data[0];
            if (all.length > 0 && all[0] === all[all.length - 1]) max = min = all[0];
            return withRoom(min, max, byTime ? 500 : Math.abs(min) * 0.1 || 1);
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
          // Wide enough for the longest label.
          size: (_, labels) => Math.max(40, ...(labels ?? []).map((text) => text.length * 7.5 + 14)),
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
        drag: { x: true, y: false },
        points: { size: 9, width: 2, stroke: color("--card"), fill: (_, i) => colors[i - 1] },
        bind: {
          dblclick: () => () => {
            this.resetZoom();
            return null;
          },
        },
      },
      hooks: {
        setCursor: [() => this.#updateLegend()],
        setSelect: [
          (chart) => {
            if (chart.select.width > 0) this.#zoomed = true;
            this.#updateLegend();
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
      zoomed: this.#zoomed,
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
