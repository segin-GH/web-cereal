// Runs in the page before the app. Replaces Web Serial with simulated boards.
(() => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  class FakePort {
    readable = null;
    writable = null;
    sent = [];
    opens = [];
    signals = [];

    constructor(vendor = 0x303a, product = 0x1001) {
      this.info = { usbVendorId: vendor, usbProductId: product };
    }
    getInfo() {
      return this.info;
    }
    async open(options) {
      if (this.readable) throw new DOMException("already open", "InvalidStateError");
      this.opens.push(options);
      this.readable = new ReadableStream({ start: (c) => void (this.controller = c) });
      this.writable = new WritableStream({
        write: (bytes) => {
          const text = decoder.decode(bytes);
          this.sent.push(text);
          if (text.startsWith("version")) this.say("cereal-sensor v0.3.1\r\n");
        },
      });
    }
    async close() {
      if (this.readable?.locked || this.writable?.locked) throw new TypeError("locked");
      this.readable = this.writable = null;
    }
    async setSignals(signals) {
      this.signals.push(signals);
    }
    say(text) {
      this.controller.enqueue(encoder.encode(text));
    }
    unplug() {
      const { controller } = this;
      this.readable = null;
      controller.error(new DOMException("lost", "NetworkError"));
    }
  }

  const serial = new EventTarget();
  const ports = [];
  let next = 0;
  serial.requestPort = async (options) => {
    window.fake.filters = options?.filters;
    return ports[next++ % ports.length];
  };
  serial.getPorts = async () => [];

  /** Sends IMU log lines from every open port, in chunks of the given size. */
  function stream(bytesPerSecond, chunkSize) {
    let line = 0;
    let text = "";
    while (text.length < 200_000) {
      const t = line * 0.05;
      const value = (n) => n.toFixed(3);
      text += `I (${line * 5}) imu: x:${value(Math.sin(t))} y:${value(Math.cos(t))} z:${value(Math.sin(t / 3))}\r\n`;
      line++;
    }
    const bytes = encoder.encode(text);
    const start = performance.now();
    let sent = 0;
    const timer = setInterval(() => {
      const due = ((performance.now() - start) / 1000) * bytesPerSecond;
      while (sent < due) {
        const at = sent % (bytes.length - chunkSize);
        for (const port of ports) {
          if (port.readable) port.controller.enqueue(bytes.slice(at, at + chunkSize));
        }
        sent += chunkSize;
      }
    }, 4);
    return () => clearInterval(timer);
  }

  window.fake = {
    ports,
    stream,
    add: (vendor, product) => ports.push(new FakePort(vendor, product)),
    pick: (index) => void (next = index),
    replug(index) {
      ports[index] = new FakePort(ports[index].info.usbVendorId, ports[index].info.usbProductId);
      const event = new Event("connect");
      Object.defineProperty(event, "target", { value: ports[index] });
      serial.dispatchEvent(event);
    },
  };
  Object.defineProperty(Navigator.prototype, "serial", { value: serial, configurable: true });
})();
