import { describe, expect, it } from "vitest";
import { findDevice, type Device } from "@/serial/devices";
import { SerialSession } from "@/serial/session";
import { FakePort } from "@/test/fakes";
import { listBoards } from "./boards";

const device = (name: string, change: Partial<Device> = {}): Device => ({
  name, vendorId: 0x303a, productId: 0x1001, product: "ESP32-S3", usedBy: null, allowed: true, ...change,
});

describe("findDevice", () => {
  const port = new FakePort().real;

  it("matches by USB IDs", () => {
    const other = device("ttyUSB0", { vendorId: 0x10c4 });
    expect(findDevice(port, [other, device("ttyACM0")], new Set())?.name).toBe("ttyACM0");
    expect(findDevice(port, [other], new Set())).toBeNull();
  });

  it("tells identical boards apart by which one is open", () => {
    const twins = [device("ttyACM0"), device("ttyACM1", { usedBy: "chrome" })];
    expect(findDevice(port, twins, new Set())?.name).toBe("ttyACM1");
    expect(findDevice(port, twins, new Set(["ttyACM1"]))?.name).toBe("ttyACM0");
  });

  it("does not guess", () => {
    expect(findDevice(port, [device("ttyACM0"), device("ttyACM1")], new Set())).toBeNull();
  });
});

describe("listBoards", () => {
  it("connects directly to a board the user already allowed", () => {
    const port = new FakePort().real;
    expect(listBoards([device("ttyACM0")], [], [port])[0]).toMatchObject({ name: "ttyACM0", port });
  });

  it("asks the browser again when identical boards could be mixed up", () => {
    const boards = listBoards([device("ttyACM0"), device("ttyACM1")], [], [new FakePort().real]);
    expect(boards.map((board) => board.port)).toEqual([undefined, undefined]);
  });

  it("links an open board to its session and does not call it busy", () => {
    const session = new SerialSession(new FakePort().real);
    session.state.set({ device: device("ttyACM0") });
    const boards = listBoards([device("ttyACM0", { usedBy: "chrome" })], [session], []);
    expect(boards).toHaveLength(1);
    expect(boards[0]).toMatchObject({ session, warning: undefined });
  });

  it("warns about a busy board and a missing permission", () => {
    const boards = listBoards([device("a", { usedBy: "picocom" }), device("b", { allowed: false }), device("c", { usedBy: "chrome" })], [], []);
    expect(boards[2].warning).toBe("In use by another browser tab or window.");
    expect(boards[0].warning).toBe("In use by picocom.");
    expect(boards[1].warning).toMatch(/dialout/);
  });

  it("falls back to USB IDs without the local server", () => {
    expect(listBoards(null, [], [new FakePort().real])[0]).toMatchObject({ name: "Espressif", detail: "303A:1001" });
  });
});
