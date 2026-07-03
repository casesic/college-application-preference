import { describe, expect, it, vi } from "vitest";
import {
  createDebouncedPersistedStateSaver,
  createSourceHash,
  loadPersistedState,
  savePersistedState,
  storageKeyForHash,
} from "./storage";
import { LayoutState, VolunteerPlan } from "./types";

const layout: LayoutState = {
  pending: [],
  rush: ["a"],
  steady: ["b"],
  safe: ["c"],
  removed: [],
};

const plan: VolunteerPlan = {
  preambleMarkdown: "# test",
  groupsById: {
    a: { id: "a", source: "manual", canonicalKey: "a|1", title: "A", schoolName: "A", groupCode: "1", majors: [], warnings: [] },
    b: { id: "b", source: "manual", canonicalKey: "b|1", title: "B", schoolName: "B", groupCode: "1", majors: [], warnings: [] },
    c: { id: "c", source: "manual", canonicalKey: "c|1", title: "C", schoolName: "C", groupCode: "1", majors: [], warnings: [] },
  },
};

describe("local persisted state", () => {
  it("saves and restores V2 plan and layout by source hash", async () => {
    const key = storageKeyForHash(await createSourceHash("same source"));
    savePersistedState(key, plan, layout);

    expect(loadPersistedState(key, plan)).toEqual({ plan, layout });
  });

  it("keeps selected major rank after reload", () => {
    const selectedPlan: VolunteerPlan = {
      preambleMarkdown: "# test",
      groupsById: {
        a: {
          id: "a",
          source: "manual",
          canonicalKey: "a|1",
          title: "A",
          schoolName: "A",
          groupCode: "1",
          majors: [{ id: "m1", name: "专业1", selected: true, rank: 1 }],
          warnings: [],
        },
      },
    };
    localStorage.setItem(
      "volunteer-sorter:selected",
      JSON.stringify({ version: 2, savedAt: "now", plan: selectedPlan, layout: { ...layout, rush: ["a"], steady: [], safe: [] } }),
    );

    expect(loadPersistedState("volunteer-sorter:selected", selectedPlan)?.plan.groupsById.a.majors[0]).toMatchObject({
      selected: true,
      rank: 1,
    });
  });

  it("migrates compatible V1 layout data", () => {
    localStorage.setItem(
      "volunteer-sorter:v1",
      JSON.stringify({ version: 1, savedAt: "now", layout: { rush: ["a"], steady: ["b"], safe: ["c"] } }),
    );

    expect(loadPersistedState("volunteer-sorter:v1", plan)?.layout).toEqual(layout);
  });

  it("ignores invalid data", () => {
    localStorage.setItem("volunteer-sorter:bad", "{bad");
    expect(loadPersistedState("volunteer-sorter:bad", plan)).toBeUndefined();
  });

  it("debounces repeated writes and flushes the latest state", () => {
    vi.useFakeTimers();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const saver = createDebouncedPersistedStateSaver(350);
    const updatedPlan: VolunteerPlan = {
      ...plan,
      groupsById: {
        ...plan.groupsById,
        a: {
          ...plan.groupsById.a,
          majors: [{ id: "m1", name: "专业1", selected: true, rank: 1 }],
        },
      },
    };

    saver.schedule("volunteer-sorter:debounced", plan, layout);
    saver.schedule("volunteer-sorter:debounced", updatedPlan, layout);

    expect(setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(349);
    expect(setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(loadPersistedState("volunteer-sorter:debounced", plan)?.plan.groupsById.a.majors[0]).toMatchObject({
      selected: true,
      rank: 1,
    });
    vi.useRealTimers();
  });
});
