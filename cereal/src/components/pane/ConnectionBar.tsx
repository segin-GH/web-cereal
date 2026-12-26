import {
  DownloadIcon, PauseIcon, PlayIcon, RotateCcwIcon, Settings2Icon, Trash2Icon, UnplugIcon, UsbIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { PortOptions, SerialSession, Status } from "@/serial/session";
import { workspace } from "@/workspace";
import { saveOptions } from "@/workspace/port-settings";
import type { View } from "@/workspace/workspace";
import { Hint } from "./Hint";
import { IconButton } from "./IconButton";
import { OptionSelect } from "./OptionSelect";
import { PortName } from "./PortName";

export type ViewOptions = {
  timestamps: boolean;
  showSent: boolean;
  paused: boolean;
};

const BAUD_RATES = [
  9600, 19200, 38400, 57600, 74880, 115200, 230400, 460800, 921600, 1500000, 2000000,
].map((n) => ({ value: n, label: String(n) }));

const STATUS: Record<Status, { text: string; dot: string }> = {
  closed: { text: "Disconnected", dot: "bg-muted-foreground" },
  opening: { text: "Connecting", dot: "bg-primary" },
  open: { text: "Connected", dot: "bg-success" },
  waiting: { text: "Waiting for the board to return", dot: "bg-destructive" },
};

type Props = {
  paneId: string;
  session: SerialSession;
  view: View;
  options: ViewOptions;
  onChange: (change: Partial<ViewOptions>) => void;
  onSave: () => void;
  hasOutput: boolean;
};

/** One row for the port and its output. */
export function ConnectionBar({ paneId, session, view, options, onChange, onSave, hasOutput }: Props) {
  const { port, device, status, options: portOptions } = useStore(session.state);
  const busy = status === "opening";
  const active = status === "open" || status === "waiting";
  const { text, dot } = STATUS[status];

  function changePort(change: Partial<PortOptions>) {
    void session.setOptions(change);
    saveOptions(port, session.state.get().options);
  }

  return (
    <div className="flex items-center gap-1.5 border-b p-1.5 whitespace-nowrap @max-md:gap-0.5">
      <Hint text={`${text}${device ? `, /dev/${device.name}, ${device.product}` : ""}. Click to change port.`}>
        <Button
          variant="outline"
          size="sm"
          className="min-w-0 shrink"
          disabled={busy}
          onClick={() => workspace.choosePort(paneId)}
        >
          <span className={cn("size-2 shrink-0 rounded-full", dot)} />
          <PortName port={port} device={device} />
        </Button>
      </Hint>
      <span role="status" className="sr-only">{text}</span>
      <OptionSelect
        label="Baud rate"
        hint="bottom"
        items={BAUD_RATES}
        value={portOptions.baudRate}
        disabled={busy}
        onChange={(baudRate) => changePort({ baudRate })}
      />
      <Traffic session={session} />

      <div className="ml-auto flex items-center gap-0.5">
        <IconButton
          label={options.paused ? "Resume" : "Pause"}
          icon={options.paused ? PlayIcon : PauseIcon}
          active={options.paused}
          onClick={() => onChange({ paused: !options.paused })}
        />
        <IconButton label="Clear" icon={Trash2Icon} disabled={!hasOutput} onClick={() => session.clear()} />
        <IconButton
          label="Reset board"
          icon={RotateCcwIcon}
          disabled={status !== "open"}
          onClick={() => session.reset()}
        />
        <Popover>
          <IconButton label="Settings" icon={Settings2Icon} render={<PopoverTrigger />} />
          <PopoverContent align="end" className="w-72 gap-1 p-2">
            {view === "terminal" && (
              <Group title="Display">
                <DisplaySwitch label="Timestamps" checked={options.timestamps} onChange={(timestamps) => onChange({ timestamps })} />
                <DisplaySwitch label="Show sent commands" checked={options.showSent} onChange={(showSent) => onChange({ showSent })} />
              </Group>
            )}
            <PortSettings options={portOptions} onChange={changePort} />
            <Button variant="outline" disabled={!hasOutput} onClick={onSave} className="mt-1">
              <DownloadIcon /> Save log
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      <Hint text={active ? "Disconnect" : "Connect"}>
        <Button
          variant={active ? "outline" : "default"}
          size="sm"
          aria-label={active ? "Disconnect" : "Connect"}
          disabled={busy}
          onClick={() => (active ? session.disconnect() : session.connect())}
        >
          {active ? <UnplugIcon className="@lg:hidden" /> : <UsbIcon className="@lg:hidden" />}
          <span className="@max-lg:hidden">{active ? "Disconnect" : "Connect"}</span>
        </Button>
      </Hint>
    </div>
  );
}

function PortSettings({ options, onChange }: {
  options: PortOptions;
  onChange: (change: Partial<PortOptions>) => void;
}) {
  return (
    <Group title="Port">
      <Setting label="Data bits">
        <OptionSelect
          label="Data bits"
          items={[{ value: 8, label: "8" }, { value: 7, label: "7" }] as const}
          value={options.dataBits as 7 | 8}
          onChange={(dataBits) => onChange({ dataBits })}
        />
      </Setting>
      <Setting label="Parity">
        <OptionSelect
          label="Parity"
          items={[
            { value: "none", label: "None" },
            { value: "even", label: "Even" },
            { value: "odd", label: "Odd" },
          ] as const}
          value={options.parity}
          onChange={(parity) => onChange({ parity })}
        />
      </Setting>
      <Setting label="Stop bits">
        <OptionSelect
          label="Stop bits"
          items={[{ value: 1, label: "1" }, { value: 2, label: "2" }] as const}
          value={options.stopBits as 1 | 2}
          onChange={(stopBits) => onChange({ stopBits })}
        />
      </Setting>
      <Setting label="Flow control">
        <OptionSelect
          label="Flow control"
          items={[
            { value: "none", label: "None" },
            { value: "hardware", label: "Hardware" },
          ] as const}
          value={options.flowControl}
          onChange={(flowControl) => onChange({ flowControl })}
        />
      </Setting>
    </Group>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-1 pb-1">
      <h2 className="px-2 pt-1 text-xs text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Setting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_7.5rem] items-center px-2 [&_[data-slot=select-trigger]]:w-full">
      <span>{label}</span>
      {children}
    </div>
  );
}

function DisplaySwitch({ label, checked, onChange }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-md px-2 py-1.5 hover:bg-muted">
      {label}
      <Switch size="sm" aria-label={label} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Traffic({ session }: { session: SerialSession }) {
  const { rx, tx } = useStore(session.traffic);
  return (
    <span className="flex gap-3 pl-1.5 text-[13px] text-muted-foreground tabular-nums @max-3xl:hidden">
      <Hint text="Received"><span>RX {formatSize(rx)}</span></Hint>
      <Hint text="Sent"><span>TX {formatSize(tx)}</span></Hint>
    </span>
  );
}
