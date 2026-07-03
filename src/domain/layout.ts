import { FORMAL_TIERS, LayoutState, TIERS, Tier } from "./types";

export function createEmptyLayout(): LayoutState {
  return {
    pending: [],
    rush: [],
    steady: [],
    safe: [],
    removed: [],
  };
}

export function cloneLayout(layout: LayoutState): LayoutState {
  return {
    pending: [...layout.pending],
    rush: [...layout.rush],
    steady: [...layout.steady],
    safe: [...layout.safe],
    removed: [...layout.removed],
  };
}

export function getAllIds(layout: LayoutState): string[] {
  return [...layout.pending, ...layout.rush, ...layout.steady, ...layout.safe, ...layout.removed];
}

export function getFormalIds(layout: LayoutState): string[] {
  return [...layout.rush, ...layout.steady, ...layout.safe];
}

export function getDisplayNumber(layout: LayoutState, groupId: string): number {
  return getFormalIds(layout).indexOf(groupId) + 1;
}

export function isFormalTier(tier: Tier): boolean {
  return FORMAL_TIERS.includes(tier as (typeof FORMAL_TIERS)[number]);
}

export function findGroupTier(layout: LayoutState, groupId: string): Tier | undefined {
  return TIERS.find((tier) => layout[tier].includes(groupId));
}

export function moveWithinTier(
  layout: LayoutState,
  tier: Tier,
  fromIndex: number,
  toIndex: number,
): LayoutState {
  const next = cloneLayout(layout);
  const ids = next[tier];
  if (
    fromIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex < 0 ||
    toIndex >= ids.length ||
    fromIndex === toIndex
  ) {
    return next;
  }
  const [moved] = ids.splice(fromIndex, 1);
  ids.splice(toIndex, 0, moved);
  return next;
}

export function moveGroupToTier(
  layout: LayoutState,
  groupId: string,
  targetTier: Tier,
  targetIndex = layout[targetTier].length,
): LayoutState {
  const sourceTier = findGroupTier(layout, groupId);
  if (!sourceTier) {
    return cloneLayout(layout);
  }

  const next = cloneLayout(layout);
  next[sourceTier].splice(next[sourceTier].indexOf(groupId), 1);
  const safeIndex = Math.max(0, Math.min(targetIndex, next[targetTier].length));
  next[targetTier].splice(safeIndex, 0, groupId);
  return next;
}

export function archiveGroup(layout: LayoutState, groupId: string): LayoutState {
  return moveGroupToTier(layout, groupId, "removed");
}

export function restoreGroup(layout: LayoutState, groupId: string): LayoutState {
  return moveGroupToTier(layout, groupId, "pending");
}

export function removeGroupFromLayout(layout: LayoutState, groupId: string): LayoutState {
  const next = cloneLayout(layout);
  TIERS.forEach((tier) => {
    next[tier] = next[tier].filter((id) => id !== groupId);
  });
  return next;
}

export function layoutsEqual(left: LayoutState, right: LayoutState): boolean {
  return TIERS.every(
    (tier) =>
      left[tier].length === right[tier].length &&
      left[tier].every((id, index) => id === right[tier][index]),
  );
}

export function validateLayout(layout: LayoutState, knownIds: string[]): boolean {
  const allLayoutIds = getAllIds(layout);
  const unique = new Set(allLayoutIds);
  return (
    allLayoutIds.length === knownIds.length &&
    unique.size === knownIds.length &&
    knownIds.every((id) => unique.has(id))
  );
}
