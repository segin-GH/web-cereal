const VENDORS: Record<number, string> = {
  0x303a: "Espressif",
  0x10c4: "CP210x",
  0x1a86: "CH340",
  0x0403: "FTDI",
  0x2341: "Arduino",
  0x2e8a: "Raspberry Pi",
  0x0483: "STM32",
  0x239a: "Adafruit",
};

const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");

/** For when the system name is unknown. Web Serial itself gives only USB IDs. */
export function portLabel(port: SerialPort) {
  const { usbVendorId, usbProductId } = port.getInfo();
  if (usbVendorId === undefined) return { name: "Serial port", id: "" };
  return {
    name: VENDORS[usbVendorId] ?? "USB serial",
    id: `${hex(usbVendorId)}:${hex(usbProductId ?? 0)}`,
  };
}

/** Numbers boards that look the same, since their USB IDs cannot tell them apart. */
export function portNumber(port: SerialPort, ports: SerialPort[]) {
  const { name, id } = portLabel(port);
  const same = ports.filter((other) => {
    const label = portLabel(other);
    return label.name === name && label.id === id;
  });
  return same.length > 1 ? `#${same.indexOf(port) + 1}` : "";
}
