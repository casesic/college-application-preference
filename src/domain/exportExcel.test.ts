import { describe, expect, it } from "vitest";
import { buildVolunteerExcelRows } from "./exportExcel";
import { LayoutState, VolunteerPlan } from "./types";

describe("buildVolunteerExcelRows", () => {
  it("outputs selected majors by rank and unselected majors afterward", () => {
    const layout: LayoutState = { pending: [], rush: ["g"], steady: [], safe: [], removed: [] };
    const plan: VolunteerPlan = {
      preambleMarkdown: "# test",
      groupsById: {
        g: {
          id: "g",
          source: "manual",
          canonicalKey: "test|501",
          title: "测试大学｜专业组 501",
          schoolName: "测试大学",
          schoolCode: "1001",
          groupCode: "501",
          selectionRequirement: "物理+化学",
          userNote: "优先考虑",
          majors: [
            { id: "m1", code: "A1", name: "第一专业", selected: true, rank: 2 },
            { id: "m2", code: "A2", name: "第二专业", selected: false, rank: null },
            { id: "m3", code: "A3", name: "第三专业", selected: true, rank: 1 },
          ],
          warnings: [],
        },
      },
    };

    expect(buildVolunteerExcelRows(plan, layout)).toEqual([
      expect.objectContaining({
        志愿序号: 1,
        分区: "冲",
        院校名称: "测试大学",
        院校代码: "1001",
        专业组代码: "501",
        填报状态: "已选",
        组内志愿: "志愿1",
        专业代码: "A3",
        "专业名称 / 备注": "第三专业",
        选科要求: "物理+化学",
        用户备注: "优先考虑",
      }),
      expect.objectContaining({ 填报状态: "已选", 组内志愿: "志愿2", 专业代码: "A1" }),
      expect.objectContaining({ 填报状态: "未选", 组内志愿: "—", 专业代码: "A2" }),
    ]);
  });

  it("outputs every Excel row when no majors are selected", () => {
    const layout: LayoutState = { pending: [], rush: ["g"], steady: [], safe: [], removed: [] };
    const plan: VolunteerPlan = {
      preambleMarkdown: "# test",
      groupsById: {
        g: {
          id: "g",
          source: "manual",
          canonicalKey: "test|501",
          title: "测试大学｜专业组 501",
          schoolName: "测试大学",
          groupCode: "501",
          majors: Array.from({ length: 5 }, (_, index) => ({
            id: `m${index + 1}`,
            code: `A${index + 1}`,
            name: `第${index + 1}专业`,
            selected: false,
            rank: null,
          })),
          warnings: [],
        },
      },
    };

    const rows = buildVolunteerExcelRows(plan, layout);

    expect(rows).toHaveLength(5);
    expect(rows.map((row) => `${row.填报状态}:${row.组内志愿}:${row.专业代码}`)).toEqual([
      "未选:—:A1",
      "未选:—:A2",
      "未选:—:A3",
      "未选:—:A4",
      "未选:—:A5",
    ]);
  });
});
