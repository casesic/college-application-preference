import { describe, expect, it } from "vitest";
import { reducer } from "./App";
import { getSelectedMajorIdsByRank } from "./domain/majorSelection";
import { LayoutState, Major, VolunteerGroup, VolunteerPlan } from "./domain/types";

type ReducerState = Parameters<typeof reducer>[0];

describe("App reducer major-selection performance guarantees", () => {
  it("updates only the target group and records lightweight history", () => {
    const state = makeState();
    const untouchedGroup = state.plan.groupsById.g2;
    const untouchedMajors = untouchedGroup.majors;
    const untouchedRawRows = untouchedGroup.rawSourceRows;

    const next = reducer(state, { type: "TOGGLE_MAJOR_SELECTED", groupId: "g1", majorId: "g1-m1" });

    expect(next.plan.groupsById.g1).not.toBe(state.plan.groupsById.g1);
    expect(next.plan.groupsById.g2).toBe(untouchedGroup);
    expect(next.plan.groupsById.g2.majors).toBe(untouchedMajors);
    expect(next.plan.groupsById.g2.rawSourceRows).toBe(untouchedRawRows);
    expect(Object.entries(next.plan.groupsById).filter(([id, group]) => group !== state.plan.groupsById[id])).toHaveLength(1);
    expect(next.past).toHaveLength(1);
    expect(next.past[0]).toMatchObject({
      kind: "major-selection",
      groupId: "g1",
      before: [],
      after: ["g1-m1"],
    });
  });

  it("compacts current group ranks without changing other groups or snapshot history", () => {
    let state = makeState();
    state = reducer(state, { type: "TOGGLE_MAJOR_SELECTED", groupId: "g1", majorId: "g1-m1" });
    state = reducer(state, { type: "TOGGLE_MAJOR_SELECTED", groupId: "g1", majorId: "g1-m2" });
    state = reducer(state, { type: "TOGGLE_MAJOR_SELECTED", groupId: "g1", majorId: "g1-m3" });
    state = reducer(state, { type: "TOGGLE_MAJOR_SELECTED", groupId: "g2", majorId: "g2-m1" });
    const g2 = state.plan.groupsById.g2;
    const beforePastLength = state.past.length;

    const next = reducer(state, { type: "TOGGLE_MAJOR_SELECTED", groupId: "g1", majorId: "g1-m2" });

    expect(getSelectedMajorIdsByRank(next.plan.groupsById.g1)).toEqual(["g1-m1", "g1-m3"]);
    expect(next.plan.groupsById.g1.majors.find((major) => major.id === "g1-m3")?.rank).toBe(2);
    expect(next.plan.groupsById.g2).toBe(g2);
    expect(getSelectedMajorIdsByRank(next.plan.groupsById.g2)).toEqual(["g2-m1"]);
    expect(next.past).toHaveLength(beforePastLength + 1);
    expect(next.past.at(-1)).toMatchObject({ kind: "major-selection" });
  });

  it("clears six selected majors with one action and one history entry", () => {
    let state = makeState();
    for (let index = 1; index <= 6; index += 1) {
      state = reducer(state, { type: "TOGGLE_MAJOR_SELECTED", groupId: "g1", majorId: `g1-m${index}` });
    }
    const beforePastLength = state.past.length;

    const next = reducer(state, { type: "CLEAR_MAJOR_SELECTION", groupId: "g1" });

    expect(getSelectedMajorIdsByRank(next.plan.groupsById.g1)).toEqual([]);
    expect(next.past).toHaveLength(beforePastLength + 1);
    expect(next.past.at(-1)).toMatchObject({
      kind: "major-selection",
      before: ["g1-m1", "g1-m2", "g1-m3", "g1-m4", "g1-m5", "g1-m6"],
      after: [],
    });
  });
});

function makeState(): ReducerState {
  const layout: LayoutState = {
    pending: [],
    rush: Array.from({ length: 42 }, (_, index) => `g${index + 1}`),
    steady: [],
    safe: [],
    removed: [],
  };
  const plan: VolunteerPlan = {
    preambleMarkdown: "# test",
    groupsById: Object.fromEntries(layout.rush.map((id) => [id, makeGroup(id)])),
  };
  return {
    plan,
    layout,
    active: true,
    initial: { plan, layout },
    fileName: "test.md",
    documentWarnings: [],
    past: [],
    future: [],
  };
}

function makeGroup(id: string): VolunteerGroup {
  const rawSourceRows = [{ id }];
  return {
    id,
    source: "quark_excel",
    canonicalKey: `${id}|501`,
    title: `测试大学${id}｜专业组 501`,
    schoolName: `测试大学${id}`,
    groupCode: "501",
    majors: makeMajors(id, 8),
    rawBodyMarkdown: `raw-${id}`,
    rawSourceRows,
    warnings: [],
  };
}

function makeMajors(groupId: string, count: number): Major[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${groupId}-m${index + 1}`,
    name: `专业${index + 1}`,
    selected: false,
    rank: null,
  }));
}
