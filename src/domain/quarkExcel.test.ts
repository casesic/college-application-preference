import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { moveGroupToTier } from "./layout";
import { addManualGroup, permanentlyDeleteGroup, updateGroupMeta } from "./plan";
import { mergeQuarkExcelImport, parseQuarkExcel } from "./quarkExcel";
import { LayoutState, VolunteerPlan } from "./types";

function makeWorkbook(rows: unknown[][]): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet0");
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" });
}

function fixture(rows: unknown[][] = []) {
  return makeWorkbook([
    ["夸克志愿表 测试", "", "", "", "", "", "", "", "", "", ""],
    ["志愿序号", "专业组代码", "院校名称", "专业\n代码", "专业名称", "最低分/排名\n2025首选物理", "学制", "学费", "招生\n人数", "备注"],
    ...rows,
  ]);
}

describe("parseQuarkExcel", () => {
  it("aggregates three major rows into one volunteer group", () => {
    const result = parseQuarkExcel(
      fixture([
        ["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2, ""],
        ["专业组1", "1042(501)", "天津大学", "A2", "建筑类", "618/3200", 5, 5800, 1, ""],
        ["专业组1", "1042(501)", "天津大学", "A3", "医学试验班", "617/3300", 5, 6200, 1, ""],
      ]),
    );

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].majors).toHaveLength(3);
    expect(result.groups[0].schoolCode).toBe("1042");
    expect(result.groups[0].groupCode).toBe("501");
  });

  it("keeps different professional groups from one school separate", () => {
    const result = parseQuarkExcel(
      fixture([
        ["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2, ""],
        ["专业组2", "1042(502)", "天津大学", "B1", "理科试验班", "621/2800", 4, 5800, 2, ""],
      ]),
    );

    expect(result.groups).toHaveLength(2);
    expect(result.groups.map((group) => group.groupCode)).toEqual(["501", "502"]);
  });

  it("deduplicates repeated major rows inside the same group", () => {
    const result = parseQuarkExcel(
      fixture([
        ["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2, ""],
        ["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2, ""],
      ]),
    );

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].majors).toHaveLength(1);
  });
});

describe("mergeQuarkExcelImport", () => {
  it("adds new groups to pending and preserves group unit when moved", () => {
    const parsed = parseQuarkExcel(
      fixture([
        ["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2, ""],
        ["专业组1", "1042(501)", "天津大学", "A2", "建筑类", "618/3200", 5, 5800, 1, ""],
      ]),
    );
    const merged = mergeQuarkExcelImport({ preambleMarkdown: "# test", groupsById: {} }, emptyLayout(), parsed.groups);
    const groupId = merged.layout.pending[0];
    const moved = moveGroupToTier(merged.layout, groupId, "rush");

    expect(merged.layout.pending).toHaveLength(1);
    expect(moved.rush).toEqual([groupId]);
    expect(merged.plan.groupsById[groupId].majors).toHaveLength(2);
  });

  it("updates existing groups without losing id, tier, order, note, or lock", () => {
    const first = parseQuarkExcel(
      fixture([["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2, ""]]),
    );
    const firstMerge = mergeQuarkExcelImport({ preambleMarkdown: "# test", groupsById: {} }, emptyLayout(), first.groups);
    const groupId = firstMerge.layout.pending[0];
    const rushLayout = moveGroupToTier(firstMerge.layout, groupId, "rush");
    const notedPlan = updateGroupMeta(firstMerge.plan, groupId, { userNote: "重点关注" });
    notedPlan.groupsById[groupId].isLocked = true;

    const second = parseQuarkExcel(
      fixture([
        ["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2, ""],
        ["专业组1", "1042(501)", "天津大学", "A2", "建筑类", "618/3200", 5, 5800, 1, ""],
      ]),
    );
    const secondMerge = mergeQuarkExcelImport(notedPlan, rushLayout, second.groups);

    expect(secondMerge.layout.rush).toEqual([groupId]);
    expect(secondMerge.preview.existingGroups).toBe(1);
    expect(Object.keys(secondMerge.plan.groupsById)).toHaveLength(1);
    expect(secondMerge.plan.groupsById[groupId].userNote).toBe("重点关注");
    expect(secondMerge.plan.groupsById[groupId].isLocked).toBe(true);
    expect(secondMerge.plan.groupsById[groupId].majors).toHaveLength(2);
  });
});

describe("delete and restore group data", () => {
  it("permanently deletes from groupsById and layout", () => {
    const added = addManualGroup(basePlan(), emptyLayout(), {
      schoolName: "测试大学",
      groupCode: "501",
      tier: "pending",
    });
    const removed = permanentlyDeleteGroup(added.plan, added.layout, added.groupId);

    expect(removed.plan.groupsById[added.groupId]).toBeUndefined();
    expect(removed.layout.pending).toHaveLength(0);
  });
});

function emptyLayout(): LayoutState {
  return { pending: [], rush: [], steady: [], safe: [], removed: [] };
}

function basePlan(): VolunteerPlan {
  return { preambleMarkdown: "# test", groupsById: {} };
}
