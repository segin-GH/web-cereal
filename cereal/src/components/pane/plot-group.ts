import { withRoom, type PlotRenderer, type Range } from "./plot-renderer";

const FRAME_MS = 1000 / 30;
/** A single time still needs an axis with some length, in milliseconds. */
const ROOM = 500;

type Span = { first: number; last: number; full: boolean };

/**
 * The times that charts on one time axis show. A chart with fast data drops its
 * old samples soon, so the axis starts where every such chart still has data.
 */
export function sharedRange(spans: Span[]): Range | null {
  if (spans.length === 0) return null;
  const full = spans.filter((one) => one.full);
  const first = full.length
    ? Math.max(...full.map((one) => one.first))
    : Math.min(...spans.map((one) => one.first));
  return withRoom(first, Math.max(...spans.map((one) => one.last)), ROOM);
}

/**
 * The charts of one plotter. They share their time axis, its zoom and the time
 * under the mouse. All draw together, at most 30 times a second, only after a
 * change, and not at all while the browser tab is hidden.
 */
export class PlotGroup {
  zoom: Range | null = null;
  #charts = new Set<PlotRenderer>();
  /** The chart under the mouse. */
  #pointed: PlotRenderer | null = null;
  #width = 0;
  #frame = 0;
  #lastDraw = 0;

  add(chart: PlotRenderer) {
    this.#charts.add(chart);
  }

  remove(chart: PlotRenderer) {
    this.leave(chart);
    this.#charts.delete(chart);
    this.schedule();
  }

  schedule() {
    this.#frame ||= requestAnimationFrame((now) => {
      this.#frame = 0;
      if (now - this.#lastDraw < FRAME_MS - 2) return this.schedule();
      this.#lastDraw = now;
      // After the log is cleared, new data would be outside the old zoom.
      if (!this.#timed().some((chart) => chart.span)) this.zoom = null;
      for (const chart of this.#charts) chart.draw();
      // uPlot applies the new times just after this, and the others must know them first.
      queueMicrotask(() => this.#pointed?.lead());
    });
  }

  range(): Range | null {
    if (this.zoom) return this.zoom;
    return sharedRange(this.#timed().flatMap((chart) => chart.span ?? []));
  }

  setZoom(range: Range | null) {
    this.zoom = range;
    this.schedule();
  }

  /** The width for every y axis. When it changes, charts already drawn follow. */
  axisWidth() {
    const width = Math.max(...[...this.#charts].map((chart) => chart.axisWidth));
    if (width !== this.#width) {
      this.#width = width;
      requestAnimationFrame(() => {
        for (const chart of this.#charts) chart.align();
      });
    }
    return width;
  }

  enter(chart: PlotRenderer) {
    this.#pointed = chart;
  }

  leave(chart: PlotRenderer) {
    if (this.#pointed !== chart) return;
    this.point(chart, null);
    this.#pointed = null;
  }

  /** Only the chart under the mouse leads the others. */
  point(chart: PlotRenderer, time: number | null) {
    if (this.#pointed !== chart || !chart.byTime) return;
    for (const other of this.#timed()) if (other !== chart) other.pointAt(time);
  }

  #timed() {
    return [...this.#charts].filter((chart) => chart.byTime);
  }
}
