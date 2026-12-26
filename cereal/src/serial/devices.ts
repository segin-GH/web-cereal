/** A serial port as the system knows it. The local server provides these. */
export type Device = {
  /** Such as "ttyUSB0". */
  name: string;
  vendorId: number;
  productId: number;
  product: string;
  /** The program that has the port open, if any. */
  usedBy: string | null;
  /** Whether the user's account may open the port. */
  allowed: boolean;
};

/** Null when the page is not served by the local server, or not on Linux. */
export async function fetchDevices(): Promise<Device[] | null> {
  try {
    const response = await fetch("/api/serial-devices");
    const devices: unknown = await response.json();
    return Array.isArray(devices) ? devices : null;
  } catch {
    return null;
  }
}

export function isSameKind(port: SerialPort, device: Device) {
  const { usbVendorId, usbProductId } = port.getInfo();
  return usbVendorId === device.vendorId && usbProductId === device.productId;
}

/**
 * Finds the device behind an open port. The browser gives only USB IDs, so for
 * identical boards it takes the one that is open and not already accounted for.
 */
export function findDevice(port: SerialPort, devices: Device[], taken: Set<string>) {
  const free = devices.filter((device) => isSameKind(port, device) && !taken.has(device.name));
  if (free.length === 1) return free[0];
  const open = free.filter((device) => device.usedBy);
  return open.length === 1 ? open[0] : null;
}

const BROWSERS = /^(chrome|chromium|msedge|brave|opera|vivaldi)/;

/** What stops a port from opening, as far as the system can tell. */
export function findProblem({ allowed, usedBy }: Device) {
  if (!allowed) {
    return "Your account can't open serial ports. Run: sudo usermod -aG dialout $USER, then log out and in.";
  }
  if (!usedBy) return undefined;
  return BROWSERS.test(usedBy) ? "In use by another browser tab or window." : `In use by ${usedBy}.`;
}
