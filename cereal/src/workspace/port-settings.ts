import { DEFAULT_OPTIONS, type PortOptions } from "@/serial/session";

const LAST_USED = "cereal.port-options";

function key(port: SerialPort) {
  const { usbVendorId, usbProductId } = port.getInfo();
  return `${LAST_USED}.${usbVendorId ?? "none"}.${usbProductId ?? "none"}`;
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
