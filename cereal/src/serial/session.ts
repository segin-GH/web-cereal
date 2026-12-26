import { Store } from "@/lib/store";
import type { Device } from "./devices";
import { SerialLog } from "./log";
import type { PlotChart } from "./plot-rules";

export type PortOptions = Required<
  Pick<SerialOptions, "baudRate" | "dataBits" | "stopBits" | "parity" | "flowControl">
>;

/** "waiting" means the device vanished and the session reopens it on return. */
export type Status = "closed" | "opening" | "open" | "waiting";

export type SessionState = {
  status: Status;
  port: SerialPort;
  options: PortOptions;
  /** Whether a connection made by the user restarts the board. */
  restart: boolean;
  /** The system's name for the port, once known. */
  device: Device | null;
  error: string | null;
};

export const DEFAULT_OPTIONS: PortOptions = {
  baudRate: 115200,
  dataBits: 8,
  stopBits: 1,
  parity: "none",
  flowControl: "none",
};

const REOPEN_TRIES = 6;
const REOPEN_DELAY = 300;
const RESET_PULSE = 100;
const COUNTER_INTERVAL = 200;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function describe(error: unknown) {
  if (error instanceof DOMException && error.name === "NetworkError") {
    return "Could not open the port. Close any other program or browser tab that uses it, then try again.";
  }
  return error instanceof Error ? error.message : String(error);
}

/** One serial port and its history. */
export class SerialSession {
  static #count = 0;
  readonly id = ++SerialSession.#count;
  readonly log = new SerialLog();
  readonly state: Store<SessionState>;
  /** Apart from the state, because it changes five times a second. */
  readonly traffic = new Store({ rx: 0, tx: 0 });
  /** What the plotter draws, from top to bottom. Nothing until the user chooses. */
  readonly plot = new Store<{ charts: PlotChart[] }>({ charts: [] });

  #reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  #writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  #readLoop: Promise<void> = Promise.resolve();
  #closing = false;
  /** Whether the user wants a connection. Stops reopening after Disconnect. */
  #wanted = false;
  #queue: Promise<unknown> = Promise.resolve();

