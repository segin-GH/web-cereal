import { describe, expect, it, vi } from "vitest";
import { FakePort, FakeSerial } from "@/test/fakes";
import { MAX_PANES, Workspace } from "./workspace";

function setup(...picks: FakePort[]) {
  const serial = new FakeSerial();
  serial.picks = picks;
  const workspace = new Workspace(serial.real, async () => null);
  const pane = (id: string) => workspace.state.get().panes[id];
  const statuses = () => workspace.state.get().sessions.map((s) => s.state.get().status);
  return { serial, workspace, pane, statuses };
}

describe("Workspace", () => {
  it("runs a different port in each pane", async () => {
    const a = new FakePort();
    const b = new FakePort();
    const { workspace, pane, statuses } = setup(a, b);
    await workspace.choosePort("1");
    workspace.split("1", "row");
    await workspace.choosePort("2");
    expect(statuses()).toEqual(["open", "open"]);
    a.say("from a");
    await vi.waitFor(() => expect(pane("1").session!.log.size).toBe(6));
    expect(pane("2").session!.log.size).toBe(0);
  });

  it("shares one session between a terminal and a plotter", async () => {
    const port = new FakePort();
    const { workspace, pane, statuses } = setup(port);
    await workspace.choosePort("1");
    workspace.split("1", "row");
    workspace.show("2", pane("1").session!, "plotter");
    expect(pane("2").session).toBe(pane("1").session);
    workspace.close("1");
    expect(statuses()).toEqual(["open"]);
    workspace.close("2");
    await vi.waitFor(() => expect(port.readable).toBeNull());
    expect(statuses()).toEqual([]);
  });

  it("shares the session when a port that is open elsewhere is chosen", async () => {
    const port = new FakePort();
    const { workspace, pane } = setup(port, port);
    await workspace.choosePort("1");
    workspace.split("1", "row");
    await workspace.choosePort("2");
    expect(pane("2").session).toBe(pane("1").session);
    expect(port.opens).toHaveLength(1);
    expect([pane("1").view, pane("2").view]).toEqual(["terminal", "plotter"]);
  });

  it("does not open a third view of one port", async () => {
    const port = new FakePort();
    const { workspace, pane } = setup(port, port, port);
    await workspace.choosePort("1");
    workspace.split("1", "row");
    await workspace.choosePort("2");
    workspace.split("2", "row");
    await workspace.choosePort("3");
    expect(pane("3").session).toBeNull();
    expect(workspace.state.get().error).toMatch(/both open already/);
  });

  it("closes the old port when a pane changes to another", async () => {
    const a = new FakePort();
    const b = new FakePort();
    const { workspace, statuses } = setup(a, b);
    await workspace.choosePort("1");
    await workspace.choosePort("1");
    expect(a.readable).toBeNull();
    expect(b.readable).not.toBeNull();
    expect(statuses()).toEqual(["open"]);
  });

  it("does nothing when the user cancels the port list", async () => {
    const { workspace, pane } = setup();
    await workspace.choosePort("1");
    expect(pane("1").session).toBeNull();
    expect(workspace.state.get().error).toBeNull();
  });

  it("offers allowed ports until one is opened", async () => {
    const { serial, workspace } = setup();
    const port = new FakePort();
    serial.allowed = [port];
    serial.plug(port);
    await vi.waitFor(() => expect(workspace.state.get().idlePorts).toEqual([port]));
    await workspace.openPort("1", port.real);
    expect(workspace.state.get().idlePorts).toEqual([]);
  });

  it("gives two identical returning boards to two sessions", async () => {
    const boards = [new FakePort(), new FakePort()];
    const { serial, workspace, statuses } = setup(...boards);
    await workspace.choosePort("1");
    workspace.split("1", "row");
    await workspace.choosePort("2");
    boards.forEach((board) => board.unplug());
    await vi.waitFor(() => expect(statuses()).toEqual(["waiting", "waiting"]));
    const back = [new FakePort(), new FakePort()];
    back.forEach((board) => serial.plug(board));
    await vi.waitFor(() => expect(statuses()).toEqual(["open", "open"]));
    expect(back.map((board) => board.opens.length)).toEqual([1, 1]);
  });

  it("does not give a returning board to a session for another kind", async () => {
    const board = new FakePort(0x303a);
    const { serial, workspace, statuses } = setup(board);
    await workspace.choosePort("1");
    board.unplug();
    await vi.waitFor(() => expect(statuses()).toEqual(["waiting"]));
    const other = new FakePort(0x10c4);
    serial.plug(other);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(other.opens).toEqual([]);
  });

  it("empties the last pane instead of removing it", async () => {
    const { workspace, pane } = setup(new FakePort());
    await workspace.choosePort("1");
    workspace.close("1");
    expect(pane("1").session).toBeNull();
  });

  it("stops splitting at the limit", () => {
    const { workspace } = setup();
    for (let i = 0; i < 20; i++) workspace.split("1", "row");
    expect(Object.keys(workspace.state.get().panes)).toHaveLength(MAX_PANES);
  });

  it("names each of two identical boards correctly", async () => {
    const ports = [new FakePort(), new FakePort()];
    const serial = new FakeSerial();
    serial.picks = [ports[1], ports[0]];
    const workspace = new Workspace(serial.real, async () =>
      ports.map((port, i) => ({
        name: `ttyACM${i}`, vendorId: 0x303a, productId: 0x1001, product: "ESP32-S3",
        usedBy: port.readable ? "chrome" : null, allowed: true,
      })),
    );
    await workspace.choosePort("1");
    workspace.split("1", "row");
    await workspace.choosePort("2");
    const names = () => workspace.state.get().sessions.map((s) => s.state.get().device?.name);
    await vi.waitFor(() => expect(names()).toEqual(["ttyACM1", "ttyACM0"]));
  });

  it("says why a port did not open", async () => {
    const port = new FakePort();
    port.failOpens = 1;
    const serial = new FakeSerial();
    serial.picks = [port];
    const workspace = new Workspace(serial.real, async () => [{
      name: "ttyACM0", vendorId: 0x303a, productId: 0x1001, product: "ESP32-S3",
      usedBy: "picocom", allowed: true,
    }]);
    await workspace.choosePort("1");
    const state = () => workspace.state.get().sessions[0].state.get();
    await vi.waitFor(() => expect(state().error).toBe("Could not open ttyACM0. In use by picocom."));
    expect(state().device?.name).toBe("ttyACM0");
    await workspace.state.get().sessions[0].connect();
    expect(state()).toMatchObject({ status: "open", error: null });
  });
});
