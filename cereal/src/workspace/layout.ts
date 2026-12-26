export type Direction = "row" | "column";

/** A pane, or a split that shares its space between two layouts. */
export type Layout =
  | { type: "pane"; id: string }
  | { type: "split"; id: string; direction: Direction; ratio: number; first: Layout; second: Layout };

/** Pixels from the top left of the workspace. */
export type Rect = { left: number; top: number; width: number; height: number };
export type Divider = {
  id: string;
  direction: Direction;
  /** The share of the first side, and how far it can move. */
  ratio: number;
  min: number;
  max: number;
  /** The line between the two sides, and the space they share. */
  rect: Rect;
  space: Rect;
};

/** The smallest pane whose controls still fit. */
export const MIN_WIDTH = 360;
export const MIN_HEIGHT = 240;

function update(layout: Layout, id: string, change: (found: Layout) => Layout): Layout {
  if (layout.id === id) return change(layout);
  if (layout.type === "pane") return layout;
  const first = update(layout.first, id, change);
  const second = update(layout.second, id, change);
  return first === layout.first && second === layout.second ? layout : { ...layout, first, second };
}

export const splitPane = (
  layout: Layout, paneId: string, direction: Direction, newId: string, splitId: string,
) =>
  update(layout, paneId, (pane) => ({
    type: "split",
    id: splitId,
    direction,
    ratio: 0.5,
    first: pane,
    second: { type: "pane", id: newId },
  }));

/** Removes a pane, and its neighbor takes the space. Returns null for the last pane. */
export function removePane(layout: Layout, paneId: string): Layout | null {
  if (layout.type === "pane") return layout.id === paneId ? null : layout;
  const first = removePane(layout.first, paneId);
  const second = removePane(layout.second, paneId);
  if (!first) return second;
  if (!second) return first;
  return first === layout.first && second === layout.second ? layout : { ...layout, first, second };
}

export const resizeSplit = (layout: Layout, splitId: string, ratio: number) =>
  update(layout, splitId, (split) => ({ ...split, ratio }));

/** A layout for one width, with its directions settled. */
type Sized =
  | { type: "pane"; id: string; width: number; minHeight: number }
  | {
      type: "split"; id: string; direction: Direction; ratio: number;
      width: number; minHeight: number; first: Sized; second: Sized;
    };

/** The width that keeps every side-by-side pane side by side. */
function wantedWidth(node: Layout): number {
  if (node.type === "pane") return MIN_WIDTH;
  const first = wantedWidth(node.first);
  const second = wantedWidth(node.second);
  return node.direction === "row" ? first + second : Math.max(first, second);
}

/** Splits a length by ratio without making either side smaller than its minimum. */
function share(length: number, ratio: number, minFirst: number, minSecond: number) {
  const min = minFirst / length;
  const max = 1 - minSecond / length;
  return { min, max, part: Math.round(length * Math.max(min, Math.min(max, ratio))) };
}

/** The least width for each side: all it wants if that fits, or else one pane. */
function sideWidths(node: Layout & { type: "split" }, width: number): [number, number] {
  const wanted: [number, number] = [wantedWidth(node.first), wantedWidth(node.second)];
  return wanted[0] + wanted[1] <= width ? wanted : [MIN_WIDTH, MIN_WIDTH];
}

/** Settles widths from the outside in. A row without room for two panes stacks them. */
function fit(node: Layout, width: number): Sized {
  if (node.type === "pane") return { ...node, width, minHeight: MIN_HEIGHT };
  const { id, ratio } = node;
  if (node.direction === "row" && width >= 2 * MIN_WIDTH) {
    const { part } = share(width, ratio, ...sideWidths(node, width));
    const first = fit(node.first, part);
    const second = fit(node.second, width - part);
    const minHeight = Math.max(first.minHeight, second.minHeight);
    return { type: "split", id, direction: "row", ratio, width, minHeight, first, second };
  }
  const first = fit(node.first, width);
  const second = fit(node.second, width);
  const minHeight = first.minHeight + second.minHeight;
  return { type: "split", id, direction: "column", ratio, width, minHeight, first, second };
}

/**
 * Works out where everything goes in a window of this size. Panes come back as
 * a flat list so that the page can keep them as siblings: nesting would rebuild
 * a terminal on each split. The height can exceed the window, which then scrolls.
 */
export function measure(layout: Layout, width: number, height: number) {
  const panes: { id: string; rect: Rect }[] = [];
  const dividers: Divider[] = [];
  const sized = fit(layout, width);
  const total = Math.max(height, sized.minHeight);

  function place(node: Sized, original: Layout, left: number, top: number, height: number) {
    const { id, width } = node;
    const space = { left, top, width, height };
    if (node.type === "pane" || original.type === "pane") {
      panes.push({ id, rect: space });
      return;
    }
    const { direction, first, second } = node;
    if (direction === "row") {
      const { min, max } = share(width, node.ratio, ...sideWidths(original, width));
      const middle = left + first.width;
      place(first, original.first, left, top, height);
      place(second, original.second, middle, top, height);
      const ratio = first.width / width;
      dividers.push({ id, direction, ratio, min, max, space, rect: { left: middle, top, width: 0, height } });
    } else {
      const { min, max, part } = share(height, node.ratio, first.minHeight, second.minHeight);
      place(first, original.first, left, top, part);
      place(second, original.second, left, top + part, height - part);
      const ratio = part / height;
      dividers.push({ id, direction, ratio, min, max, space, rect: { left, top: top + part, width, height: 0 } });
    }
  }

  place(sized, layout, 0, 0, total);
  // A stable order keeps React from moving the elements around.
  panes.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  return { panes, dividers, height: total };
}
