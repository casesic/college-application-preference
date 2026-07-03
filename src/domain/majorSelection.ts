import { Major, VolunteerGroup, VolunteerPlan } from "./types";

export const MAX_SELECTED_MAJORS = 6;

export function normalizeMajorSelections(majors: Major[]): Major[] {
  const selectedRankById = new Map(
    [...majors]
      .map((major, index) => ({ major, index }))
      .filter(({ major }) => major.selected || isValidRank(major.rank))
      .sort((left, right) => compareMajorSelection(left.major, right.major, left.index, right.index))
      .slice(0, MAX_SELECTED_MAJORS)
      .map(({ major }, index) => [major.id, index + 1]),
  );
  return majors.map((major) => {
    const rank = selectedRankById.get(major.id);
    if (!rank) {
      return { ...major, selected: false, rank: null };
    }
    return { ...major, selected: true, rank };
  });
}

export function normalizeGroupMajorSelections(group: VolunteerGroup): VolunteerGroup {
  return { ...group, majors: normalizeMajorSelections(group.majors) };
}

export function normalizePlanMajorSelections(plan: VolunteerPlan): VolunteerPlan {
  const groupsById = Object.fromEntries(
    Object.entries(plan.groupsById).map(([id, group]) => [id, normalizeGroupMajorSelections(group)]),
  );
  return { ...plan, groupsById };
}

export function toggleMajorSelected(plan: VolunteerPlan, groupId: string, majorId: string): VolunteerPlan {
  const group = plan.groupsById[groupId];
  if (!group) {
    return plan;
  }
  const normalizedMajors = normalizeMajorSelections(group.majors);
  const target = normalizedMajors.find((major) => major.id === majorId);
  if (!target) {
    return plan;
  }
  if (!target.selected && getSelectedMajorsByRank({ ...group, majors: normalizedMajors }).length >= MAX_SELECTED_MAJORS) {
    return plan;
  }
  const nextMajors = normalizedMajors.map((major) => {
    if (major.id !== majorId) {
      return major;
    }
    return major.selected
      ? { ...major, selected: false, rank: null }
      : { ...major, selected: true, rank: getSelectedMajorsByRank({ ...group, majors: normalizedMajors }).length + 1 };
  });
  return updateGroupMajors(plan, groupId, normalizeMajorSelections(nextMajors));
}

export function assignMajorRank(
  plan: VolunteerPlan,
  groupId: string,
  majorId: string,
  rank: number,
): VolunteerPlan {
  const group = plan.groupsById[groupId];
  if (!group || rank < 1 || rank > MAX_SELECTED_MAJORS) {
    return plan;
  }
  const selected = getSelectedMajorsByRank(normalizeGroupMajorSelections(group));
  const target = group.majors.find((major) => major.id === majorId);
  if (!target) {
    return plan;
  }
  if (!target.selected && selected.length >= MAX_SELECTED_MAJORS) {
    return plan;
  }
  const withoutTarget = selected.filter((major) => major.id !== majorId).map((major) => major.id);
  const insertIndex = Math.min(rank - 1, withoutTarget.length);
  const nextOrder = [...withoutTarget.slice(0, insertIndex), majorId, ...withoutTarget.slice(insertIndex)];
  return reorderMajorRanks(plan, groupId, nextOrder);
}

export function reorderMajorRanks(plan: VolunteerPlan, groupId: string, majorIds: string[]): VolunteerPlan {
  const group = plan.groupsById[groupId];
  if (!group) {
    return plan;
  }
  const requested = majorIds.filter((id, index) => majorIds.indexOf(id) === index).slice(0, MAX_SELECTED_MAJORS);
  const rankById = new Map(requested.map((id, index) => [id, index + 1]));
  const nextMajors = group.majors.map((major) => {
    const rank = rankById.get(major.id);
    if (!rank) {
      return { ...major, selected: false, rank: null };
    }
    return { ...major, selected: true, rank };
  });
  return updateGroupMajors(plan, groupId, normalizeMajorSelections(nextMajors));
}

export function clearMajorSelection(plan: VolunteerPlan, groupId: string): VolunteerPlan {
  const group = plan.groupsById[groupId];
  if (!group) {
    return plan;
  }
  return updateGroupMajors(
    plan,
    groupId,
    group.majors.map((major) => ({ ...major, selected: false, rank: null })),
  );
}

export function getSelectedMajorIdsByRank(group: VolunteerGroup): string[] {
  return getSelectedMajorsByRank(group).map((major) => major.id);
}

export function setMajorSelectionOrder(
  plan: VolunteerPlan,
  groupId: string,
  majorIds: string[],
): VolunteerPlan {
  return reorderMajorRanks(plan, groupId, majorIds);
}

export function getSelectedMajorsByRank(group: VolunteerGroup): Major[] {
  return normalizeMajorSelections(group.majors)
    .filter((major) => major.selected)
    .sort((left, right) => (left.rank ?? MAX_SELECTED_MAJORS + 1) - (right.rank ?? MAX_SELECTED_MAJORS + 1));
}

export function mergeMajorSelections(existingMajors: Major[], incomingMajors: Major[]): Major[] {
  const existingByKey = new Map(existingMajors.map((major) => [majorSelectionKey(major), major]));
  return normalizeMajorSelections(
    incomingMajors.map((major) => {
      const existing = existingByKey.get(majorSelectionKey(major));
      return {
        ...major,
        selected: existing?.selected ?? major.selected,
        rank: existing?.rank ?? major.rank,
      };
    }),
  );
}

function updateGroupMajors(plan: VolunteerPlan, groupId: string, majors: Major[]): VolunteerPlan {
  const group = plan.groupsById[groupId];
  return {
    ...plan,
    groupsById: {
      ...plan.groupsById,
      [groupId]: { ...group, majors },
    },
  };
}

function compareMajorSelection(left: Major, right: Major, leftIndex: number, rightIndex: number): number {
  const leftRank = isValidRank(left.rank) ? left.rank : MAX_SELECTED_MAJORS + leftIndex + 1;
  const rightRank = isValidRank(right.rank) ? right.rank : MAX_SELECTED_MAJORS + rightIndex + 1;
  return leftRank - rightRank;
}

function isValidRank(rank: number | null): rank is number {
  return typeof rank === "number" && Number.isInteger(rank) && rank >= 1 && rank <= MAX_SELECTED_MAJORS;
}

function majorSelectionKey(major: Major): string {
  return [major.code, major.name, major.durationAndTuition].map((value) => (value ?? "").trim().toLowerCase()).join("|");
}
