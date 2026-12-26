import { describe, expect, it } from "vitest";
import {
  measure, MIN_HEIGHT, MIN_WIDTH, removePane, resizeSplit, splitPane, type Layout,
} from "./layout";

const one: Layout = { type: "pane", id: "1" };
const two = splitPane(one, "1", "row", "2", "s2");
const three = splitPane(two, "2", "column", "3", "s3");
const W = 1600;
const H = 800;
const rects = (layout: Layout, width = W, height = H) =>
  Object.fromEntries(
    measure(layout, width, height).panes.map(({ id, rect: r }) => [id, [r.left, r.top, r.width, r.height]]),
  );

describe("layout", () => {
  it("splits right, then down", () => {
    expect(rects(three)).toEqual({
      1: [0, 0, 800, 800],
      2: [800, 0, 800, 400],
      3: [800, 400, 800, 400],
    });
  });

  it("gives the space of a removed pane to its neighbor", () => {
    expect(rects(removePane(three, "2")!)).toEqual({ 1: [0, 0, 800, 800], 3: [800, 0, 800, 800] });
    expect(removePane(two, "2")).toEqual(one);
    expect(removePane(one, "1")).toBeNull();
  });

  it("resizes one split and leaves the others alone", () => {
    const next = resizeSplit(three, "s2", 0.3);
    expect(rects(next)[1]).toEqual([0, 0, 480, 800]);
    expect(next.type === "split" && three.type === "split" && next.second === three.second).toBe(true);
  });

  it("keeps every pane large enough for its controls", () => {
    expect(rects(resizeSplit(two, "s2", 0))[1][2]).toBe(MIN_WIDTH);
    expect(rects(resizeSplit(two, "s2", 1))[2][2]).toBe(MIN_WIDTH);
    expect(rects(resizeSplit(three, "s3", 0))[2][3]).toBe(MIN_HEIGHT);
  });

  it("does not let a drag squeeze a row inside the other side", () => {
    const row = splitPane(two, "2", "row", "3", "s3");
    const { panes } = measure(resizeSplit(row, "s2", 1), W, H);
    expect(panes.map((pane) => pane.rect.width)).toEqual([W - 2 * MIN_WIDTH, MIN_WIDTH, MIN_WIDTH]);
  });

  it("stacks panes when the window is too narrow, and restores them after", () => {
    const narrow = 2 * MIN_WIDTH - 1;
    expect(rects(two, narrow)).toEqual({ 1: [0, 0, narrow, 400], 2: [0, 400, narrow, 400] });
    expect(rects(two, 2 * MIN_WIDTH)[2]).toEqual([MIN_WIDTH, 0, MIN_WIDTH, 800]);
  });

  it("stacks only the row that has no room", () => {
    const row = splitPane(two, "2", "row", "3", "s3");
    expect(rects(row, 1000)).toEqual({
      1: [0, 0, 500, 800],
      2: [500, 0, 500, 400],
      3: [500, 400, 500, 400],
    });
  });

  it("grows past the window when stacked panes do not fit, so it can scroll", () => {
    const { height, panes } = measure(three, 400, 500);
    expect(height).toBe(3 * MIN_HEIGHT);
    expect(panes.map((pane) => pane.rect.height)).toEqual([MIN_HEIGHT, MIN_HEIGHT, MIN_HEIGHT]);
  });

  it("covers the window without gaps or overlaps at any size", () => {
    let grid = splitPane(three, "1", "column", "4", "s4");
    grid = splitPane(grid, "3", "row", "5", "s5");
    for (let width = 320; width < 2400; width += 97) {
      for (let height = 200; height < 1400; height += 131) {
        const { panes, height: total } = measure(grid, width, height);
        const area = panes.reduce((sum, { rect }) => sum + rect.width * rect.height, 0);
        expect(area).toBe(width * total);
        for (const { rect } of panes) {
          expect(rect.width).toBeGreaterThanOrEqual(Math.min(width, MIN_WIDTH));
          expect(rect.height).toBeGreaterThanOrEqual(MIN_HEIGHT);
        }
      }
    }
  });

  it("gives each divider limits that match the panes", () => {
    const [divider] = measure(two, W, H).dividers;
    expect(divider).toMatchObject({ ratio: 0.5, min: MIN_WIDTH / W, max: 1 - MIN_WIDTH / W });
  });

  it("lists panes in a fixed order, whatever their place", () => {
    const layout = splitPane(three, "1", "row", "10", "s10");
    expect(measure(layout, W, H).panes.map((pane) => pane.id)).toEqual(["1", "2", "3", "10"]);
  });
});