  #rx = 0;
  #tx = 0;
  #counterTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(port: SerialPort, options = DEFAULT_OPTIONS) {
    this.state = new Store<SessionState>({ status: "closed", port, options, restart: true, device: null, error: null });
  }

  /** Moves this session to another port and opens it. */
  async use(port: SerialPort, options: PortOptions) {
    this.#wanted = true;
    await this.#run(async () => {
      await this.#close();
      this.state.set({ port, options, device: null });
      await this.#open();
      await this.#restart();
    });
  }

  async connect() {
    this.#wanted = true;
    await this.#run(async () => {
      if (this.state.get().status === "open") return;
      await this.#open();
      await this.#restart();
    });
  }

  async disconnect() {
    this.#wanted = false;
    await this.#run(async () => {
      await this.#close();
      this.state.set({ status: "closed", error: null });
    });
  }

  /** Web Serial cannot change an open port, so an open one is reopened. */
  async setOptions(change: Partial<PortOptions>) {
    this.state.set({ options: { ...this.state.get().options, ...change } });
    await this.#run(async () => {
      if (this.state.get().status !== "open") return;
      await this.#close();
      await this.#open();
    });
  }

  /** Sends bytes. Returns false if the port is closed or the write failed. */
  async send(bytes: Uint8Array, { echo = false } = {}) {
    const writer = this.#writer;
    if (!writer) return false;
    if (echo) this.log.append("tx", bytes);
    try {
      await writer.write(bytes);
    } catch (error) {
      if (!this.#closing && this.#writer === writer) {
        this.state.set({ error: `Could not send. ${String(error)}` });
      }
      return false;
    }
    this.#tx += bytes.length;
    this.#countSoon();
    return true;
  }

  async reset() {
    await this.#run(async () => {
      const { port, status } = this.state.get();
      if (status !== "open") return;
      try {
        await this.#pulse(port);
      } catch (error) {
        // Boards with native USB can drop off the bus during a reset.
        if (this.state.get().status === "open" && port.readable) {
          this.state.set({ error: `Could not reset the board. ${String(error)}` });
        }
      }
    });
  }

  clear() {
    this.log.clear();
    this.#rx = this.#tx = 0;
    this.traffic.set({ rx: 0, tx: 0 });
    this.state.set({ error: null });
  }

  // Operations run one at a time so that open and close never overlap.
  #run(operation: () => Promise<void>) {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => {});
    return result;
  }

  async #open(tries = 1) {
    const { port, options, status } = this.state.get();
    if (status === "open") return;
    this.state.set({ status: "opening", error: null });
    for (let attempt = 1; ; attempt++) {
      try {
        await port.open({ ...options, bufferSize: 64 * 1024 });
        break;
      } catch (error) {
        if (attempt >= tries || !this.#wanted) {
          this.state.set({ status: "closed", error: this.#wanted ? describe(error) : null });
          return;
        }
        await sleep(REOPEN_DELAY);
      }
    }
    this.#closing = false;
    this.#writer = port.writable!.getWriter();
    this.state.set({ status: "open" });
    this.#readLoop = this.#read(port);
  }

  /** ESP auto-reset circuit: RTS holds EN low, DTR off keeps normal boot. */
  async #pulse(port: SerialPort) {
    await port.setSignals({ dataTerminalReady: false, requestToSend: true });
    await sleep(RESET_PULSE);
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
  }

  /**
   * Starts the output from boot, after a connection made by the user. Not after
   * an automatic one: a board that leaves USB when it restarts would never stop.
   */
  async #restart() {
    const { port, status, restart } = this.state.get();
    // The port is being read already, so no boot output is lost.
    if (status !== "open" || !restart) return;
    // A board without the circuit stays connected as it is.
    await this.#pulse(port).catch(() => {});
  }

  async #close() {
    const { port, status } = this.state.get();
    if (status !== "open") return;
    this.#closing = true;
    await this.#reader?.cancel().catch(() => {});
    await this.#readLoop;
    await this.#release(port);
    this.state.set({ status: "closed" });
  }

  async #release(port: SerialPort) {
    const writer = this.#writer;
    this.#writer = null;
    if (writer) {
      await writer.abort().catch(() => {});
      writer.releaseLock();
    }
    await port.close().catch(() => {});
  }

  async #read(port: SerialPort) {
    // Framing, parity and overrun errors end one stream, then the port offers
    // a new one. "readable" turns null only when the device is gone.
    while (port.readable && !this.#closing) {
      const reader = port.readable.getReader();
      this.#reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          this.log.append("rx", value);
          this.#rx += value.length;
          this.#countSoon();
        }
      } catch (error) {
        if (port.readable && !this.#closing) {
          this.state.set({ error: `Bad data received, check the baud rate. ${String(error)}` });
        }
      } finally {
        reader.releaseLock();
        this.#reader = null;
      }
    }
    if (!this.#closing) this.#lost(port);
  }

  #lost(port: SerialPort) {
    if (this.#closing || this.state.get().port !== port) return;
    this.#closing = true;
    void this.#run(async () => {
      if (this.state.get().port !== port || this.state.get().status !== "open") return;
      await this.#reader?.cancel().catch(() => {});
      await this.#readLoop;
      await this.#release(port);
      this.state.set({ status: this.#wanted ? "waiting" : "closed", error: null });
    });
  }

  /** The browser says that this session's device is gone. */
  deviceRemoved() {
    const { status, port } = this.state.get();
    if (status === "open") this.#lost(port);
  }

  /** The device is back, possibly as a new port object. */
  async deviceReturned(port: SerialPort) {
    await this.#run(async () => {
      if (this.state.get().status !== "waiting" || !this.#wanted) return;
      this.state.set({ port });
      // The system may need a moment before it grants access to a new device.
      await this.#open(REOPEN_TRIES);
    });
  }

  #countSoon() {
    this.#counterTimer ??= setTimeout(() => {
      this.#counterTimer = undefined;
      this.traffic.set({ rx: this.#rx, tx: this.#tx });
    }, COUNTER_INTERVAL);
  }
}
