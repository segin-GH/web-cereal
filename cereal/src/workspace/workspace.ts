import { Store } from "@/lib/store";
import { fetchDevices, findDevice, findProblem, isSameKind, type Device } from "@/serial/devices";
import { SerialSession } from "@/serial/session";
import type { Board } from "./boards";
import {
  removePane, resizeSplit, splitPane, type Direction, type Layout,
} from "./layout";
import { loadOptions, loadPlot, loadRestart } from "./port-settings";

export type View = "terminal" | "plotter";
export type Pane = { id: string; session: SerialSession | null; view: View };

type State = {
  panes: Record<string, Pane>;
  /** In the order they were opened. */
  sessions: SerialSession[];
  /** Ports the user already allowed that no session uses. */
  idlePorts: SerialPort[];
  /** Every serial port on the computer, or null where the page cannot know. */
  devices: Device[] | null;
  error: string | null;
};

export const MAX_PANES = 8;

/** The views of a session that panes show, leaving out one pane if given. */
export function openViews(panes: Record<string, Pane>, session: SerialSession, exceptId?: string) {
  return new Set(
    Object.values(panes)
      .filter((pane) => pane.session === session && pane.id !== exceptId)
      .map((pane) => pane.view),
  );
}

function sameDevice(a: SerialPort, b: SerialPort) {
  const x = a.getInfo();
  const y = b.getInfo();
  return (
    x.usbVendorId !== undefined &&
    x.usbVendorId === y.usbVendorId &&
    x.usbProductId === y.usbProductId
  );
}

/** The panes on screen and the port sessions they share. */
export class Workspace {
  readonly state: Store<State>;
  /** Apart from the state, so that a drag redraws no pane. */
  readonly layout = new Store<{ root: Layout }>({ root: { type: "pane", id: "1" } });
  #serial: Serial | undefined;
  #readDevices: typeof fetchDevices;
  #nextId = 2;
  /** Sessions with a device on its way back to them. */
  #reopening = new Set<SerialSession>();
  /** One at a time, so that each lookup knows which names are taken. */
  #naming: Promise<void> = Promise.resolve();

