import { Columns2Icon, Rows2Icon, XIcon } from "lucide-react";
import { useStore } from "@/lib/store";
import { workspace } from "@/workspace";
import { MAX_PANES } from "@/workspace/workspace";
import { IconButton } from "./IconButton";

export function PaneButtons({ paneId }: { paneId: string }) {
  const { panes } = useStore(workspace.state);
  const { session } = panes[paneId] ?? {};
  const count = Object.keys(panes).length;
  const shared = Object.values(panes).filter((pane) => pane.session === session).length > 1;

  return (
    <>
      <IconButton
        label="Split right"
        icon={Columns2Icon}
        disabled={count >= MAX_PANES}
        onClick={() => workspace.split(paneId, "row")}
      />
      <IconButton
        label="Split down"
        icon={Rows2Icon}
        disabled={count >= MAX_PANES}
        onClick={() => workspace.split(paneId, "column")}
      />
      {(session || count > 1) && (
        <IconButton
          label={session && !shared ? "Close pane and port" : "Close pane"}
          icon={XIcon}
          onClick={() => workspace.close(paneId)}
        />
      )}
    </>
  );
}
