import { MAX_SAMPLES, PlotData } from "@/serial/plot";
import type { SerialLog } from "@/serial/log";

const PAD = { top: 12, right: 12, bottom: 12, left: 56 };
const FRAME_MS = 1000 / 30;
const LEGEND_MS = 100;

export const seriesColor = (index: number) => `var(--series-${index + 1})`;

export type Legend = {
  names: string[];
  values: number[];
  /** How many samples before the newest one, or null for the newest. */
  ago: number | null;
};

export const formatValue = (n: number) =>
  Number.isNaN(n) ? "-" : String(Number(n.toPrecision(5)));

/** Round values that cover the range, about five of them. */
export function axisTicks(min: number, max: number) {
  if (min === max) {
    const room = Math.abs(min) * 0.1 || 1;
    min -= room;
    max += room;
  }
  const rough = (max - min) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
}

/**
 * Draws a log's values on a canvas. It draws at most 30 times a second, only
 * after a change, and not at all while the browser tab is hidden.
 */
export class PlotRenderer {
  #canvas: HTMLCanvasElement;
  #context: CanvasRenderingContext2D;
  #data: PlotData;
  #onLegend: (legend: Legend) => void;
  #observer: ResizeObserver;
  #colors: string[];
  #line: string;
  #text: string;
  #font: string;
  #surface: string;
  #width = 0;
  #height = 0;
  #hover: number | null = null;
  #frame = 0;
  #lastDraw = 0;
  #lastLegend = 0;
  #legendTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(canvas: HTMLCanvasElement, log: SerialLog, onLegend: (legend: Legend) => void) {
    this.#canvas = canvas;
    this.#context = canvas.getContext("2d")!;
    this.#onLegend = onLegend;
    const style = getComputedStyle(canvas);
    const color = (name: string) => style.getPropertyValue(name).trim();
    this.#colors = Array.from({ length: 8 }, (_, i) => color(`--series-${i + 1}`));
    this.#line = color("--border");
    this.#text = color("--muted-foreground");
    this.#surface = color("--card");
    this.#font = `12px ${style.fontFamily}`;
    this.#data = new PlotData(log, () => this.#schedule());
    this.#observer = new ResizeObserver(([entry]) => {
      this.#width = entry.contentRect.width;
      this.#height = entry.contentRect.height;
      const scale = window.devicePixelRatio;
      canvas.width = Math.round(this.#width * scale);
      canvas.height = Math.round(this.#height * scale);
      this.#draw();
    });
    this.#observer.observe(canvas);
  }

  pause(paused: boolean) {
    this.#data.freeze(paused);
  }

  /** Points at a position in CSS pixels from the left, or at nothing. */
  hover(x: number | null) {
    const width = this.#width - PAD.left - PAD.right;
    this.#hover =
      x === null ? null : Math.max(0, Math.round(((x - PAD.left) / width) * (MAX_SAMPLES - 1)));
    this.#lastDraw = this.#lastLegend = 0;
    this.#schedule();
  }

  dispose() {
    this.#data.dispose();
    this.#observer.disconnect();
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
    const { series, length } = this.#data;
    const c = this.#context;
    const scale = this.#canvas.width / (this.#width || 1);
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, this.#width, this.#height);
    this.#updateLegend();
    if (length === 0) return;

    let min = Infinity;
    let max = -Infinity;
    for (const one of series) {
      for (let i = 0; i < length; i++) {
        const v = this.#data.value(one, i);
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    const ticks = axisTicks(min, max);
    const low = ticks[0];
    const high = ticks[ticks.length - 1];
    const width = this.#width - PAD.left - PAD.right;
    const height = this.#height - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (i / (MAX_SAMPLES - 1)) * width;
    const y = (v: number) => PAD.top + ((high - v) / (high - low)) * height;

    c.lineWidth = 1;
    c.strokeStyle = this.#line;
    c.fillStyle = this.#text;
    c.font = this.#font;
    c.textAlign = "right";
    c.textBaseline = "middle";
    c.beginPath();
    for (const tick of ticks) {
      const at = Math.round(y(tick)) + 0.5;
      c.moveTo(PAD.left, at);
      c.lineTo(PAD.left + width, at);
      c.fillText(formatValue(tick), PAD.left - 10, at);
    }
    c.stroke();

    c.lineWidth = 2;
    c.lineJoin = "round";
    series.forEach((one, s) => {
      c.strokeStyle = this.#colors[s];
      c.beginPath();
      for (let i = 0; i < length; i++) {
        const v = this.#data.value(one, i);
        if (!Number.isNaN(v)) c.lineTo(x(i), y(v));
      }
      c.stroke();
    });

    const at = this.#hoverIndex();
    if (at === null) return;
    c.lineWidth = 1;
    c.strokeStyle = this.#text;
    c.beginPath();
    c.moveTo(x(at), PAD.top);
    c.lineTo(x(at), PAD.top + height);
    c.stroke();
    c.lineWidth = 2;
    c.strokeStyle = this.#surface;
    series.forEach((one, s) => {
      const v = this.#data.value(one, at);
      if (Number.isNaN(v)) return;
      c.fillStyle = this.#colors[s];
      c.beginPath();
      c.arc(x(at), y(v), 5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    });
  }

  #hoverIndex() {
    return this.#hover === null ? null : Math.min(this.#hover, this.#data.length - 1);
  }

  /** The legend is ordinary page text, and nobody reads it faster than this. */
  #updateLegend() {
    if (this.#legendTimer) return;
    const wait = Math.max(0, LEGEND_MS - (performance.now() - this.#lastLegend));
    this.#legendTimer = setTimeout(() => {
      this.#legendTimer = undefined;
      this.#lastLegend = performance.now();
      const { series, length } = this.#data;
      const at = this.#hoverIndex();
      this.#onLegend({
        names: series.map((s) => s.name),
        values: length ? series.map((s) => this.#data.value(s, at ?? length - 1)) : [],
        ago: at === null ? null : length - 1 - at,
      });
    }, wait);
  }
}
