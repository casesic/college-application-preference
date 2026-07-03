import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getFormalIds } from "./layout";
import { exportVolunteerMarkdown, parseVolunteerMarkdown } from "./markdown";
import { FORMAL_TIERS } from "./types";

function readSampleVolunteerTable(): string {
  return readFileSync(resolve(process.cwd(), "examples/sample-volunteer-plan.md"), "utf8");
}

describe("parseVolunteerMarkdown", () => {
  it("parses the sample volunteer plan without hard-coded counts", () => {
    const source = readSampleVolunteerTable();
    const parsed = parseVolunteerMarkdown(source);
    const allIds = getFormalIds(parsed.layout);
    const sourceEntryCount =
      source.match(/^###\s+/gm)?.length ?? source.match(/^\d+[.、]\s+/gm)?.length ?? 0;

    expect(parsed.layout.rush.length).toBeGreaterThan(0);
    expect(parsed.layout.steady.length).toBeGreaterThan(0);
    expect(parsed.layout.safe.length).toBeGreaterThan(0);
    expect(parsed.layout.pending).toHaveLength(0);
    expect(parsed.layout.removed).toHaveLength(0);
    expect(allIds).toHaveLength(sourceEntryCount);
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("keeps one professional group as one volunteer with all majors inside", () => {
    const parsed = parseVolunteerMarkdown(readSampleVolunteerTable());
    const first = parsed.plan.groupsById[parsed.layout.rush[0]];

    expect(first.source).toBe("markdown");
    expect(first.majors.length).toBeGreaterThan(1);
    expect(first.rawBodyMarkdown).toContain("| 填报状态 | 组内志愿 | 专业代号 | 专业名称 / 备注 |");
  });
});

describe("exportVolunteerMarkdown", () => {
  it("round-trips the real document after sorting", () => {
    const parsed = parseVolunteerMarkdown(readSampleVolunteerTable());
    const movedLayout = {
      ...parsed.layout,
      rush: parsed.layout.rush.slice(1),
      steady: [parsed.layout.rush[0], ...parsed.layout.steady.slice().reverse()],
    };

    const exported = exportVolunteerMarkdown(parsed.plan, movedLayout);
    const reparsed = parseVolunteerMarkdown(exported);

    expect(getFormalIds(reparsed.layout)).toHaveLength(getFormalIds(parsed.layout).length);
    FORMAL_TIERS.forEach((tier) => {
      expect(reparsed.layout[tier].map((id) => reparsed.plan.groupsById[id].title)).toEqual(
        movedLayout[tier].map((id) => parsed.plan.groupsById[id].title),
      );
    });
  });

  it("exports globally continuous display numbers for formal tiers only", () => {
    const parsed = parseVolunteerMarkdown(readSampleVolunteerTable());
    const exported = exportVolunteerMarkdown(parsed.plan, {
      ...parsed.layout,
      pending: [parsed.layout.rush[0]],
      rush: parsed.layout.rush.slice(1),
      removed: [parsed.layout.safe[0]],
      safe: parsed.layout.safe.slice(1),
    });
    const numbers = Array.from(exported.matchAll(/^###\s+(\d+)\./gm)).map((match) =>
      Number(match[1]),
    );

    expect(numbers).toEqual(numbers.map((_, index) => index + 1));
    expect(exported).not.toContain("待整理");
    expect(exported).not.toContain("已移除");
  });

  it("exports selected majors first by rank and then unselected majors in original order", () => {
    const exported = exportVolunteerMarkdown(
      {
        preambleMarkdown: "# test",
        groupsById: {
          g: {
            id: "g",
            source: "manual",
            canonicalKey: "test|501",
            title: "测试大学｜专业组 501",
            schoolName: "测试大学",
            groupCode: "501",
            majors: [
              { id: "m1", code: "A1", name: "第一专业", selected: true, rank: 2 },
              { id: "m2", code: "A2", name: "第二专业", selected: false, rank: null },
              { id: "m3", code: "A3", name: "第三专业", selected: true, rank: 1 },
              { id: "m4", code: "A4", name: "第四专业", selected: false, rank: null },
            ],
            warnings: [],
          },
        },
      },
      { pending: [], rush: ["g"], steady: [], safe: [], removed: [] },
    );

    expect(exported).toContain("| 填报状态 | 组内志愿 | 专业代号 | 专业名称 / 备注 |");
    expect(exported.indexOf("| 已选 | 志愿1 | A3 | 第三专业 |")).toBeLessThan(
      exported.indexOf("| 已选 | 志愿2 | A1 | 第一专业 |"),
    );
    expect(exported.indexOf("| 已选 | 志愿2 | A1 | 第一专业 |")).toBeLessThan(
      exported.indexOf("| 未选 | — | A2 | 第二专业 |"),
    );
    expect(exported.indexOf("| 未选 | — | A2 | 第二专业 |")).toBeLessThan(
      exported.indexOf("| 未选 | — | A4 | 第四专业 |"),
    );
  });

  it("exports all majors when a group has zero selected majors", () => {
    const exported = exportVolunteerMarkdown(
      {
        preambleMarkdown: "# test",
        groupsById: {
          g: {
            id: "g",
            source: "manual",
            canonicalKey: "test|501",
            title: "测试大学｜专业组 501",
            schoolName: "测试大学",
            groupCode: "501",
            majors: [
              { id: "m1", code: "A1", name: "第一专业", selected: false, rank: null },
              { id: "m2", code: "A2", name: "第二专业", selected: false, rank: null },
              { id: "m3", code: "A3", name: "第三专业", selected: false, rank: null },
              { id: "m4", code: "A4", name: "第四专业", selected: false, rank: null },
              { id: "m5", code: "A5", name: "第五专业", selected: false, rank: null },
            ],
            warnings: [],
          },
        },
      },
      { pending: [], rush: ["g"], steady: [], safe: [], removed: [] },
    );

    expect(exported).toContain("| 未选 | — | A1 | 第一专业 |");
    expect(exported).toContain("| 未选 | — | A2 | 第二专业 |");
    expect(exported).toContain("| 未选 | — | A3 | 第三专业 |");
    expect(exported).toContain("| 未选 | — | A4 | 第四专业 |");
    expect(exported).toContain("| 未选 | — | A5 | 第五专业 |");
    expect(exported).not.toContain("暂无已选择专业");
  });

  it("re-imports exported selection status and ranks without splitting the group", () => {
    const exported = exportVolunteerMarkdown(
      {
        preambleMarkdown: "# test",
        groupsById: {
          g: {
            id: "g",
            source: "manual",
            canonicalKey: "test|501",
            title: "测试大学｜专业组 501",
            schoolName: "测试大学",
            groupCode: "501",
            majors: [
              { id: "m1", code: "A1", name: "第一专业", selected: true, rank: 2 },
              { id: "m2", code: "A2", name: "第二专业", selected: false, rank: null },
              { id: "m3", code: "A3", name: "第三专业", selected: true, rank: 1 },
            ],
            warnings: [],
          },
        },
      },
      { pending: [], rush: ["g"], steady: [], safe: [], removed: [] },
    );

    const reparsed = parseVolunteerMarkdown(exported);
    const group = reparsed.plan.groupsById[reparsed.layout.rush[0]];

    expect(reparsed.layout.rush).toHaveLength(1);
    expect(group.majors.map((major) => [major.code, major.selected, major.rank])).toEqual([
      ["A3", true, 1],
      ["A1", true, 2],
      ["A2", false, null],
    ]);
  });
});
