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
    const kept = next.length > 0 ? next : [newChart()];
    session.plot.set({ charts: kept });
    savePlot(session.state.get().port, kept);
  }

  const append = (values: PlotValue[]) => save([...charts, newChart(values)]);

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
          onRemove={charts.length > 1 ? () => save(charts.filter((one) => one !== chart)) : undefined}
        />
      ))}
      <div className="flex shrink-0 justify-center border-t p-1.5">
        <ValuePicker label="New chart" log={session.log} chosen={[]} separate full={full} onAppend={append} />
      </div>
    </div>
  );
}
