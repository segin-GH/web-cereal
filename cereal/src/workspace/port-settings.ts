import { isPlotValue, type PlotValue } from "@/serial/plot-rules";
import { DEFAULT_OPTIONS, type PortOptions } from "@/serial/session";

const LAST_USED = "cereal.port-options";

const PLOT = "cereal.plot";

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

/** The values to plot are remembered per kind of device. */
export function loadPlot(port: SerialPort): PlotValue[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(port, PLOT)) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isPlotValue) : [];
  } catch {
    return [];
  }
}

export function savePlot(port: SerialPort, values: PlotValue[]) {
  try {
    localStorage.setItem(key(port, PLOT), JSON.stringify(values));
  } catch {
    // As above, they then last until the page closes.
  }
}
