import { useStore } from "@/lib/store";
import type { Device } from "@/serial/devices";
import { portLabel, portNumber } from "@/serial/ports";
import { workspace } from "@/workspace";

/** The system name when known, such as ttyUSB0, or else the USB IDs. */
export function PortName({ port, device }: { port: SerialPort; device: Device | null }) {
  const { sessions } = useStore(workspace.state);
  const { name, id } = portLabel(port);
  const detail = device
    ? name
    : `${id} ${portNumber(port, sessions.map((session) => session.state.get().port))}`.trim();
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="truncate">{device?.name ?? name}</span>
      <span className="text-muted-foreground tabular-nums @max-lg:hidden">{detail}</span>
    </span>
  );
}
