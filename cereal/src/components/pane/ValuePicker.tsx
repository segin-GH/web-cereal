import { PlusIcon } from "lucide-react";
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { SerialLog } from "@/serial/log";
import { MAX_SERIES, PlotData } from "@/serial/plot";
import {
  cleanLine, cleanPasted, findNumbers, uniqueName, type FoundNumber, type PlotValue,
} from "@/serial/plot-rules";
import { OptionSelect } from "./OptionSelect";
import { formatValue } from "./plot-renderer";

const RECENT_BYTES = 32 * 1024;
const RECENT_LINES = 6;
const PREVIEW_MS = 250;
const TIME = -1;
export const MAX_CHART_NAME = 60;

type Props = {
  label: string;
  log: SerialLog;
  /** The values that the chart has now. None for a new chart. */
  chosen: PlotValue[];
  /** Whether there is no room for another chart. */
  full: boolean;
  onChoose?: (values: PlotValue[]) => void;
  /** Makes a chart of its own, with a name that may be empty. */
  onAppend: (values: PlotValue[], name: string) => void;
};

/** Turns a pasted log line into lines on the chart. */
export function ValuePicker({ label, onChoose, onAppend, ...props }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PlusIcon /> {label}
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{label}</DialogTitle>
        <PickerForm
          {...props}
          onChoose={(values) => {
            onChoose?.(values);
            setOpen(false);
          }}
          onAppend={(values, name) => {
            onAppend(values, name);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The newest different messages that hold a number, newest first. */
function recentLines(log: SerialLog) {
  const decoder = new TextDecoder();
  let text = "";
  log.replay(({ direction, bytes }) => {
    if (direction === "rx") text += decoder.decode(bytes, { stream: true });
  }, RECENT_BYTES);
  const found = new Map<string, string>();
  // The last piece is a line that has not ended yet.
  for (const line of text.split("\n").slice(0, -1).reverse()) {
    const clean = cleanLine(line);
    const numbers = findNumbers(clean);
    if (numbers.length === 0) continue;
    const shape = numbers[0].exact.replace(/[()]/g, "");
    if (!found.has(shape)) found.set(shape, clean);
    if (found.size === RECENT_LINES) break;
  }
  return [...found.values()];
}

function PickerForm({ log, chosen, full, onChoose, onAppend }: Omit<Props, "label">) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [chartName, setChartName] = useState("");
  const [anywhere, setAnywhere] = useState(false);
  const [x, setX] = useState(TIME);
  const [recent] = useState(() => recentLines(log));
  const ids = useId();

  const line = useMemo(() => cleanPasted(text), [text]);
  const numbers = useMemo(() => findNumbers(line), [line]);
  const used = x === TIME ? picked : [...picked, x];
  const canMatchAnywhere = used.length > 0 && used.every((i) => numbers[i].anywhere);
  const matchAnywhere = anywhere && canMatchAnywhere;

  // The same objects while nothing changes, so that the preview keeps counting.
  const values = useMemo(() => {
    const pattern = (one: FoundNumber) => (matchAnywhere ? one.anywhere! : one.exact);
    return picked.map((i): PlotValue => ({
      name: numbers[i].name,
      pattern: pattern(numbers[i]),
      x: x === TIME ? null : { name: numbers[x].name, pattern: pattern(numbers[x]) },
    }));
  }, [numbers, picked, x, matchAnywhere]);

  // One chart has one x axis: the time, or a value.
  const xName = values[0]?.x?.name ?? null;
  const differs = chosen.length > 0 && values.length > 0 && (chosen[0].x?.name ?? null) !== xName;
  const apart = chosen.length === 0 || differs;
  const kept = apart ? [] : chosen;
  const noRoom = apart && full;
  const tooMany = kept.length + picked.length > MAX_SERIES;

  function change(next: string) {
    setText(next);
    setPicked([]);
    setNames({});
    setX(TIME);
  }

  function toggle(index: number) {
    if (index === x) setX(TIME);
    setPicked((old) => (old.includes(index) ? old.filter((i) => i !== index) : [...old, index].sort((a, b) => a - b)));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (values.length === 0 || tooMany || noRoom) return;
    const all = [...kept];
    values.forEach((value, i) => {
      const name = names[picked[i]]?.trim() || value.name;
      all.push({ ...value, name: uniqueName(name, all.map((one) => one.name)) });
    });
    if (apart) onAppend(all, chartName.trim());
    else onChoose?.(all);
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="grid gap-1.5">
        <label htmlFor={`${ids}-line`} className="text-xs text-muted-foreground">Paste a log line</label>
        <Input
          id={`${ids}-line`}
          value={text}
          onChange={(e) => change(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text");
            // The browser would join the lines of a longer text into one.
            if (!/[\r\n]/.test(pasted.trim())) return;
            e.preventDefault();
            change(cleanPasted(pasted));
          }}
          placeholder="heap: 8bit=305132 bytes, 32bit=382128 bytes"
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
        />
      </div>

      {!line && recent.length > 0 && (
        <Part title="Or use a recent one">
          <div className="grid">
            {recent.map((one) => (
              <button
                key={one}
                type="button"
                onClick={() => change(one)}
                className="truncate rounded-md px-2 py-1 text-left font-mono text-[13px] outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {one}
              </button>
            ))}
          </div>
        </Part>
      )}

      {line && numbers.length === 0 && <p className="text-muted-foreground">This line has no numbers to plot.</p>}

      {numbers.length > 0 && (
        <Part title="Click the values to plot">
          <p className="max-h-32 overflow-y-auto font-mono text-[13px] leading-7 break-words whitespace-pre-wrap">
            {numbers.map((one, i) => (
              <span key={one.start}>
                <span className="text-muted-foreground">{line.slice(numbers[i - 1]?.end ?? 0, one.start)}</span>
                <button
                  type="button"
                  aria-pressed={picked.includes(i)}
                  aria-label={`${one.name} ${one.text}`}
                  onClick={() => toggle(i)}
                  className={cn(
                    "rounded border px-1 leading-5 outline-none hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50",
                    picked.includes(i) && "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {one.text}
                </button>
              </span>
            ))}
            <span className="text-muted-foreground">{line.slice(numbers.at(-1)!.end)}</span>
          </p>
        </Part>
      )}

      {picked.length > 0 && (
        <>
          <Part title={picked.length > 1 ? "Value names" : "Value name"}>
            <div className="grid grid-cols-2 gap-1.5">
              {picked.map((i) => (
                <Input
                  key={i}
                  aria-label={`Name of ${numbers[i].name}`}
                  value={names[i] ?? numbers[i].name}
                  onChange={(e) => setNames((old) => ({ ...old, [i]: e.target.value }))}
                  className="h-7"
                />
              ))}
            </div>
          </Part>
          {canMatchAnywhere && (
            <fieldset className="grid gap-1">
              <legend className="mb-1.5 text-xs text-muted-foreground">Match</legend>
              <Choice name={`${ids}-match`} checked={!matchAnywhere} onChange={() => setAnywhere(false)}>
                This message
              </Choice>
              <Choice name={`${ids}-match`} checked={matchAnywhere} onChange={() => setAnywhere(true)}>
                Any line with {used.map((i) => numbers[i].label).join(x === TIME ? " or " : " and ")}
              </Choice>
            </fieldset>
          )}
          {numbers.length > picked.length && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">X axis</span>
              <OptionSelect
                label="X axis"
                items={[
                  { value: TIME, label: "Time" },
                  ...numbers.flatMap((one, i) =>
                    picked.includes(i) ? [] : [{ value: i, label: `${one.name} (${one.text})` }],
                  ),
                ]}
                value={x}
                onChange={setX}
              />
            </div>
          )}
          {apart && (
            <Part title="Chart name (optional)">
              <Input
                aria-label="Chart name"
                value={chartName}
                maxLength={MAX_CHART_NAME}
                onChange={(e) => setChartName(e.target.value)}
                autoComplete="off"
                className="h-7"
              />
            </Part>
          )}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-[13px] text-muted-foreground">
              {tooMany ? (
                <p role="alert" className="text-destructive">A chart holds up to {MAX_SERIES} values.</p>
              ) : noRoom ? (
                <p role="alert" className="text-destructive">There is no room for another chart. Remove one first.</p>
              ) : (
                <Preview log={log} values={values} />
              )}
              {differs && !noRoom && <p>The x axis differs, so this gets its own chart.</p>}
            </div>
            <Button type="submit" size="sm" disabled={tooMany || noRoom}>{apart ? "Add chart" : "Add"}</Button>
          </div>
        </>
      )}
    </form>
  );
}

/** Counts matching lines, in the log so far and as they arrive. */
function Preview({ log, values }: { log: SerialLog; values: PlotValue[] }) {
  const [found, setFound] = useState<{ count: number; latest: number | null }>({ count: 0, latest: null });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      timer = undefined;
      const { count, values: all } = data.series[0];
      setFound({ count, latest: all.findLast((one) => one !== null) ?? null });
    };
    const data = new PlotData(log, values, () => (timer ??= setTimeout(show, PREVIEW_MS)));
    show();
    return () => {
      clearTimeout(timer);
      data.dispose();
    };
  }, [log, values]);

  if (found.count === 0) return <p>No matches yet. It starts when this line arrives.</p>;
  return (
    <p className="tabular-nums">
      {found.count} {found.count === 1 ? "match" : "matches"} so far, latest {formatValue(found.latest)}
    </p>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-1.5">
      <h2 className="text-xs text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Choice({ children, ...props }: { name: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <input type="radio" className="accent-primary" {...props} />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  );
}
