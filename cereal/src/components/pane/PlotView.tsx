import { useState } from "react";
import "uplot/dist/uPlot.min.css";
import { useStore } from "@/lib/store";
import { newChart, type PlotChart, type PlotValue } from "@/serial/plot-rules";
import type { SerialSession } from "@/serial/session";
import { savePlot } from "@/workspace/port-settings";
import { ChartView } from "./ChartView";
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

  const append = (values: PlotValue[], name: string) => save([...charts, newChart(values, name)]);
  const change = (chart: PlotChart, part: Partial<PlotChart>) =>
    save(charts.map((one) => (one === chart ? { ...one, ...part } : one)));

  const add = <ValuePicker label="New chart" log={session.log} chosen={[]} full={full} onAppend={append} />;

  if (charts.length === 0) {
    return (
      <div className="absolute inset-0 grid place-content-center gap-3 p-5 text-center text-sm">
        <p className="text-muted-foreground">Nothing is plotted yet. Choose the values to draw from a log line.</p>
        <div>{add}</div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex flex-col overflow-y-auto text-sm">
      {charts.map((chart, i) => (
        <ChartView
          key={chart.id}
          name={chart.name}
          placeholder={`Chart ${i + 1}`}
          log={session.log}
          group={group}
          chosen={chart.values}
          paused={paused}
          full={full}
          onRename={(name) => change(chart, { name })}
          onChoose={(values) => change(chart, { values })}
          onAppend={append}
          onRemove={() => save(charts.filter((one) => one !== chart))}
        />
      ))}
      <div className="flex shrink-0 justify-center border-t p-1.5">{add}</div>
    </div>
  );
}
