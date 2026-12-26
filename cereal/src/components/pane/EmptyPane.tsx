import { ChartSplineIcon, SquareTerminalIcon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/store";
import { workspace } from "@/workspace";
import { listBoards, type Board } from "@/workspace/boards";
import { openViews } from "@/workspace/workspace";
import { Hint } from "./Hint";
import { PaneButtons } from "./PaneButtons";

const REFRESH_MS = 1500;

/** Keeps the list current while it is on screen, so a new board just appears. */
function useLiveDevices() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function refresh() {
      const available = document.hidden || (await workspace.refreshDevices());
      if (available && !stopped) timer = setTimeout(refresh, REFRESH_MS);
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
}

export function EmptyPane({ paneId }: { paneId: string }) {
  return (
    <section aria-label="Empty pane" className="flex size-full flex-col bg-card">
      <div className="flex justify-end gap-0.5 px-2 py-1.5">
        <PaneButtons paneId={paneId} />
      </div>
      <div className="grid min-h-0 flex-1 content-center-safe justify-items-center gap-4 overflow-y-auto p-5 text-sm">
        {workspace.supported ? <BoardPicker paneId={paneId} /> : <Unsupported />}
      </div>
    </section>
  );
}

function BoardPicker({ paneId }: { paneId: string }) {
  const { sessions, idlePorts, devices, error } = useStore(workspace.state);
  const boards = listBoards(devices, sessions, idlePorts);
  useLiveDevices();

  return (
    <>
      <h1 className="text-base font-semibold">{boards.length ? "Choose a board" : "No board connected"}</h1>
      {boards.length > 0 ? (
        <ul className="w-full max-w-md divide-y rounded-lg border bg-background">
          {boards.map((board) => (
            <BoardRow key={board.key} paneId={paneId} board={board} />
          ))}
        </ul>
      ) : (
        <p className="text-center text-muted-foreground">
          {devices ? "Plug one in and it appears here." : "Plug one in, then pick it from the browser's list."}
        </p>
      )}
      {devices ? (
        <Button variant="link" className="text-muted-foreground" onClick={() => workspace.choosePort(paneId)}>
          My board isn't listed
        </Button>
      ) : (
        <Button size="lg" variant={boards.length ? "outline" : "default"} onClick={() => workspace.choosePort(paneId)}>
          {boards.length ? "Choose another port" : "Choose port"}
        </Button>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </>
  );
}

function BoardRow({ paneId, board }: { paneId: string; board: Board }) {
  const { name, detail, session, warning } = board;
  const { panes } = useStore(workspace.state);
  const taken = session && openViews(panes, session);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-40">
        <p className="font-mono text-[15px]">{name}</p>
        <Hint text={detail}><p className="truncate text-muted-foreground">{detail}</p></Hint>
        {session && <p className="text-success">Open in this tab</p>}
        {warning && <p className="text-destructive">{warning}</p>}
      </div>
      {session ? (
        <div className="flex gap-1.5">
          <Button
            variant="outline"
            disabled={taken?.has("terminal")}
            onClick={() => workspace.show(paneId, session, "terminal")}
          >
            <SquareTerminalIcon /> Terminal
          </Button>
          <Button
            variant="outline"
            disabled={taken?.has("plotter")}
            onClick={() => workspace.show(paneId, session, "plotter")}
          >
            <ChartSplineIcon /> Plotter
          </Button>
        </div>
      ) : (
        <Button aria-label={`Connect ${name}`} onClick={() => workspace.openBoard(paneId, board)}>
          Connect
        </Button>
      )}
    </li>
  );
}

function Unsupported() {
  return (
    <>
      <h1 className="text-base font-semibold">This browser can't open serial ports</h1>
      <p className="max-w-sm text-center text-muted-foreground">
        Open Web Cereal in desktop Chrome or Edge, from localhost or an https address.
      </p>
    </>
  );
}
