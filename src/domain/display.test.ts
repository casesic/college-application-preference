import { describe, expect, it } from "vitest";
import { buildMajorDisplayRows } from "./display";
import { VolunteerGroup } from "./types";

function group(majors: VolunteerGroup["majors"]): VolunteerGroup {
  return {
    id: "g",
    source: "quark_excel",
    canonicalKey: "school|501",
    title: "测试大学｜专业组 501",
    schoolName: "测试大学",
    groupCode: "501",
    majors,
    warnings: [],
  };
}

describe("buildMajorDisplayRows", () => {
  it("maps Markdown majors into the standard six columns", () => {
    const rows = buildMajorDisplayRows(
      group([
        {
          id: "m1",
          code: "A1",
          name: "机械工程",
          selected: true,
          rank: 1,
          durationAndTuition: "4年 / 5000元",
          plan2026: "6人",
          lowestScore2025: "600",
          lowestRank2025: "10000",
        },
      ]),
    );

    expect(rows[0]).toEqual({
      code: "A1",
      id: "m1",
      selected: true,
      rank: 1,
      canSelect: true,
      nameAndNote: "机械工程",
      durationAndTuition: "4年 / 5000元",
      plan2026: "6人",
      lowestScore2025: "600",
      lowestRank2025: "10000",
    });
  });

  it("maps Excel majors and appends people count when needed", () => {
    const rows = buildMajorDisplayRows(
      group([
        {
          id: "m1",
          code: "B1",
          name: "金融学",
          selected: false,
          rank: null,
          note: "双学位",
          rawFields: {
            学制: "4",
            学费: "5500",
            "招生\n人数": "2",
            "最低分/排名\n2025首选物理": "609/6383",
          },
          lowestScore2025: "609",
          lowestRank2025: "6383",
        },
      ]),
    );

    expect(rows[0].nameAndNote).toBe("金融学（双学位）");
    expect(rows[0].durationAndTuition).toBe("4年 / 5500元");
    expect(rows[0].plan2026).toBe("2人");
    expect(rows[0].lowestScore2025).toBe("609");
    expect(rows[0].lowestRank2025).toBe("6383");
  });

  it("uses 无 for missing fields", () => {
    const rows = buildMajorDisplayRows(group([{ id: "m1", name: "未知专业", selected: false, rank: null }]));

    expect(rows[0]).toEqual({
      id: "m1",
      selected: false,
      rank: null,
      canSelect: true,
      code: "无",
      nameAndNote: "未知专业",
      durationAndTuition: "无",
      plan2026: "无",
      lowestScore2025: "无",
      lowestRank2025: "无",
    });
  });
});
