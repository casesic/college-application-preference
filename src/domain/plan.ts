import { removeGroupFromLayout } from "./layout";
import { hashString, makeCanonicalKey } from "./markdown";
import { LayoutState, Tier, VolunteerGroup, VolunteerPlan } from "./types";

export type ManualGroupInput = {
  schoolName: string;
  schoolCode?: string;
  groupCode: string;
  tier: Exclude<Tier, "removed">;
  selectionRequirement?: string;
  pageStatus?: string;
  userNote?: string;
};

export type GroupMetaInput = Partial<
  Pick<
    VolunteerGroup,
    "schoolName" | "schoolCode" | "groupCode" | "selectionRequirement" | "pageStatus" | "userNote"
  >
>;

export function addManualGroup(
  plan: VolunteerPlan,
  layout: LayoutState,
  input: ManualGroupInput,
): { plan: VolunteerPlan; layout: LayoutState; groupId: string } {
  const canonicalKey = makeCanonicalKey(input.schoolName, input.schoolCode, input.groupCode);
  const baseId = `manual-${hashString(`${canonicalKey}-${Date.now()}`)}`;
  const groupId = makeUniqueId(baseId, plan.groupsById);
  const group: VolunteerGroup = {
    id: groupId,
    source: "manual",
    canonicalKey,
    title: `${input.schoolName}｜专业组 ${input.groupCode}`,
    schoolName: input.schoolName,
    schoolCode: input.schoolCode,
    groupCode: input.groupCode,
    selectionRequirement: input.selectionRequirement,
    pageStatus: input.pageStatus,
    majors: [],
    userNote: input.userNote,
    warnings: [],
  };

  return {
    plan: { ...plan, groupsById: { ...plan.groupsById, [groupId]: group } },
    layout: { ...layout, [input.tier]: [...layout[input.tier], groupId] },
    groupId,
  };
}

export function updateGroupMeta(plan: VolunteerPlan, groupId: string, meta: GroupMetaInput): VolunteerPlan {
  const group = plan.groupsById[groupId];
  if (!group) {
    return plan;
  }
  const nextGroup: VolunteerGroup = {
    ...group,
    ...meta,
    title:
      meta.schoolName || meta.groupCode
        ? `${meta.schoolName ?? group.schoolName}｜专业组 ${meta.groupCode ?? group.groupCode ?? ""}`.trim()
        : group.title,
    canonicalKey:
      meta.schoolName || meta.schoolCode || meta.groupCode
        ? makeCanonicalKey(
            meta.schoolName ?? group.schoolName,
            meta.schoolCode ?? group.schoolCode,
            meta.groupCode ?? group.groupCode,
          )
        : group.canonicalKey,
  };
  return { ...plan, groupsById: { ...plan.groupsById, [groupId]: nextGroup } };
}

export function toggleGroupLock(plan: VolunteerPlan, groupId: string): VolunteerPlan {
  const group = plan.groupsById[groupId];
  if (!group) {
    return plan;
  }
  return {
    ...plan,
    groupsById: { ...plan.groupsById, [groupId]: { ...group, isLocked: !group.isLocked } },
  };
}

export function permanentlyDeleteGroup(
  plan: VolunteerPlan,
  layout: LayoutState,
  groupId: string,
): { plan: VolunteerPlan; layout: LayoutState } {
  const groupsById = { ...plan.groupsById };
  delete groupsById[groupId];
  return {
    plan: { ...plan, groupsById },
    layout: removeGroupFromLayout(layout, groupId),
  };
}

function makeUniqueId(baseId: string, groupsById: VolunteerPlan["groupsById"]): string {
  let id = baseId;
  let suffix = 2;
  while (groupsById[id]) {
    id = `${baseId}-${suffix}`;
    suffix += 1;
  }
  return id;
}
