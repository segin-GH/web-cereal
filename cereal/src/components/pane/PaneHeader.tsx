import { ChartSplineIcon, SquareTerminalIcon } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useStore } from "@/lib/store";
import { workspace } from "@/workspace";
import { openViews, type Pane, type View } from "@/workspace/workspace";
import { PaneButtons } from "./PaneButtons";

/** The outer level: what this pane shows, and the pane's place on screen. */
export function PaneHeader({ pane }: { pane: Pane }) {
  const { panes } = useStore(workspace.state);
  const taken = pane.session ? openViews(panes, pane.session, pane.id) : new Set<View>();

  return (
    <header className="flex items-center justify-between gap-2 px-2 py-1">
      <Tabs value={pane.view} onValueChange={(view) => workspace.setView(pane.id, view as View)}>
        <TabsList>
          <TabsTrigger value="terminal" disabled={taken.has("terminal")} className="px-3">
            <SquareTerminalIcon /> Terminal
          </TabsTrigger>
          <TabsTrigger value="plotter" disabled={taken.has("plotter")} className="px-3">
            <ChartSplineIcon /> Plotter
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex gap-0.5">
        <PaneButtons paneId={pane.id} />
      </div>
    </header>
  );
}
