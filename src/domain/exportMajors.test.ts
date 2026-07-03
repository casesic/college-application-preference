import { describe, expect, it } from "vitest";
import { buildExportMajorRows } from "./exportMajors";
import { VolunteerGroup } from "./types";

describe("buildExportMajorRows", () => {
  it("exports six selected majors first and keeps additional unselected majors", () => {
    const group: VolunteerGroup = {
      id: "g",
      source: "manual",
      canonicalKey: "test|501",
      title: "测试大学｜专业组 501",
      schoolName: "测试大学",
      groupCode: "501",
      majors: [
        { id: "m1", code: "A1", name: "第一专业", selected: true, rank: 6 },
        { id: "m2", code: "A2", name: "第二专业", selected: false, rank: null },
        { id: "m3", code: "A3", name: "第三专业", selected: true, rank: 1 },
        { id: "m4", code: "A4", name: "第四专业", selected: true, rank: 2 },
        { id: "m5", code: "A5", name: "第五专业", selected: true, rank: 3 },
        { id: "m6", code: "A6", name: "第六专业", selected: false, rank: null },
        { id: "m7", code: "A7", name: "第七专业", selected: true, rank: 4 },
        { id: "m8", code: "A8", name: "第八专业", selected: true, rank: 5 },
        { id: "m9", code: "A9", name: "第九专业", selected: false, rank: null },
        { id: "m10", code: "A10", name: "第十专业", selected: false, rank: null },
      ],
      warnings: [],
    };

    const originalMajors = group.majors.map((major) => ({ ...major }));
    const rows = buildExportMajorRows(group);

    expect(rows.map((row) => `${row.selectionStatus}:${row.intraGroupPreference}:${row.code}`)).toEqual([
      "已选:志愿1:A3",
      "已选:志愿2:A4",
      "已选:志愿3:A5",
      "已选:志愿4:A7",
      "已选:志愿5:A8",
      "已选:志愿6:A1",
      "未选:—:A2",
      "未选:—:A6",
      "未选:—:A9",
      "未选:—:A10",
    ]);
    expect(group.majors).toEqual(originalMajors);
  });
});
