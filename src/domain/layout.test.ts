import { describe, expect, it } from "vitest";
import {
  archiveGroup,
  getDisplayNumber,
  getFormalIds,
  moveGroupToTier,
  moveWithinTier,
  restoreGroup,
  validateLayout,
} from "./layout";
import { LayoutState } from "./types";

const layout: LayoutState = {
  pending: ["p"],
  rush: ["a", "b", "c"],
  steady: ["d", "e"],
  safe: ["f"],
  removed: ["x"],
};

describe("layout operations", () => {
  it("moves groups inside one tier", () => {
    const next = moveWithinTier(layout, "rush", 0, 2);

    expect(next.rush).toEqual(["b", "c", "a"]);
    expect(layout.rush).toEqual(["a", "b", "c"]);
  });

  it("moves groups across pending/rush/steady/safe tiers", () => {
    const next = moveGroupToTier(layout, "p", "safe", 1);

    expect(next.pending).toEqual([]);
    expect(next.safe).toEqual(["f", "p"]);
  });

  it("computes formal numbers from rush, steady, safe only", () => {
    expect(getFormalIds(layout)).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(getDisplayNumber(layout, "p")).toBe(0);
    expect(getDisplayNumber(layout, "a")).toBe(1);
    expect(getDisplayNumber(layout, "f")).toBe(6);
    expect(getDisplayNumber(layout, "x")).toBe(0);
  });

  it("archives and restores without losing group ids", () => {
    const archived = archiveGroup(layout, "b");
    expect(archived.rush).toEqual(["a", "c"]);
    expect(archived.removed).toEqual(["x", "b"]);

    const restored = restoreGroup(archived, "b");
    expect(restored.pending).toEqual(["p", "b"]);
    expect(restored.removed).toEqual(["x"]);
  });

  it("validates complete non-duplicated layouts", () => {
    expect(validateLayout(layout, ["p", "a", "b", "c", "d", "e", "f", "x"])).toBe(true);
    expect(validateLayout({ ...layout, safe: ["a"] }, ["p", "a", "b", "c", "d", "e", "f", "x"])).toBe(false);
  });
});
