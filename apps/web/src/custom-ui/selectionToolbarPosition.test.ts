import { describe, expect, it } from "vite-plus/test";
import { resolveSelectionToolbarPosition } from "~/lib/selectionActions";
import { defaults, SELECTION_TOOLBAR_POSITIONS } from "./preferences";

const baseSpace = {
  bounds: { left: 100, top: 80, right: 900, bottom: 700 },
  viewport: { width: 1200, height: 800 },
  size: { width: 180, height: 36 },
  anchorLeft: 120,
};

describe("selectionToolbarPosition preference", () => {
  it("defaults to following the cursor shifted to the right", () => {
    expect(defaults.selectionToolbarPosition).toBe("cursor-right");
    expect(SELECTION_TOOLBAR_POSITIONS).toEqual([
      "cursor-right",
      "above",
      "below",
      "cursor",
      "off",
    ]);
  });

  it("places to the right of the release cursor without overlapping it", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 260, bottom: 300 },
      release: { x: 420, y: 290 },
      cursorPlacement: "right",
    });
    expect(pos).toEqual({ x: 436, y: 272 });
    expect(pos.x).toBeGreaterThan(420);
  });

  it("moves above the cursor instead of overlapping it near the right edge", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 260, bottom: 300 },
      release: { x: 800, y: 290 },
      cursorPlacement: "right",
    });
    expect(pos).toEqual({ x: 712, y: 248 });
    expect(pos.y + baseSpace.size.height).toBeLessThan(290);
  });

  it("moves below the cursor near the top-right edge", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 85, bottom: 115 },
      release: { x: 800, y: 95 },
      cursorPlacement: "right",
    });
    expect(pos).toEqual({ x: 712, y: 101 });
    expect(pos.y).toBeGreaterThan(95);
  });

  it("places above the selection when preferredSide is above", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 260, bottom: 300 },
      release: null,
      preferredSide: "above",
    });
    expect(pos).toEqual({ x: 120, y: 218 });
  });

  it("flips below the selection when above has no space", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 90, bottom: 130 },
      release: null,
      preferredSide: "above",
    });
    expect(pos).toEqual({ x: 120, y: 136 });
  });

  it("places below the selection when preferredSide is below", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 260, bottom: 300 },
      release: null,
      preferredSide: "below",
    });
    expect(pos).toEqual({ x: 120, y: 306 });
  });

  it("flips above the selection when below has no space", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 640, bottom: 680 },
      release: null,
      preferredSide: "below",
    });
    expect(pos).toEqual({ x: 120, y: 598 });
  });

  it("keeps official under-cursor placement when cursorPlacement is under", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 260, bottom: 300 },
      release: { x: 420, y: 290 },
      preferredSide: "above",
      cursorPlacement: "under",
    });
    expect(pos).toEqual({ x: 404, y: 276 });
  });
});
