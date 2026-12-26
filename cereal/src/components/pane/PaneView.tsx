import { memo, useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { exportLog } from "@/serial/format";
import type { SerialSession } from "@/serial/session";
import { workspace } from "@/workspace";
import type { Pane } from "@/workspace/workspace";
import { CommandBar } from "./CommandBar";
import { ConnectionBar, type ViewOptions } from "./ConnectionBar";
import { EmptyPane } from "./EmptyPane";
import { LINE_ENDINGS, type LineEnding } from "./line-endings";
import { PaneHeader } from "./PaneHeader";
import { PlotView } from "./PlotView";
import { TerminalView } from "./TerminalView";

/** Redraws only when its own pane changes, not while others split or resize. */
export const PaneView = memo(function PaneView({ pane }: { pane: Pane }) {
  return pane.session ? (
    <SessionPane key={pane.session.id} pane={pane} session={pane.session} />
  ) : (
    <EmptyPane paneId={pane.id} />
  );
});

function saveLog(session: SerialSession, { timestamps, showSent }: ViewOptions) {
  const text = exportLog(session.log, { timestamps, showSent });
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  // The Swedish locale writes local time as "2024-01-31 09:05:07".
  const stamp = new Date().toLocaleString("sv-SE").replace(" ", "T").replace(/:/g, "-");
  link.download = `cereal-${stamp}.log`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function useHasOutput({ log }: SerialSession) {
  const [hasOutput, setHasOutput] = useState(log.size > 0);
  useEffect(() => {
    setHasOutput(log.size > 0);
    return log.subscribe({
      append: () => setHasOutput(true),
      clear: () => setHasOutput(false),
    });
  }, [log]);
  return hasOutput;
}

function SessionPane({ pane, session }: { pane: Pane; session: SerialSession }) {
  const { status, error } = useStore(session.state);
  const { panes } = useStore(workspace.state);
  const hasOutput = useHasOutput(session);
  const [lineEnding, setLineEnding] = useState<LineEnding>("crlf");
  const [options, setOptions] = useState<ViewOptions>({
    timestamps: false,
    showSent: true,
    paused: false,
  });

  // A plotter beside a terminal of the same port needs no second command box.
  const hasCommands =
    pane.view === "terminal" ||
    !Object.values(panes).some((other) => other.session === session && other.view === "terminal");

  return (
    <section aria-label="Pane" className="@container flex size-full flex-col">
      <PaneHeader pane={pane} />
      <div className="mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <ConnectionBar
          paneId={pane.id}
          session={session}
          view={pane.view}
          options={options}
          onChange={(change) => setOptions((old) => ({ ...old, ...change }))}
          onSave={() => saveLog(session, options)}
          hasOutput={hasOutput}
        />
        {status === "waiting" && (
          <p className="border-b bg-muted px-3 py-1 text-[13px]">
            The board is gone. It reconnects by itself when it returns.
          </p>
        )}
        {error && (
          <p role="alert" className="border-b bg-destructive/10 px-3 py-1 text-[13px] text-destructive">
            {error}
          </p>
        )}
        {/* Only the visible view exists. The log rebuilds the other one on demand. */}
        <div className="relative min-h-0 flex-1">
          {pane.view === "terminal" ? (
            <TerminalView session={session} options={options} enter={LINE_ENDINGS[lineEnding].text} />
          ) : (
            <PlotView log={session.log} paused={options.paused} />
          )}
        </div>
        {hasCommands && (
          <CommandBar
            session={session}
            disabled={status !== "open"}
            lineEnding={lineEnding}
            onLineEndingChange={setLineEnding}
          />
        )}
      </div>
    </section>
  );
}
