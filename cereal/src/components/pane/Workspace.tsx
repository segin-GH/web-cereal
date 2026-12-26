import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { workspace } from "@/workspace";
import { measure, type Divider } from "@/workspace/layout";
import { Hint } from "./Hint";
import { PaneView } from "./PaneView";

const KEY_STEP = 0.05;
/** The track width set in index.css. */
const SCROLLBAR = 14;

export function Workspace() {
  const { panes } = useStore(workspace.state);
  const { root } = useStore(workspace.layout);
  const area = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // In this same frame, or the panes would trail the window by one.
      flushSync(() => setSize({ width, height }));
    });
    observer.observe(area.current!);
    return () => observer.disconnect();
  }, []);

  // Leaves room for the scrollbar in advance. If its arrival changed the size
  // that is measured here, the layout would chase itself.
  const whole = measure(root, size.width, size.height);
  const scrolls = whole.height > size.height;
  const { panes: places, dividers, height } = scrolls
    ? measure(root, size.width - SCROLLBAR, size.height)
    : whole;

  return (
    <main ref={area} className="min-w-0 flex-1 overflow-hidden">
      {size.width > 0 && (
        <div className={cn("h-full overflow-x-hidden", scrolls ? "overflow-y-scroll" : "overflow-y-hidden")}>
          <div className="relative" style={{ height }}>
            {places.map(({ id, rect }) => (
              <div
                key={id}
                className={cn("absolute", rect.left > 0 && "border-l", rect.top > 0 && "border-t")}
                style={rect}
              >
                <PaneView pane={panes[id]} />
              </div>
            ))}
            {dividers.map((divider) => (
              <DividerHandle key={divider.id} divider={divider} />
            ))}
          </div>
        </div>
      )}
    </main>
  );
}

function DividerHandle({ divider }: { divider: Divider }) {
  const { id, direction, ratio, min, max, rect, space } = divider;
  const row = direction === "row";
  const move = (to: number) => workspace.resize(id, Math.min(max, Math.max(min, to)));

  function drag(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const area = event.currentTarget.parentElement!.getBoundingClientRect();
    move(
      row
        ? (event.clientX - area.left - space.left) / space.width
        : (event.clientY - area.top - space.top) / space.height,
    );
  }

  function press(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    move(ratio + step * KEY_STEP);
  }

  return (
    <Hint text="Drag to resize, double-click for equal sizes" atMouse>
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize panes"
        aria-orientation={row ? "vertical" : "horizontal"}
        aria-valuenow={Math.round(ratio * 100)}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={drag}
        onDoubleClick={() => move(0.5)}
        onKeyDown={press}
        className={cn(
          // Easy to grab, with a thin line in the middle to show it is active.
          "absolute z-20 flex touch-none items-center justify-center outline-none select-none",
          "before:bg-primary before:opacity-0 before:transition-opacity",
          "hover:before:opacity-100 focus-visible:before:opacity-100 active:before:opacity-100",
          row
            ? "-ml-1.5 w-3 cursor-col-resize before:h-full before:w-0.5"
            : "-mt-1.5 h-3 cursor-row-resize before:h-0.5 before:w-full",
        )}
        style={row ? { left: rect.left, top: rect.top, height: rect.height } : { left: rect.left, top: rect.top, width: rect.width }}
      />
    </Hint>
  );
}
