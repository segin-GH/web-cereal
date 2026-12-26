import { useEffect, useRef, useState } from "react";
import type { SerialLog } from "@/serial/log";
import { formatValue, PlotRenderer, seriesColor, type Legend } from "./plot-renderer";

export function PlotView({ log, paused }: { log: SerialLog; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<PlotRenderer | null>(null);
  const [legend, setLegend] = useState<Legend>({ names: [], values: [], ago: null });

  useEffect(() => {
    const plot = new PlotRenderer(canvas.current!, log, setLegend);
    renderer.current = plot;
    return () => plot.dispose();
  }, [log]);

  useEffect(() => renderer.current?.pause(paused), [log, paused]);

  const { names, values, ago } = legend;
  const empty = names.length === 0;

  return (
    <div className="absolute inset-0 flex flex-col p-3 text-sm">
      <ul className="flex min-h-7 flex-wrap gap-x-5 gap-y-1 pb-2 tabular-nums">
        {names.map((name, i) => (
          <li key={name} className="flex items-center gap-2">
            <span className="h-0.5 w-4 rounded" style={{ background: seriesColor(i) }} />
            <span className="text-muted-foreground">{name}</span>
            <span>{formatValue(values[i])}</span>
          </li>
        ))}
        {!empty && (
          <li className="ml-auto text-muted-foreground">{ago === null ? "Latest" : `${ago} samples ago`}</li>
        )}
      </ul>
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvas}
          role="img"
          aria-label={empty ? "Empty line chart" : `Line chart of ${names.join(", ")}`}
          className="absolute inset-0 size-full"
          onPointerMove={(e) => renderer.current?.hover(e.nativeEvent.offsetX)}
          onPointerLeave={() => renderer.current?.hover(null)}
        />
      </div>
      {empty && (
        <div className="absolute inset-0 grid place-content-center gap-3 bg-card p-5 text-center text-muted-foreground">
          <p>Nothing to plot yet. Print lines of values from your board, such as:</p>
          <code className="font-mono text-foreground">temp:21.5 humidity:40</code>
        </div>
      )}
    </div>
  );
}
