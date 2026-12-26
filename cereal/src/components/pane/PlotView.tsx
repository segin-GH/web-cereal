import { useState } from "react";
import "uplot/dist/uPlot.min.css";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/store";
import { newChart, type PlotChart, type PlotValue } from "@/serial/plot-rules";
import type { SerialSession } from "@/serial/session";
import { savePlot } from "@/workspace/port-settings";
import { ChartView } from "./ChartView";
import { Hint } from "./Hint";
import { PlotGroup } from "./plot-group";
import { ValuePicker } from "./ValuePicker";

export const MAX_CHARTS = 6;

/** The charts of a port, one above the other on the same time axis. */
export function PlotView({ session, paused }: { session: SerialSession; paused: boolean }) {
  const { charts } = useStore(session.plot);
  const [group] = useState(() => new PlotGroup());
  const full = charts.length >= MAX_CHARTS;

  function save(next: PlotChart[]) {
    session.plot.set({ charts: next });
    savePlot(session.state.get().port, next);
  }

  const append = (values?: PlotValue[]) => save([...charts, newChart(values)]);

  const buttons = (
    <div className="flex flex-wrap justify-center gap-2">
      <ValuePicker label="New chart" log={session.log} chosen={[]} separate full={full} onAppend={append} />
      {!full && !charts.some((one) => one.values.length === 0) && (
        <Hint text="Draws lines that hold only values, such as temp:21.5 humidity:40" side="top">
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => append()}>
            Plot automatically
          </Button>
        </Hint>
      )}
    </div>
  );

  if (charts.length === 0) {
    return (
      <div className="absolute inset-0 grid place-content-center gap-3 p-5 text-center text-sm">
        <p className="text-muted-foreground">Nothing is plotted yet. Choose the values to draw from a log line.</p>
        {buttons}
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex flex-col overflow-y-auto text-sm">
      {charts.map((chart, i) => (
        <ChartView
          key={chart.id}
          label={`Chart ${i + 1}`}
          log={session.log}
          group={group}
          chosen={chart.values}
          paused={paused}
          full={full}
          onChoose={(values) => save(charts.map((one) => (one === chart ? { ...one, values } : one)))}
          onAppend={append}
          onRemove={() => save(charts.filter((one) => one !== chart))}
        />
      ))}
      <div className="shrink-0 border-t p-1.5">{buttons}</div>
    </div>
  );
}
