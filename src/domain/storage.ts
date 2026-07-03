import { LayoutState, TIERS, VolunteerPlan } from "./types";
import { createEmptyLayout, validateLayout } from "./layout";
import { normalizePlanMajorSelections } from "./majorSelection";

const STORAGE_PREFIX = "volunteer-sorter:";

export type PersistedState = {
  plan: VolunteerPlan;
  layout: LayoutState;
};

type StoredV1Layout = {
  version: 1;
  savedAt: string;
  layout: Partial<LayoutState>;
};

type StoredV2State = {
  version: 2;
  savedAt: string;
  fileName?: string;
  plan: VolunteerPlan;
  layout: LayoutState;
};

export type RecoverableDraft = {
  key: string;
  savedAt: string;
  fileName?: string;
  plan: VolunteerPlan;
  layout: LayoutState;
};

export async function createSourceHash(source: string): Promise<string> {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(source);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  return fallbackHash(source);
}

export function storageKeyForHash(hash: string): string {
  return `${STORAGE_PREFIX}${hash}`;
}

export function savePersistedState(key: string, plan: VolunteerPlan, layout: LayoutState, fileName?: string): void {
  const payload: StoredV2State = {
    version: 2,
    savedAt: new Date().toISOString(),
    fileName,
    plan,
    layout,
  };
  localStorage.setItem(key, JSON.stringify(payload));
}

export type DebouncedPersistedStateSaver = {
  schedule: (key: string, plan: VolunteerPlan, layout: LayoutState, fileName?: string) => void;
  flush: () => void;
  cancel: () => void;
};

export function createDebouncedPersistedStateSaver(delayMs = 350): DebouncedPersistedStateSaver {
  let pending: PersistedState & { key: string; fileName?: string } | undefined;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const cancelTimer = () => {
    if (timerId !== undefined) {
      clearTimeout(timerId);
      timerId = undefined;
    }
  };

  const flush = () => {
    cancelTimer();
    if (!pending) {
      return;
    }
    const current = pending;
    pending = undefined;
    try {
      savePersistedState(current.key, current.plan, current.layout, current.fileName);
    } catch {
      // localStorage can fail in private mode or quota pressure; UI state must remain authoritative.
    }
  };

  return {
    schedule(key, plan, layout, fileName) {
      pending = { key, plan, layout, fileName };
      cancelTimer();
      timerId = setTimeout(flush, delayMs);
    },
    flush,
    cancel() {
      cancelTimer();
      pending = undefined;
    },
  };
}

export function loadPersistedState(key: string, fallbackPlan: VolunteerPlan): PersistedState | undefined {
  const raw = localStorage.getItem(key);
  if (!raw) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<StoredV2State> | Partial<StoredV1Layout>;
    if (parsed.version === 2 && parsed.plan && isLayoutState(parsed.layout)) {
      const knownIds = Object.keys(parsed.plan.groupsById);
      if (!validateLayout(parsed.layout, knownIds)) {
        return undefined;
      }
      return { plan: normalizePlanMajorSelections(parsed.plan), layout: parsed.layout };
    }

    if (parsed.version === 1 && isV1Layout(parsed.layout)) {
      const migrated = createEmptyLayout();
      migrated.rush = [...(parsed.layout.rush ?? [])];
      migrated.steady = [...(parsed.layout.steady ?? [])];
      migrated.safe = [...(parsed.layout.safe ?? [])];
      const knownIds = Object.keys(fallbackPlan.groupsById);
      if (!validateLayout(migrated, knownIds)) {
        return undefined;
      }
      return { plan: normalizePlanMajorSelections(fallbackPlan), layout: migrated };
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export function findRecoverableDraft(): RecoverableDraft | undefined {
  const drafts: RecoverableDraft[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(STORAGE_PREFIX)) {
      continue;
    }
    const draft = readRecoverableDraft(key);
    if (draft) {
      drafts.push(draft);
    }
  }
  return drafts.sort((left, right) => right.savedAt.localeCompare(left.savedAt))[0];
}

export function readRecoverableDraft(key: string): RecoverableDraft | undefined {
  const raw = localStorage.getItem(key);
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredV2State>;
    if (parsed.version !== 2 || !parsed.savedAt || !parsed.plan || !isLayoutState(parsed.layout)) {
      return undefined;
    }
    const knownIds = Object.keys(parsed.plan.groupsById);
    if (!validateLayout(parsed.layout, knownIds)) {
      return undefined;
    }
    return {
      key,
      savedAt: parsed.savedAt,
      fileName: parsed.fileName,
      plan: normalizePlanMajorSelections(parsed.plan),
      layout: parsed.layout,
    };
  } catch {
    return undefined;
  }
}

export function clearSavedLayout(key: string): void {
  localStorage.removeItem(key);
}

function isLayoutState(value: unknown): value is LayoutState {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return TIERS.every(
    (tier) =>
      Array.isArray(candidate[tier]) &&
      candidate[tier].every((id) => typeof id === "string"),
  );
}

function isV1Layout(value: unknown): value is Partial<LayoutState> {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return ["rush", "steady", "safe"].every(
    (tier) =>
      Array.isArray(candidate[tier]) &&
      candidate[tier].every((id) => typeof id === "string"),
  );
}

function fallbackHash(source: string): string {
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
