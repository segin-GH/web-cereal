import { readCharts, type PlotChart } from "@/serial/plot-rules";
import { DEFAULT_OPTIONS, type PortOptions } from "@/serial/session";

const LAST_USED = "cereal.port-options";
const PLOT = "cereal.plot";
const RESTART = "cereal.restart";

function key(port: SerialPort, prefix = LAST_USED) {
  const { usbVendorId, usbProductId } = port.getInfo();
  return `${prefix}.${usbVendorId ?? "none"}.${usbProductId ?? "none"}`;
}

/** Settings are remembered per kind of device, then from the last one used. */
export function loadOptions(port: SerialPort): PortOptions {
  try {
    const saved = localStorage.getItem(key(port)) ?? localStorage.getItem(LAST_USED) ?? "{}";
    return { ...DEFAULT_OPTIONS, ...JSON.parse(saved) };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

export function saveOptions(port: SerialPort, options: PortOptions) {
  try {
    const text = JSON.stringify(options);
    localStorage.setItem(key(port), text);
    localStorage.setItem(LAST_USED, text);
  } catch {
    // Storage can be blocked. The settings then last until the page closes.
  }
}

/** Whether connecting restarts the board. Remembered per kind of device, and on at first. */
export function loadRestart(port: SerialPort) {
  try {
    return localStorage.getItem(key(port, RESTART)) !== "off";
  } catch {
    return true;
  }
}

export function saveRestart(port: SerialPort, restart: boolean) {
  try {
    localStorage.setItem(key(port, RESTART), restart ? "on" : "off");
  } catch {
    // As above, it then lasts until the page closes.
  }
}

/** The charts are remembered per kind of device. */
export function loadPlot(port: SerialPort): PlotChart[] {
  try {
    return readCharts(JSON.parse(localStorage.getItem(key(port, PLOT)) ?? "[]"));
  } catch {
    return [];
  }
}

export function savePlot(port: SerialPort, charts: PlotChart[]) {
  try {
    localStorage.setItem(key(port, PLOT), JSON.stringify(charts.map((one) => one.values)));
  } catch {
    // As above, they then last until the page closes.
  }
}
