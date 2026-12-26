import { findProblem, isSameKind, type Device } from "@/serial/devices";
import { portLabel } from "@/serial/ports";
import type { SerialSession } from "@/serial/session";

/** One row of the start screen. */
export type Board = {
  key: string;
  name: string;
  detail: string;
  /** The session that has this board open. */
  session?: SerialSession;
  /** The port, if the user already allowed exactly this board. */
  port?: SerialPort;
  device?: Device;
  warning?: string;
};

/** Combines what the system and the browser each know about the boards. */
export function listBoards(
  devices: Device[] | null, sessions: SerialSession[], idlePorts: SerialPort[],
): Board[] {
  const named = new Set((devices ?? []).map((device) => device.name));
  const boards: Board[] = (devices ?? []).map((device) => {
    const session = sessions.find((s) => s.state.get().device?.name === device.name);
    const twins = devices!.filter(
      (other) => other.vendorId === device.vendorId && other.productId === device.productId,
    );
    return {
      key: device.name,
      name: device.name,
      detail: device.product,
      device,
      session,
      // With twins, an allowed port could be either board.
      port: twins.length === 1 ? idlePorts.find((port) => isSameKind(port, device)) : undefined,
      warning: session ? undefined : findProblem(device),
    };
  });

  for (const session of sessions) {
    const { port, device } = session.state.get();
    if (device && named.has(device.name)) continue;
    const { name, id } = portLabel(port);
    boards.push({ key: `session-${session.id}`, name: device?.name ?? name, detail: device?.product ?? id, session });
  }
  if (!devices) {
    idlePorts.forEach((port, index) => {
      const { name, id } = portLabel(port);
      boards.push({ key: `port-${index}`, name, detail: id, port });
    });
  }
  return boards;
}
