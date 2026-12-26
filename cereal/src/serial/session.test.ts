import { describe, expect, it, vi } from "vitest";
import { bytes, FakePort, text } from "@/test/fakes";
import { DEFAULT_OPTIONS, SerialSession } from "./session";

async function connected() {
  const port = new FakePort();
  const session = new SerialSession(port.real);
  await session.connect();
  const received = () => {
    let all = "";
    session.log.replay((entry) => (all += text(entry.bytes)));
    return all;
  };
  return { port, session, received };
}
const status = (session: SerialSession) => session.state.get().status;

describe("SerialSession", () => {
  it("opens the chosen port, receives and sends", async () => {
    const { port, session, received } = await connected();
    expect(status(session)).toBe("open");
    expect(port.opens[0]).toMatchObject(DEFAULT_OPTIONS);
    port.say("hello");
    await vi.waitFor(() => expect(received()).toBe("hello"));
    expect(await session.send(bytes("hi"))).toBe(true);
    expect(port.sent).toEqual(["hi"]);
  });

  it("releases the port on disconnect", async () => {
    const { port, session } = await connected();
    await session.disconnect();
    expect(status(session)).toBe("closed");
    expect(port.readable).toBeNull();
    expect(await session.send(bytes("x"))).toBe(false);
  });

  it("reopens to apply a new baud rate", async () => {
    const { port, session } = await connected();
    await session.setOptions({ baudRate: 9600 });
    expect(status(session)).toBe("open");
    expect(port.opens.map((o) => o.baudRate)).toEqual([115200, 9600]);
  });

  it("keeps reading after a framing error", async () => {
    const { port, session, received } = await connected();
    const broken = port.controller;
    port.renew();
    broken.error(new DOMException("framing", "FramingError"));
    port.say("ok");
    await vi.waitFor(() => expect(received()).toBe("ok"));
    expect(status(session)).toBe("open");
  });

  it("reopens when the device comes back, retrying if access is late", async () => {
    const { port, session, received } = await connected();
    port.unplug();
    await vi.waitFor(() => expect(status(session)).toBe("waiting"));
    const back = new FakePort();
    back.failOpens = 1;
    void session.deviceReturned(back.real);
    await vi.waitFor(() => expect(status(session)).toBe("open"));
    back.say("again");
    await vi.waitFor(() => expect(received()).toBe("again"));
  });

  it("does not reopen after the user disconnects while waiting", async () => {
    const { port, session } = await connected();
    port.unplug();
    await vi.waitFor(() => expect(status(session)).toBe("waiting"));
    await session.disconnect();
    const back = new FakePort();
    void session.deviceReturned(back.real);
    await new Promise((r) => setTimeout(r, 20));
    expect(back.opens).toEqual([]);
    expect(status(session)).toBe("closed");
  });

  it("reports a port that will not open", async () => {
    const port = new FakePort();
    port.failOpens = 1;
    const session = new SerialSession(port.real);
    await session.connect();
    expect(status(session)).toBe("closed");
    expect(session.state.get().error).toMatch(/Could not open/);
  });

  describe("restarting the board", () => {
    const PULSE = [
      { dataTerminalReady: false, requestToSend: true },
      { dataTerminalReady: false, requestToSend: false },
    ];

    it("pulses RTS with DTR off when asked to, and when the user connects", async () => {
      const { port, session } = await connected();
      expect(port.signals).toEqual(PULSE);
      await session.reset();
      expect(port.signals).toEqual([...PULSE, ...PULSE]);
      await session.disconnect();
      await session.connect();
      expect(port.signals).toHaveLength(6);
    });

    it("reads before it restarts, so that no boot output is lost", async () => {
      const port = new FakePort();
      const setSignals = port.setSignals.bind(port);
      port.setSignals = async (signals) => {
        await setSignals(signals);
        if (!signals.requestToSend) port.say("boot");
      };
      const session = new SerialSession(port.real);
      await session.connect();
      await vi.waitFor(() => expect(session.log.size).toBe(4));
    });

    it("leaves the board alone if it is open, returns, or gets other settings", async () => {
      const { port, session } = await connected();
      await session.connect();
      await session.setOptions({ baudRate: 9600 });
      expect(port.signals).toHaveLength(2);
      port.unplug();
      await vi.waitFor(() => expect(status(session)).toBe("waiting"));
      const back = new FakePort();
      await session.deviceReturned(back.real);
      expect(status(session)).toBe("open");
      expect(back.signals).toEqual([]);
    });

    it("does not restart when that is turned off", async () => {
      const port = new FakePort();
      const session = new SerialSession(port.real);
      session.state.set({ restart: false });
      await session.connect();
      await session.use(port.real, DEFAULT_OPTIONS);
      expect(port.signals).toEqual([]);
    });

    it("connects without an error to a board that cannot restart", async () => {
      const port = new FakePort();
      port.setSignals = async () => {
        throw new DOMException("no signals", "NetworkError");
      };
      const session = new SerialSession(port.real);
      await session.connect();
      expect(session.state.get()).toMatchObject({ status: "open", error: null });
    });
  });
});
