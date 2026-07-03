import { describe, expect, it } from "vitest";
import {
  assignMajorRank,
  clearMajorSelection,
  getSelectedMajorsByRank,
  toggleMajorSelected,
} from "./majorSelection";
import { Major, VolunteerPlan } from "./types";

describe("major selection rules", () => {
  it("selects at most six majors inside one group", () => {
    let plan = planWithMajors(makeMajors(7));
    for (let index = 1; index <= 6; index += 1) {
      plan = toggleMajorSelected(plan, "g", `m${index}`);
    }

    expect(selected(plan).map((major) => major.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(selected(plan)).toHaveLength(6);
  });

  it("rejects the seventh selected major", () => {
    let plan = planWithMajors(makeMajors(7));
    for (let index = 1; index <= 7; index += 1) {
      plan = toggleMajorSelected(plan, "g", `m${index}`);
    }

    expect(selected(plan).map((major) => major.id)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(plan.groupsById.g.majors.find((major) => major.id === "m7")?.rank).toBeNull();
  });

  it("compacts ranks after unselecting a major", () => {
    let plan = planWithMajors(makeMajors(4));
    for (let index = 1; index <= 4; index += 1) {
      plan = toggleMajorSelected(plan, "g", `m${index}`);
    }
    plan = toggleMajorSelected(plan, "g", "m2");

    expect(selected(plan).map((major) => `${major.id}:${major.rank}`)).toEqual(["m1:1", "m3:2", "m4:3"]);
  });

  it("assigns a selected major to a new rank", () => {
    let plan = planWithMajors(makeMajors(3));
    for (let index = 1; index <= 3; index += 1) {
      plan = toggleMajorSelected(plan, "g", `m${index}`);
    }
    plan = assignMajorRank(plan, "g", "m3", 1);

    expect(selected(plan).map((major) => `${major.id}:${major.rank}`)).toEqual(["m3:1", "m1:2", "m2:3"]);
  });

  it("clears group selection", () => {
    let plan = planWithMajors(makeMajors(2));
    plan = toggleMajorSelected(plan, "g", "m1");
    plan = clearMajorSelection(plan, "g");

    expect(selected(plan)).toHaveLength(0);
    expect(plan.groupsById.g.majors.every((major) => major.rank === null && !major.selected)).toBe(true);
  });
});

function selected(plan: VolunteerPlan): Major[] {
  return getSelectedMajorsByRank(plan.groupsById.g);
}

function makeMajors(count: number): Major[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `m${index + 1}`,
    name: `专业${index + 1}`,
    selected: false,
    rank: null,
  }));
}

function planWithMajors(majors: Major[]): VolunteerPlan {
  return {
    preambleMarkdown: "# test",
    groupsById: {
      g: {
        id: "g",
        source: "manual",
        canonicalKey: "test|501",
        title: "测试大学｜专业组 501",
        schoolName: "测试大学",
        groupCode: "501",
        majors,
        warnings: [],
      },
    },
  };
}
