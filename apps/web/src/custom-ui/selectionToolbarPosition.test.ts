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
  it("defaults to placing the toolbar above the selection", () => {
    expect(defaults.selectionToolbarPosition).toBe("above");
    expect(SELECTION_TOOLBAR_POSITIONS).toEqual(["above", "below", "cursor", "off"]);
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

  it("keeps official under-cursor placement when release is provided", () => {
    const pos = resolveSelectionToolbarPosition({
      ...baseSpace,
      selection: { top: 260, bottom: 300 },
      release: { x: 420, y: 290 },
      preferredSide: "above",
    });
    expect(pos).toEqual({ x: 404, y: 276 });
  });
});