  constructor(serial: Serial | undefined, readDevices = fetchDevices) {
    this.#serial = serial;
    this.#readDevices = readDevices;
    this.state = new Store<State>({
      panes: { 1: { id: "1", session: null, view: "terminal" } },
      sessions: [],
      idlePorts: [],
      devices: null,
      error: null,
    });
    serial?.addEventListener("connect", (event) => this.#returned(event.target as SerialPort));
    serial?.addEventListener("disconnect", (event) => this.#removed(event.target as SerialPort));
    void this.#refreshPorts();
    void this.refreshDevices();
  }

  get supported() {
    return this.#serial !== undefined;
  }

  /** Reads the port names again. Returns false where they are not available. */
  async refreshDevices() {
    const devices = await this.#readDevices();
    // Most checks find no change, and then nothing needs to redraw.
    if (JSON.stringify(devices) !== JSON.stringify(this.state.get().devices)) {
      this.state.set({ devices });
    }
    return devices !== null;
  }

  /** Opens a board from the list, asking the browser for access if needed. */
  openBoard(paneId: string, { port, device }: Board) {
    return port ? this.openPort(paneId, port) : this.choosePort(paneId, device);
  }

  /**
   * Shows the browser's port list, narrowed to one kind of device if given.
   * Must be called from a user gesture.
   */
  async choosePort(paneId: string, device?: Device) {
    const filters = device && [{ usbVendorId: device.vendorId, usbProductId: device.productId }];
    this.state.set({ error: null });
    try {
      await this.openPort(paneId, await this.#serial!.requestPort({ filters }));
    } catch (error) {
      // NotFoundError means the user closed the list without choosing.
      if (error instanceof DOMException && error.name === "NotFoundError") return;
      this.state.set({ error: String(error) });
    }
  }

  /**
   * Opens a port in a pane. If another pane has it open, both share it, and
   * this pane takes the view that is not on screen yet.
   */
  async openPort(paneId: string, port: SerialPort) {
    const { panes, sessions } = this.state.get();
    const pane = panes[paneId];
    if (!pane) return;
    const existing = sessions.find((session) => session.state.get().port === port);
    if (existing) {
      const taken = openViews(panes, existing, paneId);
      const view = [pane.view, "terminal" as const, "plotter" as const].find((v) => !taken.has(v));
      if (!view) {
        this.state.set({ error: "That board's terminal and plotter are both open already." });
        return;
      }
      this.show(paneId, existing, view);
      if (existing.state.get().status === "closed") await existing.connect();
    } else if (pane.session) {
      pane.session.plot.set({ charts: loadPlot(port) });
      pane.session.state.set({ restart: loadRestart(port) });
      await pane.session.use(port, loadOptions(port));
      await this.#refreshPorts();
    } else {
      const session = new SerialSession(port, loadOptions(port));
      session.plot.set({ charts: loadPlot(port) });
      session.state.set({ restart: loadRestart(port) });
      this.#watch(session);
      this.state.set({
        sessions: [...sessions, session],
        idlePorts: this.state.get().idlePorts.filter((p) => p !== port),
      });
      this.show(paneId, session, pane.view);
      await session.connect();
    }
  }

  show(paneId: string, session: SerialSession, view: View) {
    this.#setPane(paneId, { session, view });
    this.#dropUnused();
  }

  setView(paneId: string, view: View) {
    this.#setPane(paneId, { view });
  }

  split(paneId: string, direction: Direction) {
    const { panes } = this.state.get();
    if (!panes[paneId] || Object.keys(panes).length >= MAX_PANES) return;
    const id = String(this.#nextId++);
    // The pane exists before the layout shows it.
    this.state.set({ panes: { ...panes, [id]: { id, session: null, view: "terminal" } } });
    this.layout.set({ root: splitPane(this.layout.get().root, paneId, direction, id, `split-${id}`) });
  }

  /** Closes a pane. Its port closes too, unless another pane shows it. */
  close(paneId: string) {
    const next = removePane(this.layout.get().root, paneId);
    if (!next) {
      this.#setPane(paneId, { session: null, view: "terminal" });
    } else {
      this.layout.set({ root: next });
      const { [paneId]: _, ...panes } = this.state.get().panes;
      this.state.set({ panes });
    }
    this.#dropUnused();
  }

  resize(splitId: string, ratio: number) {
    this.layout.set({ root: resizeSplit(this.layout.get().root, splitId, ratio) });
  }

  #setPane(paneId: string, change: Partial<Pane>) {
    const { panes } = this.state.get();
    if (!panes[paneId]) return;
    this.state.set({ panes: { ...panes, [paneId]: { ...panes[paneId], ...change } } });
  }

  /** Ends sessions that no pane shows, which also frees their history. */
  #dropUnused() {
    const { panes, sessions } = this.state.get();
    const shown = new Set(Object.values(panes).map((pane) => pane.session));
    const unused = sessions.filter((session) => !shown.has(session));
    if (unused.length === 0) return;
    this.state.set({ sessions: sessions.filter((session) => shown.has(session)) });
    void Promise.all(unused.map((session) => session.disconnect())).then(() => this.#refreshPorts());
  }

  async #refreshPorts() {
    const ports = (await this.#serial?.getPorts().catch(() => [])) ?? [];
    const used = new Set(this.state.get().sessions.map((session) => session.state.get().port));
    this.state.set({ idlePorts: ports.filter((port) => !used.has(port)) });
  }

  /**
   * Looks up the port's name each time it opens, as replugging can change it,
   * and the reason each time it does not open.
   */
  #watch(session: SerialSession) {
    let before = session.state.get().status;
    session.state.subscribe(() => {
      const { status, error } = session.state.get();
      const opened = status === "open" && before !== "open";
      const failed = status === "closed" && before === "opening" && error !== null;
      before = status;
      if (opened) this.#naming = this.#naming.then(() => this.#name(session));
      if (failed) this.#naming = this.#naming.then(() => this.#explain(session));
    });
  }

  async #name(session: SerialSession) {
    await this.refreshDevices();
    const { devices, sessions } = this.state.get();
    const { port, status } = session.state.get();
    if (!devices || status !== "open") return;
    const others = sessions.filter((s) => s !== session && s.state.get().status === "open");
    const taken = new Set(others.flatMap((s) => s.state.get().device?.name ?? []));
    session.state.set({ device: findDevice(port, devices, taken) });
  }

  async #explain(session: SerialSession) {
    await this.refreshDevices();
    const { port, status } = session.state.get();
    const matches = (this.state.get().devices ?? []).filter((device) => isSameKind(port, device));
    // With identical boards, this could blame the wrong one.
    if (status !== "closed" || matches.length !== 1) return;
    const [device] = matches;
    const problem = findProblem(device);
    session.state.set({
      device,
      ...(problem && { error: `Could not open ${device.name}. ${problem}` }),
    });
  }

  #removed(port: SerialPort) {
    this.state.get().sessions.find((s) => s.state.get().port === port)?.deviceRemoved();
    void this.#refreshPorts();
  }

  /** Gives a returning device to one waiting session, so two never fight over it. */
  async #returned(port: SerialPort) {
    const { sessions } = this.state.get();
    const known = sessions.find((s) => s.state.get().port === port);
    const session = known ?? sessions.find((s) => {
      const state = s.state.get();
      return state.status === "waiting" && !this.#reopening.has(s) && sameDevice(state.port, port);
    });
    if (session) {
      this.#reopening.add(session);
      await session.deviceReturned(port);
      this.#reopening.delete(session);
    }
    await this.#refreshPorts();
  }
}
