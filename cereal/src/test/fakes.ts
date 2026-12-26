import type { LogEntry } from "@/serial/log";

export const bytes = (text: string) => new TextEncoder().encode(text);
export const text = (data: Uint8Array) => new TextDecoder().decode(data);

export const rx = (data: string | Uint8Array): LogEntry => ({
  direction: "rx",
  time: new Date(2024, 0, 1, 9, 5, 7, 42).getTime(),
  bytes: typeof data === "string" ? bytes(data) : data,
});

export class FakePort {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  controller!: ReadableStreamDefaultController<Uint8Array>;
  sent: string[] = [];
  opens: SerialOptions[] = [];
  signals: SerialOutputSignals[] = [];
  failOpens = 0;

  constructor(readonly vendor = 0x303a) {}
  getInfo = () => ({ usbVendorId: this.vendor, usbProductId: 0x1001 });

  async open(options: SerialOptions) {
    if (this.readable) throw new DOMException("already open", "InvalidStateError");
    if (this.failOpens-- > 0) throw new DOMException("no access", "NetworkError");
    this.opens.push(options);
    this.renew();
    this.writable = new WritableStream({ write: (chunk) => void this.sent.push(text(chunk)) });
  }
  renew() {
    this.readable = new ReadableStream({ start: (c) => void (this.controller = c) });
  }
  async close() {
    if (this.readable?.locked || this.writable?.locked) throw new TypeError("locked");
    this.readable = this.writable = null;
  }
  async setSignals(signals: SerialOutputSignals) {
    this.signals.push(signals);
  }
  say(message: string) {
    this.controller.enqueue(bytes(message));
  }
  unplug() {
    const { controller } = this;
    this.readable = null;
    controller.error(new DOMException("lost", "NetworkError"));
  }
  get real() {
    return this as unknown as SerialPort;
  }
}

export class FakeSerial extends EventTarget {
  allowed: FakePort[] = [];
  picks: FakePort[] = [];
  getPorts = async () => [...this.allowed];
  requestPort = async () => {
    const port = this.picks.shift();
    if (!port) throw new DOMException("none chosen", "NotFoundError");
    return port;
  };
  plug(port: FakePort) {
    const event = new Event("connect");
    Object.defineProperty(event, "target", { value: port });
    this.dispatchEvent(event);
  }
  get real() {
    return this as unknown as Serial;
  }
}
