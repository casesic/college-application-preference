import { getDisplayNumber } from "./layout";
import { buildExportMajorRows, ExportMajorRow } from "./exportMajors";
import { FORMAL_TIERS, LayoutState, VolunteerGroup, VolunteerPlan } from "./types";

export type VolunteerExcelRow = {
  分区: string;
  志愿序号: number;
  院校名称: string;
  院校代码: string;
  专业组代码: string;
  填报状态: string;
  组内志愿: string;
  专业代码: string;
  "专业名称 / 备注": string;
  "学制 / 学费": string;
  "2026计划": string;
  "2025最低分": string;
  "2025最低位次": string;
  选科要求: string;
  用户备注: string;
};

const TIER_EXPORT_LABELS = {
  rush: "冲",
  steady: "稳",
  safe: "保",
} as const;

export function buildVolunteerExcelRows(plan: VolunteerPlan, layout: LayoutState): VolunteerExcelRow[] {
  return FORMAL_TIERS.flatMap((tier) =>
    layout[tier].flatMap((groupId) => {
      const group = plan.groupsById[groupId];
      if (!group) {
        return [];
      }
      return buildExportMajorRows(group).map((majorRow) => toExcelRow(group, layout, groupId, tier, majorRow));
    }),
  );
}

function toExcelRow(
  group: VolunteerGroup,
  layout: LayoutState,
  groupId: string,
  tier: (typeof FORMAL_TIERS)[number],
  majorRow: ExportMajorRow,
): VolunteerExcelRow {
  return {
    分区: TIER_EXPORT_LABELS[tier],
    志愿序号: getDisplayNumber(layout, groupId),
    院校名称: group.schoolName,
    院校代码: group.schoolCode ?? "",
    专业组代码: group.groupCode ?? "",
    填报状态: majorRow.selectionStatus,
    组内志愿: majorRow.intraGroupPreference,
    专业代码: majorRow.code,
    "专业名称 / 备注": majorRow.nameAndNote,
    "学制 / 学费": majorRow.durationAndTuition,
    "2026计划": majorRow.plan2026,
    "2025最低分": majorRow.lowestScore2025,
    "2025最低位次": majorRow.lowestRank2025,
    选科要求: group.selectionRequirement ?? "",
    用户备注: group.userNote ?? "",
  };
}
