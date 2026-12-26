import { Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SerialLog } from "@/serial/log";
import type { PlotValue } from "@/serial/plot-rules";
import { IconButton } from "./IconButton";
import type { PlotGroup } from "./plot-group";
import { formatValue, NO_LEGEND, PlotRenderer, seriesColor, type Legend } from "./plot-renderer";
import { MAX_CHART_NAME, ValuePicker } from "./ValuePicker";

type Props = {
  name: string;
  /** What to call the chart while it has no name. */
  placeholder: string;
  log: SerialLog;
  group: PlotGroup;
  chosen: PlotValue[];
  paused: boolean;
  /** Whether the plotter has no room for another chart. */
  full: boolean;
  onRename: (name: string) => void;
  onChoose: (values: PlotValue[]) => void;
  /** Adds a chart with these values. */
  onAppend: (values: PlotValue[], name: string) => void;
  onRemove: () => void;
};

export function ChartView({
  name: title, placeholder, log, group, chosen, paused, full, onRename, onChoose, onAppend, onRemove,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const renderer = useRef<PlotRenderer | null>(null);
  const [legend, setLegend] = useState<Legend>(NO_LEGEND);

  useEffect(() => {
    const plot = new PlotRenderer(group, container.current!, log, chosen, setLegend);
    renderer.current = plot;
    return () => plot.dispose();
  }, [group, log, chosen]);

  useEffect(() => renderer.current?.pause(paused), [group, log, chosen, paused]);

  function remove(name: string) {
    const values = chosen.filter((one) => one.name !== name);
    if (values.length === 0) onRemove();
    else onChoose(values);
  }

  const { series, at, zoomed } = legend;
  const names = series.map((one) => one.name);
  const empty = series.every((one) => one.value === null) && at === null;

  return (
    <section aria-label={title.trim() || placeholder} className="flex min-h-44 flex-1 flex-col px-3 pt-2 pb-1 not-first:border-t">
      <div className="flex items-start gap-3 pb-2">
        <input
          aria-label="Chart name"
          value={title}
          placeholder={placeholder}
          maxLength={MAX_CHART_NAME}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onRename(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="field-sizing-content h-7 max-w-[40%] min-w-16 shrink-0 truncate rounded-md bg-transparent px-1.5 font-medium outline-none placeholder:text-muted-foreground hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <ul aria-label="Values" className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
          {series.map(({ name, value, hidden }, i) => (
            <li key={name} className="flex max-w-full items-center">
              <button
                type="button"
                aria-pressed={!hidden}
                aria-label={`Show ${name}`}
                onClick={() => renderer.current?.toggle(name)}
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                  hidden && "opacity-50",
                )}
              >
                <span className="h-0.5 w-4 shrink-0 rounded" style={{ background: seriesColor(i) }} />
                <span className={cn("truncate text-muted-foreground", hidden && "line-through")}>{name}</span>
                <span>{formatValue(value)}</span>
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${name}`}
                className="text-muted-foreground"
                onClick={() => remove(name)}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex h-7 shrink-0 items-center gap-2">
          {!empty && <span className="text-muted-foreground tabular-nums @max-md:hidden">{at ?? "Latest"}</span>}
          {zoomed && (
            <Button variant="outline" size="sm" onClick={() => renderer.current?.resetZoom()}>
              Reset zoom
            </Button>
          )}
          <ValuePicker
            label="Add values"
            log={log}
            chosen={chosen}
            full={full}
            onChoose={onChoose}
            onAppend={onAppend}
          />
          <IconButton label="Remove chart" icon={Trash2Icon} onClick={onRemove} />
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={container}
          role="img"
          aria-label={empty ? "Empty chart" : `Chart of ${names.join(", ")}`}
          className="absolute inset-0 overflow-hidden"
        />
        {empty && (
          <div className="absolute inset-0 grid place-content-center gap-3 bg-card p-5 text-center text-muted-foreground">
            <p>No values yet. The chart starts when a matching line arrives.</p>
          </div>
        )}
      </div>
    </section>
  );
}
