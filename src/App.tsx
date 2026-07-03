import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as XLSX from "xlsx";
import { ChangeEvent, FormEvent, memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MajorTable } from "./components/MajorTable";
import { buildMajorDisplayRows } from "./domain/display";
import { buildVolunteerExcelRows } from "./domain/exportExcel";
import { archiveGroup, cloneLayout, createEmptyLayout, findGroupTier, getDisplayNumber, getFormalIds, moveGroupToTier, moveWithinTier, restoreGroup } from "./domain/layout";
import { exportVolunteerMarkdown, parseVolunteerMarkdown } from "./domain/markdown";
import {
  assignMajorRank,
  clearMajorSelection,
  getSelectedMajorIdsByRank,
  reorderMajorRanks,
  setMajorSelectionOrder,
  toggleMajorSelected,
} from "./domain/majorSelection";
import { addManualGroup, permanentlyDeleteGroup, toggleGroupLock, updateGroupMeta } from "./domain/plan";
import {
  ExcelMergeResult,
  QuarkExcelParseResult,
  createInitialExcelPlan,
  mergeQuarkExcelImport,
  parseQuarkExcel,
} from "./domain/quarkExcel";
import {
  clearSavedLayout,
  createDebouncedPersistedStateSaver,
  createSourceHash,
  findRecoverableDraft,
  RecoverableDraft,
  storageKeyForHash,
} from "./domain/storage";
import { LayoutState, TIER_LABELS, TIERS, Tier, VolunteerGroup, VolunteerPlan } from "./domain/types";

type Snapshot = {
  plan: VolunteerPlan;
  layout: LayoutState;
};

type SnapshotHistoryEntry = {
  kind: "snapshot";
  snapshot: Snapshot;
};

type MajorSelectionHistoryEntry = {
  kind: "major-selection";
  groupId: string;
  before: string[];
  after: string[];
};

type HistoryEntry = SnapshotHistoryEntry | MajorSelectionHistoryEntry;

type AppState = Snapshot & {
  active: boolean;
  initial: Snapshot;
  fileName: string;
  storageKey?: string;
  documentWarnings: string[];
  past: HistoryEntry[];
  future: HistoryEntry[];
};

type AppAction =
  | {
      type: "import";
      parsed: Snapshot;
      fileName: string;
      storageKey?: string;
      documentWarnings?: string[];
      restored?: Snapshot;
    }
  | { type: "commit"; plan?: VolunteerPlan; layout?: LayoutState }
  | { type: "welcome" }
  | { type: "TOGGLE_MAJOR_SELECTED"; groupId: string; majorId: string }
  | { type: "ASSIGN_MAJOR_RANK"; groupId: string; majorId: string; rank: number }
  | { type: "REORDER_MAJOR_RANKS"; groupId: string; majorIds: string[] }
  | { type: "CLEAR_MAJOR_SELECTION"; groupId: string }
  | { type: "MOVE_GROUP_TO_TIER"; groupId: string; tier: Exclude<Tier, "removed"> }
  | { type: "ARCHIVE_GROUP"; groupId: string }
  | { type: "RESTORE_GROUP"; groupId: string }
  | { type: "PERMANENTLY_DELETE_GROUP"; groupId: string }
  | { type: "TOGGLE_GROUP_LOCK"; groupId: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" };

// eslint-disable-next-line react-refresh/only-export-components
export function reducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "import": {
      const next = action.restored ?? action.parsed;
      return {
        ...next,
        active: true,
        initial: action.parsed,
        fileName: action.fileName,
        storageKey: action.storageKey,
        documentWarnings: action.documentWarnings ?? [],
        past: [],
        future: [],
      };
    }
    case "welcome":
      return {
        ...emptySnapshot,
        active: false,
        initial: emptySnapshot,
        fileName: "",
        storageKey: undefined,
        documentWarnings: [],
        past: [],
        future: [],
      };
    case "commit": {
      const nextPlan = action.plan ?? state.plan;
      const nextLayout = action.layout ?? state.layout;
      return commitState(state, nextPlan, nextLayout);
    }
    case "TOGGLE_MAJOR_SELECTED": {
      return commitMajorSelectionState(state, action.groupId, toggleMajorSelected(state.plan, action.groupId, action.majorId));
    }
    case "ASSIGN_MAJOR_RANK": {
      return commitMajorSelectionState(state, action.groupId, assignMajorRank(state.plan, action.groupId, action.majorId, action.rank));
    }
    case "REORDER_MAJOR_RANKS": {
      return commitMajorSelectionState(state, action.groupId, reorderMajorRanks(state.plan, action.groupId, action.majorIds));
    }
    case "CLEAR_MAJOR_SELECTION": {
      return commitMajorSelectionState(state, action.groupId, clearMajorSelection(state.plan, action.groupId));
    }
    case "MOVE_GROUP_TO_TIER": {
      const group = state.plan.groupsById[action.groupId];
      if (!group || group.isLocked) {
        return state;
      }
      return commitState(state, state.plan, moveGroupToTier(state.layout, action.groupId, action.tier));
    }
    case "ARCHIVE_GROUP": {
      const group = state.plan.groupsById[action.groupId];
      if (!group || group.isLocked) {
        return state;
      }
      return commitState(state, state.plan, archiveGroup(state.layout, action.groupId));
    }
    case "RESTORE_GROUP": {
      return commitState(state, state.plan, restoreGroup(state.layout, action.groupId));
    }
    case "PERMANENTLY_DELETE_GROUP": {
      const next = permanentlyDeleteGroup(state.plan, state.layout, action.groupId);
      return commitState(state, next.plan, next.layout);
    }
    case "TOGGLE_GROUP_LOCK": {
      return commitState(state, toggleGroupLock(state.plan, action.groupId), state.layout);
    }
    case "undo": {
      const entry = state.past.at(-1);
      if (!entry) {
        return state;
      }
      if (entry.kind === "major-selection") {
        return {
          ...state,
          plan: setMajorSelectionOrder(state.plan, entry.groupId, entry.before),
          past: state.past.slice(0, -1),
          future: [entry, ...state.future],
        };
      }
      return {
        ...state,
        plan: entry.snapshot.plan,
        layout: entry.snapshot.layout,
        past: state.past.slice(0, -1),
        future: [{ kind: "snapshot", snapshot: { plan: state.plan, layout: cloneLayout(state.layout) } }, ...state.future],
      };
    }
    case "redo": {
      const entry = state.future[0];
      if (!entry) {
        return state;
      }
      if (entry.kind === "major-selection") {
        return {
          ...state,
          plan: setMajorSelectionOrder(state.plan, entry.groupId, entry.after),
          past: [...state.past, entry],
          future: state.future.slice(1),
        };
      }
      return {
        ...state,
        plan: entry.snapshot.plan,
        layout: entry.snapshot.layout,
        past: [...state.past, { kind: "snapshot", snapshot: { plan: state.plan, layout: cloneLayout(state.layout) } }],
        future: state.future.slice(1),
      };
    }
    case "reset":
      return {
        ...state,
        plan: state.initial.plan,
        layout: cloneLayout(state.initial.layout),
        past: [],
        future: [],
      };
  }
}

