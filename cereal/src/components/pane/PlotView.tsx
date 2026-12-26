import { XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "uplot/dist/uPlot.min.css";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { PlotValue } from "@/serial/plot-rules";
import type { SerialSession } from "@/serial/session";
import { savePlot } from "@/workspace/port-settings";
import { formatValue, NO_LEGEND, PlotRenderer, seriesColor, type Legend } from "./plot-renderer";
import { ValuePicker } from "./ValuePicker";

export function PlotView({ session, paused }: { session: SerialSession; paused: boolean }) {
  const { log } = session;
  const container = useRef<HTMLDivElement>(null);
  const renderer = useRef<PlotRenderer | null>(null);
  const [legend, setLegend] = useState<Legend>(NO_LEGEND);
  const { values: chosen } = useStore(session.plot);

  useEffect(() => {
    const plot = new PlotRenderer(container.current!, log, chosen, setLegend);
    renderer.current = plot;
    return () => plot.dispose();
  }, [log, chosen]);

  useEffect(() => renderer.current?.pause(paused), [log, chosen, paused]);

  function choose(values: PlotValue[]) {
    session.plot.set({ values });
    savePlot(session.state.get().port, values);
  }

  const { series, at, zoomed } = legend;
  const names = series.map((one) => one.name);
  const empty = series.every((one) => one.value === null) && at === null;

  return (
    <div className="absolute inset-0 flex flex-col p-3 text-sm">
      <div className="flex items-start gap-3 pb-2">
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
              {chosen.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${name}`}
                  className="text-muted-foreground"
                  onClick={() => choose(chosen.filter((one) => one.name !== name))}
                >
                  <XIcon />
                </Button>
              )}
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
          <ValuePicker log={log} chosen={chosen} onChoose={choose} />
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
            {chosen.length > 0 ? (
              <p>No values yet. The chart starts when a matching line arrives.</p>
            ) : (
              <>
                <p>Press Add values to pick numbers from any log line, or print lines such as:</p>
                <code className="font-mono text-foreground">temp:21.5 humidity:40</code>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