function commitState(state: AppState, nextPlan: VolunteerPlan, nextLayout: LayoutState): AppState {
  if (nextPlan === state.plan && nextLayout === state.layout) {
    return state;
  }
  return {
    ...state,
    plan: nextPlan,
    layout: nextLayout,
    past: [...state.past, { kind: "snapshot", snapshot: { plan: state.plan, layout: cloneLayout(state.layout) } }],
    future: [],
  };
}

function commitMajorSelectionState(state: AppState, groupId: string, nextPlan: VolunteerPlan): AppState {
  if (nextPlan === state.plan) {
    return state;
  }
  const previousGroup = state.plan.groupsById[groupId];
  const nextGroup = nextPlan.groupsById[groupId];
  if (!previousGroup || !nextGroup) {
    return state;
  }
  const before = getSelectedMajorIdsByRank(previousGroup);
  const after = getSelectedMajorIdsByRank(nextGroup);
  if (sameStringList(before, after)) {
    return state;
  }
  return {
    ...state,
    plan: nextPlan,
    past: [...state.past, { kind: "major-selection", groupId, before, after }],
    future: [],
  };
}

function sameStringList(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

const emptySnapshot: Snapshot = { plan: { preambleMarkdown: "", groupsById: {} }, layout: createEmptyLayout() };
const initialSnapshot: Snapshot = emptySnapshot;
const initialState: AppState = {
  ...initialSnapshot,
  active: false,
  initial: initialSnapshot,
  fileName: "",
  documentWarnings: [],
  past: [],
  future: [],
};

type ManualFormState = {
  schoolName: string;
  schoolCode: string;
  groupCode: string;
  tier: Exclude<Tier, "removed">;
  selectionRequirement: string;
  pageStatus: string;
  userNote: string;
};

type EditFormState = ManualFormState & { groupId: string };

type PendingExcelImport = {
  fileName: string;
  parseResult: QuarkExcelParseResult;
  mergeResult: ExcelMergeResult;
  mode: "append" | "replace";
};

type PendingReplaceImport = {
  kind: "markdown" | "excel";
  file: File;
};

const emptyManualForm: ManualFormState = {
  schoolName: "",
  schoolCode: "",
  groupCode: "",
  tier: "pending",
  selectionRequirement: "",
  pageStatus: "",
  userNote: "",
};

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const persistedSaverRef = useRef(createDebouncedPersistedStateSaver(350));
  const [activeHighlight, setActiveHighlight] = useState<string>();
  const [statusMessage, setStatusMessage] = useState("已载入默认志愿表");
  const [manualForm, setManualForm] = useState<ManualFormState | undefined>();
  const [editForm, setEditForm] = useState<EditFormState | undefined>();
  const [pendingExcel, setPendingExcel] = useState<PendingExcelImport | undefined>();
  const [pendingReplace, setPendingReplace] = useState<PendingReplaceImport | undefined>();
  const [recoverableDraft, setRecoverableDraft] = useState<RecoverableDraft | undefined>();
  const [showAppendDialog, setShowAppendDialog] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const formalIds = useMemo(() => (state.active ? getFormalIds(state.layout) : []), [state.active, state.layout]);

  useEffect(() => {
    setRecoverableDraft(findRecoverableDraft());
  }, []);

  useEffect(() => {
    if (state.active && state.storageKey) {
      persistedSaverRef.current.schedule(state.storageKey, state.plan, state.layout, state.fileName);
    }
  }, [state.active, state.fileName, state.layout, state.plan, state.storageKey]);

  useEffect(() => {
    const flush = () => persistedSaverRef.current.flush();
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (key === "z" && event.shiftKey) {
        event.preventDefault();
        dispatch({ type: "redo" });
      } else if (key === "z") {
        event.preventDefault();
        dispatch({ type: "undo" });
      } else if (key === "y") {
        event.preventDefault();
        dispatch({ type: "redo" });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const commit = (snapshot: Snapshot) => dispatch({ type: "commit", ...snapshot });
  const toggleSelectedMajor = useCallback((groupId: string, majorId: string) => {
    dispatch({ type: "TOGGLE_MAJOR_SELECTED", groupId, majorId });
  }, []);
  const moveMajorRank = useCallback((groupId: string, majorId: string, rank: number) => {
    dispatch({ type: "ASSIGN_MAJOR_RANK", groupId, majorId, rank });
  }, []);
  const clearGroupMajorSelection = useCallback((groupId: string) => {
    dispatch({ type: "CLEAR_MAJOR_SELECTION", groupId });
  }, []);
  const moveToTier = useCallback((groupId: string, tier: Exclude<Tier, "removed">) => {
    dispatch({ type: "MOVE_GROUP_TO_TIER", groupId, tier });
  }, []);
  const archive = useCallback((groupId: string) => {
    dispatch({ type: "ARCHIVE_GROUP", groupId });
  }, []);
  const restore = useCallback((groupId: string) => {
    dispatch({ type: "RESTORE_GROUP", groupId });
  }, []);
  const permanentDelete = useCallback((groupId: string) => {
    if (!window.confirm("永久删除后只可在刷新前通过撤销恢复，确认删除？")) {
      return;
    }
    dispatch({ type: "PERMANENTLY_DELETE_GROUP", groupId });
  }, []);
  const toggleLock = useCallback((groupId: string) => {
    dispatch({ type: "TOGGLE_GROUP_LOCK", groupId });
  }, []);
  const continueDraft = useCallback(() => {
    if (!recoverableDraft) {
      return;
    }
    dispatch({
      type: "import",
      parsed: { plan: recoverableDraft.plan, layout: recoverableDraft.layout },
      fileName: recoverableDraft.fileName ?? "本地草稿",
      storageKey: recoverableDraft.key,
      documentWarnings: [],
    });
    setStatusMessage("已继续本地草稿");
  }, [recoverableDraft]);
  const deleteDraft = useCallback(() => {
    if (!recoverableDraft || !window.confirm("删除浏览器中的本地草稿？此操作不会影响 docs 原始文件。")) {
      return;
    }
    clearSavedLayout(recoverableDraft.key);
    setRecoverableDraft(findRecoverableDraft());
    setStatusMessage("已删除本地草稿");
  }, [recoverableDraft]);
  const createBlankPlan = useCallback(async () => {
    const key = storageKeyForHash(await createSourceHash(`blank:${Date.now()}`));
    const blankSnapshot: Snapshot = { plan: { preambleMarkdown: "# 高考志愿表", groupsById: {} }, layout: createEmptyLayout() };
    dispatch({
      type: "import",
      parsed: blankSnapshot,
      fileName: "空白志愿表",
      storageKey: key,
      documentWarnings: [],
    });
    setStatusMessage("已新建空白志愿表");
  }, []);

  const handleMarkdownImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    queueReplaceImport({ kind: "markdown", file });
  };

  const handleExcelImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    queueReplaceImport({ kind: "excel", file });
  };

  const queueReplaceImport = (request: PendingReplaceImport) => {
    if (state.active && Object.keys(state.plan.groupsById).length > 0) {
      setPendingReplace(request);
      return;
    }
    void performReplaceImport(request, false);
  };

  const performReplaceImport = async (request: PendingReplaceImport, exportFirst: boolean) => {
    if (exportFirst) {
      downloadMarkdown(exportVolunteerMarkdown(state.plan, state.layout));
    }
    if (request.kind === "markdown") {
      await replaceWithMarkdown(request.file);
    } else {
      await replaceWithExcel(request.file);
    }
    setPendingReplace(undefined);
  };

  const replaceWithMarkdown = async (file: File) => {
    const markdown = await readFileText(file);
    const parsed = parseVolunteerMarkdown(markdown);
    const key = storageKeyForHash(await createSourceHash(markdown));
    dispatch({
      type: "import",
      parsed: { plan: parsed.plan, layout: parsed.layout },
      fileName: file.name,
      storageKey: key,
      documentWarnings: parsed.warnings,
    });
    setStatusMessage(`已替换为 Markdown：${Object.keys(parsed.plan.groupsById).length} 个专业组`);
  };

  const replaceWithExcel = async (file: File) => {
    const parseResult = parseQuarkExcel(await readFileArrayBuffer(file));
    const result = createInitialExcelPlan(parseResult.groups);
    const key = storageKeyForHash(await createSourceHash(JSON.stringify(parseResult.groups)));
    dispatch({
      type: "import",
      parsed: { plan: result.plan, layout: result.layout },
      fileName: file.name,
      storageKey: key,
      documentWarnings: parseResult.warnings,
    });
    setStatusMessage(`已替换为夸克 Excel：${result.preview.totalGroups} 个专业组，全部进入待整理`);
  };

  const confirmExcelImport = async () => {
    if (!pendingExcel) {
      return;
    }
    if (pendingExcel.mode === "replace") {
      dispatch({
        type: "import",
        parsed: { plan: pendingExcel.mergeResult.plan, layout: pendingExcel.mergeResult.layout },
        fileName: pendingExcel.fileName,
        documentWarnings: pendingExcel.parseResult.warnings,
      });
    } else {
      commit({ plan: pendingExcel.mergeResult.plan, layout: pendingExcel.mergeResult.layout });
    }
    setStatusMessage(
      `已追加志愿：新增 ${pendingExcel.mergeResult.preview.newGroups} 个，更新 ${pendingExcel.mergeResult.preview.existingGroups} 个`,
    );
    setPendingExcel(undefined);
    setShowAppendDialog(false);
  };

  const handleAppendMarkdown = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    const markdown = await readFileText(file);
    const parsed = parseVolunteerMarkdown(markdown);
    const mergeResult = mergeQuarkExcelImport(state.plan, state.layout, Object.values(parsed.plan.groupsById));
    setPendingExcel({
      fileName: file.name,
      parseResult: {
        groups: Object.values(parsed.plan.groupsById),
        headers: [],
        sheetName: "Markdown",
        totalMajorRows: Object.values(parsed.plan.groupsById).reduce((sum, group) => sum + group.majors.length, 0),
        warnings: parsed.warnings,
      },
      mergeResult,
      mode: "append",
    });
  };

  const handleAppendExcel = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    const parseResult = parseQuarkExcel(await readFileArrayBuffer(file));
    const mergeResult = mergeQuarkExcelImport(state.plan, state.layout, parseResult.groups);
    setPendingExcel({ fileName: file.name, parseResult, mergeResult, mode: "append" });
  };

  const handleExport = () => {
    const pendingCount = state.layout.pending.length;
    const removedCount = state.layout.removed.length;
    if (
      (pendingCount > 0 || removedCount > 0) &&
      !window.confirm(`待整理 ${pendingCount} 条、已移除 ${removedCount} 条不会写入正式志愿表。是否继续导出？`)
    ) {
      return;
    }
    const markdown = exportVolunteerMarkdown(state.plan, state.layout);
    downloadMarkdown(markdown);
    setStatusMessage("已生成当前排序 Markdown");
  };

  const handleExportExcel = () => {
    const pendingCount = state.layout.pending.length;
    const removedCount = state.layout.removed.length;
    if (
      (pendingCount > 0 || removedCount > 0) &&
      !window.confirm(`待整理 ${pendingCount} 条、已移除 ${removedCount} 条不会写入正式志愿表。是否继续导出？`)
    ) {
      return;
    }
    downloadExcel(buildVolunteerExcelRows(state.plan, state.layout));
    setStatusMessage("已生成当前排序 Excel");
  };

  const moveOneStep = (groupId: string, direction: -1 | 1) => {
    const group = state.plan.groupsById[groupId];
    const tier = findGroupTier(state.layout, groupId);
    if (!group || group.isLocked || !tier || tier === "removed") {
      return;
    }
    const currentIndex = state.layout[tier].indexOf(groupId);
    commit({ plan: state.plan, layout: moveWithinTier(state.layout, tier, currentIndex, currentIndex + direction) });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const activeId = String(event.active.id);
    const overId = event.over ? String(event.over.id) : undefined;
    const activeGroup = state.plan.groupsById[activeId];
    if (!overId || activeId === overId || !activeGroup || activeGroup.isLocked) {
      return;
    }
    const sourceTier = findGroupTier(state.layout, activeId);
    const targetTier = parseTierDropId(overId) ?? findGroupTier(state.layout, overId);
    if (!sourceTier || !targetTier || targetTier === "removed") {
      return;
    }
    if (parseTierDropId(overId)) {
      commit({ plan: state.plan, layout: moveGroupToTier(state.layout, activeId, targetTier) });
      return;
    }
    const targetIndex = state.layout[targetTier].indexOf(overId);
    const nextLayout =
      sourceTier === targetTier
        ? moveWithinTier(state.layout, sourceTier, state.layout[sourceTier].indexOf(activeId), targetIndex)
        : moveGroupToTier(state.layout, activeId, targetTier, targetIndex);
    commit({ plan: state.plan, layout: nextLayout });
  };

  const submitManual = (event: FormEvent) => {
    event.preventDefault();
    if (!manualForm?.schoolName.trim() || !manualForm.groupCode.trim()) {
      return;
    }
    const result = addManualGroup(state.plan, state.layout, {
      ...manualForm,
      schoolName: manualForm.schoolName.trim(),
      schoolCode: manualForm.schoolCode.trim() || undefined,
      groupCode: manualForm.groupCode.trim(),
      selectionRequirement: manualForm.selectionRequirement.trim() || undefined,
      pageStatus: manualForm.pageStatus.trim() || undefined,
      userNote: manualForm.userNote.trim() || undefined,
    });
    commit(result);
    setManualForm(undefined);
    setStatusMessage("已新增一个专业组");
  };

  const submitEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!editForm?.schoolName.trim() || !editForm.groupCode.trim()) {
      return;
    }
    commit({
      plan: updateGroupMeta(state.plan, editForm.groupId, {
        schoolName: editForm.schoolName.trim(),
        schoolCode: editForm.schoolCode.trim() || undefined,
        groupCode: editForm.groupCode.trim(),
        selectionRequirement: editForm.selectionRequirement.trim() || undefined,
        pageStatus: editForm.pageStatus.trim() || undefined,
        userNote: editForm.userNote.trim() || undefined,
      }),
      layout: state.layout,
    });
    setEditForm(undefined);
  };

  const resetToImported = () => {
    if (
      window.confirm(
        "还原到本次导入时的状态？\n\n将撤销本次导入后进行的排序、追加、分区调整、手工新增和备注修改。",
      )
    ) {
      dispatch({ type: "reset" });
      setStatusMessage("已还原到本次导入时的状态");
    }
  };

  const openEdit = useCallback((group: VolunteerGroup) => {
    setEditForm({
      groupId: group.id,
      schoolName: group.schoolName,
      schoolCode: group.schoolCode ?? "",
      groupCode: group.groupCode ?? "",
      tier: findGroupTier(state.layout, group.id) === "removed" ? "pending" : (findGroupTier(state.layout, group.id) as Exclude<Tier, "removed">) ?? "pending",
      selectionRequirement: group.selectionRequirement ?? "",
      pageStatus: group.pageStatus ?? "",
      userNote: group.userNote ?? "",
    });
  }, [state.layout]);

  const scrollToGroup = (groupId: string) => {
    document.getElementById(`group-${groupId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveHighlight(groupId);
    window.setTimeout(() => setActiveHighlight(undefined), 1400);
  };

  if (!state.active) {
    return (
      <WelcomePage
        recoverableDraft={recoverableDraft}
        statusMessage={statusMessage}
        onMarkdownImport={handleMarkdownImport}
        onExcelImport={handleExcelImport}
        onCreateBlank={() => void createBlankPlan()}
        onContinueDraft={continueDraft}
        onDeleteDraft={deleteDraft}
      />
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Toolbar
          fileName={state.fileName}
          statusMessage={statusMessage}
          onMarkdownImport={handleMarkdownImport}
          onExcelImport={handleExcelImport}
          onAppend={() => setShowAppendDialog(true)}
          onExport={handleExport}
          onExportExcel={handleExportExcel}
          onReset={resetToImported}
          onClearStorage={() => {
            if (state.storageKey) {
              persistedSaverRef.current.cancel();
              clearSavedLayout(state.storageKey);
              dispatch({ type: "welcome" });
              setRecoverableDraft(findRecoverableDraft());
              setStatusMessage("已清除当前本地草稿");
            }
          }}
          onAddManual={() => setManualForm(emptyManualForm)}
        />
        {state.documentWarnings.length > 0 && <div className="document-warning">{state.documentWarnings.join("；")}</div>}
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleDragEnd}>
          <div className="tier-list" aria-label="志愿目录">
            {TIERS.map((tier) => (
              <DirectoryTier
                key={tier}
                tier={tier}
                ids={state.layout[tier]}
                plan={state.plan}
                layout={state.layout}
                onSelect={scrollToGroup}
                onMove={moveOneStep}
              />
            ))}
          </div>
        </DndContext>
      </aside>

      <main className="content">
        <header className="content-header">
          <div>
            <p className="eyebrow">一个专业组 = 一条志愿</p>
            <h1>高考志愿表</h1>
          </div>
          <div className="summary" aria-label="志愿组统计">
            <span>正式 {formalIds.length}</span>
            <span>待整理 {state.layout.pending.length}</span>
            <span>冲刺 {state.layout.rush.length}</span>
            <span>稳妥 {state.layout.steady.length}</span>
            <span>保底 {state.layout.safe.length}</span>
            <span>已移除 {state.layout.removed.length}</span>
          </div>
        </header>

        {(["pending", "rush", "steady", "safe"] as Tier[]).map((tier) => (
          <PreviewTier
            key={tier}
            tier={tier}
            ids={state.layout[tier]}
            plan={state.plan}
            layout={state.layout}
            activeHighlight={activeHighlight}
            onArchive={archive}
            onRestore={restore}
            onPermanentDelete={permanentDelete}
            onMoveToTier={moveToTier}
            onEdit={openEdit}
            onToggleLock={toggleLock}
            onToggleMajorSelected={toggleSelectedMajor}
            onMoveMajorRank={moveMajorRank}
            onClearMajorSelection={clearGroupMajorSelection}
          />
        ))}

        <section className="preview-tier">
          <button type="button" onClick={() => setShowRemoved((value) => !value)}>
            {showRemoved ? "收起已移除" : `展开已移除（${state.layout.removed.length}）`}
          </button>
          {showRemoved && (
            <PreviewTier
              tier="removed"
              ids={state.layout.removed}
              plan={state.plan}
              layout={state.layout}
              activeHighlight={activeHighlight}
              onArchive={archive}
              onRestore={restore}
              onPermanentDelete={permanentDelete}
              onMoveToTier={moveToTier}
              onEdit={openEdit}
              onToggleLock={toggleLock}
              onToggleMajorSelected={toggleSelectedMajor}
              onMoveMajorRank={moveMajorRank}
              onClearMajorSelection={clearGroupMajorSelection}
            />
          )}
        </section>
      </main>

      {manualForm && (
        <GroupForm
          title="新增专业组"
          form={manualForm}
          onChange={setManualForm}
          onSubmit={submitManual}
          onCancel={() => setManualForm(undefined)}
        />
      )}
      {editForm && (
        <GroupForm
          title="编辑基本信息"
          form={editForm}
          onChange={(form) => setEditForm({ ...editForm, ...form })}
          onSubmit={submitEdit}
          onCancel={() => setEditForm(undefined)}
          hideTier
        />
      )}
      {pendingReplace && (
        <ReplaceConfirmModal
          onCancel={() => setPendingReplace(undefined)}
          onDirectReplace={() => void performReplaceImport(pendingReplace, false)}
          onExportAndReplace={() => void performReplaceImport(pendingReplace, true)}
        />
      )}
      {showAppendDialog && (
        <AppendDialog
          onCancel={() => setShowAppendDialog(false)}
          onAppendMarkdown={handleAppendMarkdown}
          onAppendExcel={handleAppendExcel}
        />
      )}
      {pendingExcel && <ExcelPreviewModal pending={pendingExcel} onCancel={() => setPendingExcel(undefined)} onConfirm={confirmExcelImport} />}
    </div>
  );
}

type ToolbarProps = {
  fileName: string;
  statusMessage: string;
  onMarkdownImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onExcelImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onAppend: () => void;
  onExport: () => void;
  onExportExcel: () => void;
  onReset: () => void;
  onClearStorage: () => void;
  onAddManual: () => void;
};

function Toolbar(props: ToolbarProps) {
  return (
    <section className="toolbar" aria-label="工具栏">
      <div>
        <p className="eyebrow">本地文档</p>
        <h2>{props.fileName}</h2>
      </div>
      <label className="button primary">
        导入 Markdown
        <input type="file" accept=".md,text/markdown,text/plain" onChange={props.onMarkdownImport} />
      </label>
      <label className="button">
        导入夸克 Excel
        <input type="file" accept=".xlsx,.xls" onChange={props.onExcelImport} />
      </label>
      <button type="button" onClick={props.onAppend}>
        追加志愿
      </button>
      <button type="button" onClick={props.onAddManual}>
        新增专业组
      </button>
      <button type="button" onClick={props.onExport}>
        导出当前 Markdown
      </button>
      <button type="button" onClick={props.onExportExcel}>
        导出当前 Excel
      </button>
      <div className="button-row">
        <button type="button" onClick={props.onReset}>
          还原本次导入
        </button>
        <button type="button" onClick={props.onClearStorage}>
          清除本地记录
        </button>
      </div>
      <p className="shortcut-line">快捷键：Ctrl+Z 撤销；Ctrl+Y / Ctrl+Shift+Z 重做</p>
      <p className="status-line">{props.statusMessage}</p>
    </section>
  );
}

type WelcomePageProps = {
  recoverableDraft?: RecoverableDraft;
  statusMessage: string;
  onMarkdownImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onExcelImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onCreateBlank: () => void;
  onContinueDraft: () => void;
  onDeleteDraft: () => void;
};

function WelcomePage({
  recoverableDraft,
  statusMessage,
  onMarkdownImport,
  onExcelImport,
  onCreateBlank,
  onContinueDraft,
  onDeleteDraft,
}: WelcomePageProps) {
  return (
    <main className="welcome-shell">
      <section className="welcome-panel" aria-label="启动页">
        <p className="eyebrow">本地优先</p>
        <h1>高考志愿排序器</h1>
        <p className="welcome-lead">一个院校专业组是一条志愿。请从本地导入 Markdown 或夸克 Excel 开始整理。</p>
        <div className="welcome-actions">
          <label className="button primary">
            导入 Markdown
            <input type="file" accept=".md,text/markdown,text/plain" onChange={onMarkdownImport} />
          </label>
          <label className="button">
            导入夸克 Excel
            <input type="file" accept=".xlsx,.xls" onChange={onExcelImport} />
          </label>
          <button type="button" onClick={onCreateBlank}>
            新建空白志愿表
          </button>
        </div>
        {recoverableDraft && (
          <section className="draft-panel" aria-label="检测到本地草稿">
            <div>
              <h2>检测到本地草稿</h2>
              <p>发现此前在此浏览器中保存的志愿表。不会自动加载，需由你确认后继续。</p>
              <small>
                {recoverableDraft.fileName ?? "本地草稿"} · {new Date(recoverableDraft.savedAt).toLocaleString()}
              </small>
            </div>
            <div className="draft-actions">
              <button type="button" className="primary" onClick={onContinueDraft}>
                继续本地草稿
              </button>
              <button type="button" onClick={onDeleteDraft}>
                删除本地草稿
              </button>
            </div>
          </section>
        )}
        <p className="status-line">{statusMessage}</p>
      </section>
    </main>
  );
}

type DirectoryTierProps = {
  tier: Tier;
  ids: string[];
  plan: VolunteerPlan;
  layout: LayoutState;
  onSelect: (groupId: string) => void;
  onMove: (groupId: string, direction: -1 | 1) => void;
};

function DirectoryTier({ tier, ids, plan, layout, onSelect, onMove }: DirectoryTierProps) {
  const { setNodeRef, isOver } = useDroppable({ id: tierDropId(tier), disabled: tier === "removed" });
  return (
    <section className={`directory-tier ${tier} ${isOver ? "over" : ""}`} ref={setNodeRef}>
      <div className="tier-heading">
        <h3>{TIER_LABELS[tier]}</h3>
        <span>{ids.length}</span>
      </div>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div className="sortable-stack">
          {ids.map((id) => (
            <DirectoryItem
              key={id}
              id={id}
              group={plan.groupsById[id]}
              tier={tier}
              number={getDisplayNumber(layout, id)}
              canMoveUp={ids.indexOf(id) > 0}
              canMoveDown={ids.indexOf(id) < ids.length - 1}
              onSelect={onSelect}
              onMove={onMove}
            />
          ))}
        </div>
      </SortableContext>
    </section>
  );
}

type DirectoryItemProps = {
  id: string;
  group: VolunteerGroup;
  tier: Tier;
  number: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onSelect: (groupId: string) => void;
  onMove: (groupId: string, direction: -1 | 1) => void;
};

function DirectoryItem({ id, group, tier, number, canMoveUp, canMoveDown, onSelect, onMove }: DirectoryItemProps) {
  const disabled = group.isLocked || tier === "removed";
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const display = tier === "pending" ? "待" : tier === "removed" ? "移除" : String(number);
  return (
    <article className={`directory-item ${isDragging ? "dragging" : ""} ${group.isLocked ? "locked" : ""}`} ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
      <button type="button" className="item-main" onClick={() => onSelect(id)}>
        <span className="item-number">{display}</span>
        <span>
          <strong>{group.schoolName}</strong>
          <small>
            {group.groupCode ? `专业组 ${group.groupCode}` : "部分解析"} · {group.majors.length} 个专业 · {group.pageStatus ?? sourceLabel(group)}
            {group.isLocked ? " · 已锁定" : ""}
          </small>
        </span>
      </button>
      <div className="item-actions">
        <button type="button" onClick={() => onMove(id, -1)} disabled={!canMoveUp || disabled} title="上移">
          ↑
        </button>
        <button type="button" onClick={() => onMove(id, 1)} disabled={!canMoveDown || disabled} title="下移">
          ↓
        </button>
        <button type="button" className="drag-handle" disabled={disabled} title="拖拽" {...attributes} {...listeners}>
          ↕
        </button>
      </div>
    </article>
  );
}

type PreviewTierProps = {
  tier: Tier;
  ids: string[];
  plan: VolunteerPlan;
  layout: LayoutState;
  activeHighlight?: string;
  onArchive: (groupId: string) => void;
  onRestore: (groupId: string) => void;
  onPermanentDelete: (groupId: string) => void;
  onMoveToTier: (groupId: string, tier: Exclude<Tier, "removed">) => void;
  onEdit: (group: VolunteerGroup) => void;
  onToggleLock: (groupId: string) => void;
  onToggleMajorSelected: (groupId: string, majorId: string) => void;
  onMoveMajorRank: (groupId: string, majorId: string, rank: number) => void;
  onClearMajorSelection: (groupId: string) => void;
};

function PreviewTier(props: PreviewTierProps) {
  return (
    <section className="preview-tier" aria-labelledby={`heading-${props.tier}`}>
      <h2 id={`heading-${props.tier}`}>{TIER_LABELS[props.tier]}</h2>
      <div className="preview-stack">
        {props.ids.map((id) => {
          const group = props.plan.groupsById[id];
          return (
            <VolunteerGroupCard
              key={id}
              group={group}
              tier={props.tier}
              displayNumber={props.tier === "pending" ? "待" : props.tier === "removed" ? "移除" : getDisplayNumber(props.layout, id)}
              isHighlighted={props.activeHighlight === id}
              onArchive={props.onArchive}
              onRestore={props.onRestore}
              onPermanentDelete={props.onPermanentDelete}
              onMoveToTier={props.onMoveToTier}
              onEdit={props.onEdit}
              onToggleLock={props.onToggleLock}
              onToggleMajorSelected={props.onToggleMajorSelected}
              onMoveMajorRank={props.onMoveMajorRank}
              onClearMajorSelection={props.onClearMajorSelection}
            />
          );
        })}
      </div>
    </section>
  );
}

type VolunteerGroupCardProps = {
  group: VolunteerGroup;
  tier: Tier;
  displayNumber: string | number;
  isHighlighted: boolean;
  onArchive: (groupId: string) => void;
  onRestore: (groupId: string) => void;
  onPermanentDelete: (groupId: string) => void;
  onMoveToTier: (groupId: string, tier: Exclude<Tier, "removed">) => void;
  onEdit: (group: VolunteerGroup) => void;
  onToggleLock: (groupId: string) => void;
  onToggleMajorSelected: (groupId: string, majorId: string) => void;
  onMoveMajorRank: (groupId: string, majorId: string, rank: number) => void;
  onClearMajorSelection: (groupId: string) => void;
  onRender?: (groupId: string) => void;
};

export const VolunteerGroupCard = memo(function VolunteerGroupCard({
  group,
  tier,
  displayNumber,
  isHighlighted,
  onArchive,
  onRestore,
  onPermanentDelete,
  onMoveToTier,
  onEdit,
  onToggleLock,
  onToggleMajorSelected,
  onMoveMajorRank,
  onClearMajorSelection,
  onRender,
}: VolunteerGroupCardProps) {
  onRender?.(group.id);
  const disabled = group.isLocked || tier === "removed";
  const handleToggleSelected = useCallback(
    (majorId: string) => onToggleMajorSelected(group.id, majorId),
    [group.id, onToggleMajorSelected],
  );
  const handleMoveRank = useCallback(
    (majorId: string, direction: -1 | 1) => {
      const major = group.majors.find((item) => item.id === majorId);
      if (major?.rank) {
        onMoveMajorRank(group.id, majorId, major.rank + direction);
      }
    },
    [group.id, group.majors, onMoveMajorRank],
  );
  const handleClearSelection = useCallback(
    () => onClearMajorSelection(group.id),
    [group.id, onClearMajorSelection],
  );

  return (
    <article id={`group-${group.id}`} className={`preview-card ${isHighlighted ? "highlight" : ""}`}>
      <header className="card-header">
        <span className="card-number">{displayNumber}</span>
        <div>
          <h3>
            {group.schoolName}
            {group.groupCode ? `｜专业组 ${group.groupCode}` : ""}
            {group.pageStatus ? `｜${group.pageStatus}` : ""}
            <span className="source-badge">{sourceLabel(group)}</span>
          </h3>
          <p className="group-meta">
            院校代码：{group.schoolCode ?? "无"} · 选科要求：{group.selectionRequirement ?? "无"} ·
            组内专业：{group.majors.length} 个 · 用户备注：{group.userNote ?? "无"}
            {group.isLocked ? " · 已锁定" : ""}
          </p>
        </div>
      </header>
      <div className="card-actions">
        {tier === "pending" && (
          <>
            <button type="button" onClick={() => onMoveToTier(group.id, "rush")} disabled={group.isLocked}>
              移入冲
            </button>
            <button type="button" onClick={() => onMoveToTier(group.id, "steady")} disabled={group.isLocked}>
              移入稳
            </button>
            <button type="button" onClick={() => onMoveToTier(group.id, "safe")} disabled={group.isLocked}>
              移入保
            </button>
          </>
        )}
        {tier !== "removed" ? (
          <button type="button" onClick={() => onArchive(group.id)} disabled={group.isLocked}>
            移出志愿表
          </button>
        ) : (
          <>
            <button type="button" onClick={() => onRestore(group.id)}>
              恢复到待整理
            </button>
            <button type="button" onClick={() => onPermanentDelete(group.id)}>
              永久删除
            </button>
          </>
        )}
        <button type="button" onClick={() => onEdit(group)}>
          编辑基本信息
        </button>
        <button type="button" onClick={() => onToggleLock(group.id)}>
          {group.isLocked ? "解锁" : "锁定"}
        </button>
      </div>
      {group.userNote && <div className="group-note">备注：{group.userNote}</div>}
      {group.warnings.length > 0 && <div className="group-warnings">{group.warnings.join("；")}</div>}
      <GroupBody
        group={group}
        disabled={disabled}
        onToggleSelected={handleToggleSelected}
        onMoveRank={handleMoveRank}
        onClearSelection={handleClearSelection}
      />
      <details className="source-details">
        <summary>来源信息</summary>
        <p>
          来源：{sourceLabel(group)}；来源志愿序号：{group.sourceOrder ?? "无"}；原始行数：
          {group.rawSourceRows?.length ?? "无"}
        </p>
      </details>
    </article>
  );
});

const GroupBody = memo(function GroupBody({
  group,
  disabled,
  onToggleSelected,
  onMoveRank,
  onClearSelection,
}: {
  group: VolunteerGroup;
  disabled?: boolean;
  onToggleSelected: (majorId: string) => void;
  onMoveRank: (majorId: string, direction: -1 | 1) => void;
  onClearSelection: () => void;
}) {
  const displayRows = useMemo(() => buildMajorDisplayRows(group), [group]);
  if (displayRows.length > 0) {
    return (
      <MajorTable
        rows={displayRows}
        disabled={disabled}
        onToggleSelected={onToggleSelected}
        onMoveRank={onMoveRank}
        onClearSelection={onClearSelection}
      />
    );
  }
  if (group.source === "manual") {
    return <div className="empty-major">暂无专业明细（手工新增）</div>;
  }
  if (group.source === "markdown" && group.rawBodyMarkdown?.trim()) {
    return (
      <div className="markdown-body fallback-markdown">
        <div className="group-warnings">专业明细未完整结构化解析，以下为原始 Markdown。</div>
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{group.rawBodyMarkdown}</ReactMarkdown>
      </div>
    );
  }
  return <div className="empty-major">专业明细未完整结构化解析</div>;
});

type GroupFormProps = {
  title: string;
  form: ManualFormState;
  onChange: (form: ManualFormState) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
  hideTier?: boolean;
};

function GroupForm({ title, form, onChange, onSubmit, onCancel, hideTier }: GroupFormProps) {
  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={onSubmit}>
        <h2>{title}</h2>
        <label>
          学校名称
          <input value={form.schoolName} onChange={(event) => onChange({ ...form, schoolName: event.target.value })} required />
        </label>
        <label>
          院校代码
          <input value={form.schoolCode} onChange={(event) => onChange({ ...form, schoolCode: event.target.value })} />
        </label>
        <label>
          专业组代码
          <input value={form.groupCode} onChange={(event) => onChange({ ...form, groupCode: event.target.value })} required />
        </label>
        {!hideTier && (
          <label>
            初始分区
            <select value={form.tier} onChange={(event) => onChange({ ...form, tier: event.target.value as ManualFormState["tier"] })}>
              <option value="pending">待整理</option>
              <option value="rush">冲刺</option>
              <option value="steady">稳妥</option>
              <option value="safe">保底</option>
            </select>
          </label>
        )}
        <label>
          选科要求
          <input value={form.selectionRequirement} onChange={(event) => onChange({ ...form, selectionRequirement: event.target.value })} />
        </label>
        <label>
          页面状态
          <input value={form.pageStatus} onChange={(event) => onChange({ ...form, pageStatus: event.target.value })} />
        </label>
        <label>
          用户备注
          <textarea value={form.userNote} onChange={(event) => onChange({ ...form, userNote: event.target.value })} />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            取消
          </button>
          <button type="submit" className="primary">
            保存
          </button>
        </div>
      </form>
    </div>
  );
}

function ExcelPreviewModal({ pending, onCancel, onConfirm }: { pending: PendingExcelImport; onCancel: () => void; onConfirm: () => void }) {
  const preview = pending.mergeResult.preview;
  return (
    <div className="modal-backdrop">
      <section className="modal large">
        <h2>{pending.mode === "append" ? "追加志愿预览" : "夸克 Excel 导入预览"}</h2>
        <p>
          {pending.fileName} · 工作表 {pending.parseResult.sheetName} · 专业行 {pending.parseResult.totalMajorRows}
        </p>
        <div className="summary left">
          <span>专业组 {preview.totalGroups}</span>
          <span>新专业组 {preview.newGroups}</span>
          <span>已有专业组 {preview.existingGroups}</span>
          <span>解析异常 {preview.warningCount}</span>
        </div>
        <p className="status-line">确认后会保留当前排序、分区、备注和锁定状态；新专业组进入待整理，重复专业组只更新专业明细。</p>
        <div className="preview-import-list">
          {preview.groupSummaries.slice(0, 12).map((group) => (
            <div key={`${group.canonicalKey}-${group.isExisting}`}>
              {group.schoolName} {group.groupCode ? `专业组 ${group.groupCode}` : ""} · {group.majorCount} 个专业 · {group.isExisting ? "更新" : "新增"}
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="primary" onClick={onConfirm}>
            确认追加
          </button>
        </div>
      </section>
    </div>
  );
}

function ReplaceConfirmModal({
  onCancel,
  onDirectReplace,
  onExportAndReplace,
}: {
  onCancel: () => void;
  onDirectReplace: () => void;
  onExportAndReplace: () => void;
}) {
  return (
    <div className="modal-backdrop">
      <section className="modal">
        <h2>替换当前志愿表？</h2>
        <p>当前志愿表将被替换为新导入的文件。旧志愿表不会与新文件合并。</p>
        <div className="modal-actions split">
          <button type="button" onClick={onCancel}>
            取消
          </button>
          <button type="button" onClick={onDirectReplace}>
            直接替换
          </button>
          <button type="button" className="primary" onClick={onExportAndReplace}>
            导出当前 Markdown 后替换
          </button>
        </div>
      </section>
    </div>
  );
}

function AppendDialog({
  onCancel,
  onAppendMarkdown,
  onAppendExcel,
}: {
  onCancel: () => void;
  onAppendMarkdown: (event: ChangeEvent<HTMLInputElement>) => void;
  onAppendExcel: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="modal-backdrop">
      <section className="modal">
        <h2>追加志愿</h2>
        <p>追加会把其他文件中的新增专业组加入当前志愿表，不会替换当前内容。新增专业组默认进入待整理。</p>
        <div className="append-actions">
          <label className="button primary">
            追加 Markdown
            <input type="file" accept=".md,.markdown,text/markdown,text/plain" onChange={onAppendMarkdown} />
          </label>
          <label className="button">
            追加夸克 Excel
            <input type="file" accept=".xlsx,.xls" onChange={onAppendExcel} />
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            取消
          </button>
        </div>
      </section>
    </div>
  );
}

function sourceLabel(group: VolunteerGroup): string {
  if (group.source === "quark_excel") {
    return "夸克 Excel";
  }
  if (group.source === "manual") {
    return "手工新增";
  }
  return "Markdown";
}

function tierDropId(tier: Tier): string {
  return `tier:${tier}`;
}

function parseTierDropId(id: string): Tier | undefined {
  if (!id.startsWith("tier:")) {
    return undefined;
  }
  const tier = id.slice(5);
  return TIERS.includes(tier as Tier) ? (tier as Tier) : undefined;
}

function readFileArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

function downloadMarkdown(markdown: string) {
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `高考志愿表_当前排序_${new Date().toISOString().slice(0, 10)}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadExcel(rows: ReturnType<typeof buildVolunteerExcelRows>) {
  const headers = [
    "志愿序号",
    "分区",
    "院校名称",
    "院校代码",
    "专业组代码",
    "填报状态",
    "组内志愿",
    "专业代码",
    "专业名称 / 备注",
    "学制 / 学费",
    "2026计划",
    "2025最低分",
    "2025最低位次",
    "选科要求",
    "用户备注",
  ];
  const worksheet =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows, { header: headers })
      : XLSX.utils.aoa_to_sheet([headers]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "志愿专业");
  const data = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const blob = new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `高考志愿表_当前排序_${new Date().toISOString().slice(0, 10)}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName.toLowerCase();
  return (
    tagName === "input" ||
    tagName === "textarea" ||
    tagName === "select" ||
    target.isContentEditable
  );
}
