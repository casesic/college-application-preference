import * as XLSX from "xlsx";
import { createEmptyLayout } from "./layout";
import { hashString, makeCanonicalKey, normalizeCanonicalPart } from "./markdown";
import { mergeMajorSelections, normalizeGroupMajorSelections } from "./majorSelection";
import { LayoutState, Major, VolunteerGroup, VolunteerPlan } from "./types";

export type QuarkExcelParseResult = {
  groups: VolunteerGroup[];
  headers: string[];
  sheetName: string;
  totalMajorRows: number;
  warnings: string[];
};

export type ExcelMergePreview = {
  totalGroups: number;
  newGroups: number;
  existingGroups: number;
  warningCount: number;
  majorRows: number;
  groupSummaries: Array<{
    canonicalKey: string;
    schoolName: string;
    groupCode?: string;
    majorCount: number;
    isExisting: boolean;
  }>;
};

export type ExcelMergeResult = {
  plan: VolunteerPlan;
  layout: LayoutState;
  preview: ExcelMergePreview;
};

type RawRow = Record<string, string>;

type HeaderMap = {
  sourceOrder?: string;
  groupCode?: string;
  schoolName?: string;
  majorCode?: string;
  majorName?: string;
  scoreRank2025?: string;
  lowestScore2025?: string;
  lowestRank2025?: string;
  durationAndTuition?: string;
  duration?: string;
  tuition?: string;
  plan2026?: string;
  note?: string;
  selectionRequirement?: string;
};

export function parseQuarkExcel(data: ArrayBuffer | Uint8Array): QuarkExcelParseResult {
  const workbook = XLSX.read(data, { type: "array", cellDates: false });
  const sheetName = workbook.SheetNames[0] ?? "";
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) {
    return { groups: [], headers: [], sheetName, totalMajorRows: 0, warnings: ["未找到工作表。"] };
  }

  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  });
  const headerIndex = rows.findIndex((row) => {
    const joined = row.join("|");
    return joined.includes("志愿序号") && joined.includes("专业组代码");
  });

  if (headerIndex < 0) {
    return { groups: [], headers: [], sheetName, totalMajorRows: 0, warnings: ["未识别到夸克志愿表头。"] };
  }

  const headers = rows[headerIndex].map((cell) => String(cell).trim());
  const headerMap = buildHeaderMap(headers);
  const rawRows = rows
    .slice(headerIndex + 1)
    .filter((row) => row.some((cell) => String(cell).trim()))
    .map((row) => toRawRow(headers, row));

  const buckets = new Map<string, { group: VolunteerGroup; majorKeys: Set<string> }>();
  const warnings: string[] = [];

  rawRows.forEach((row, rowIndex) => {
    const groupToken = getField(row, headerMap.groupCode);
    const parsedGroup = parseGroupToken(groupToken);
    const schoolName = getField(row, headerMap.schoolName) || "未命名院校";
    const sourceOrder = parseSourceOrder(getField(row, headerMap.sourceOrder));
    const schoolCode = parsedGroup.schoolCode;
    const groupCode = parsedGroup.groupCode || groupToken;
    const canonicalKey = makeCanonicalKey(schoolName, schoolCode, groupCode);
    const internalKey = `${sourceOrder ?? ""}|${normalizeCanonicalPart(schoolCode)}|${normalizeCanonicalPart(
      groupCode,
    )}|${normalizeCanonicalPart(schoolName)}`;
    const major = buildMajor(row, rowIndex, headerMap);

    if (!buckets.has(internalKey)) {
      const groupWarnings = [...parsedGroup.warnings];
      if (!parsedGroup.groupCode) {
        groupWarnings.push("无法从专业组代码中解析出专业组，已保留原始值。");
      }
      buckets.set(internalKey, {
        group: {
          id: `excel-${hashString(canonicalKey)}`,
          source: "quark_excel",
          canonicalKey,
          sourceOrder,
          title: `${schoolName}｜专业组 ${groupCode}`,
          schoolName,
          schoolCode,
          groupCode,
          selectionRequirement: getField(row, headerMap.selectionRequirement),
          majors: [],
          rawSourceRows: [],
          warnings: groupWarnings,
        },
        majorKeys: new Set<string>(),
      });
    }

    const bucket = buckets.get(internalKey)!;
    bucket.group.rawSourceRows?.push(row);
    const majorKey = `${normalizeCanonicalPart(major.code)}|${normalizeCanonicalPart(
      major.name,
    )}|${normalizeCanonicalPart(major.durationAndTuition)}`;
    if (!bucket.majorKeys.has(majorKey)) {
      bucket.majorKeys.add(majorKey);
      bucket.group.majors.push(major);
    }
  });

  return {
    groups: Array.from(buckets.values()).map((bucket) => normalizeGroupMajorSelections(bucket.group)),
    headers,
    sheetName,
    totalMajorRows: rawRows.length,
    warnings,
  };
}

export function mergeQuarkExcelImport(
  plan: VolunteerPlan,
  layout: LayoutState,
  importedGroups: VolunteerGroup[],
): ExcelMergeResult {
  const nextPlan: VolunteerPlan = {
    preambleMarkdown: plan.preambleMarkdown,
    groupsById: { ...plan.groupsById },
  };
  const nextLayout = {
    pending: [...layout.pending],
    rush: [...layout.rush],
    steady: [...layout.steady],
    safe: [...layout.safe],
    removed: [...layout.removed],
  };
  const knownByCanonicalKey = new Map(
    Object.values(nextPlan.groupsById).map((group) => [group.canonicalKey, group]),
  );
  const groupSummaries: ExcelMergePreview["groupSummaries"] = [];
  let newGroups = 0;
  let existingGroups = 0;

  importedGroups.forEach((incoming) => {
    const existing = knownByCanonicalKey.get(incoming.canonicalKey);
    if (existing) {
      existingGroups += 1;
      nextPlan.groupsById[existing.id] = {
        ...existing,
        source: existing.source === "manual" ? "manual" : incoming.source,
        title: incoming.title,
        schoolName: incoming.schoolName,
        schoolCode: incoming.schoolCode,
        groupCode: incoming.groupCode,
        sourceOrder: incoming.sourceOrder,
        selectionRequirement: incoming.selectionRequirement ?? existing.selectionRequirement,
        pageStatus: existing.pageStatus,
        majors: mergeMajorSelections(existing.majors, incoming.majors),
        rawBodyMarkdown: incoming.rawBodyMarkdown ?? existing.rawBodyMarkdown,
        rawSourceRows: incoming.rawSourceRows,
        warnings: incoming.warnings,
        userNote: existing.userNote,
        isLocked: existing.isLocked,
      };
      groupSummaries.push(toSummary(incoming, true));
    } else {
      newGroups += 1;
      const id = makeUniqueGroupId(incoming.id, nextPlan.groupsById);
      nextPlan.groupsById[id] = { ...incoming, id };
      nextLayout.pending.push(id);
      knownByCanonicalKey.set(incoming.canonicalKey, nextPlan.groupsById[id]);
      groupSummaries.push(toSummary(incoming, false));
    }
  });

  return {
    plan: nextPlan,
    layout: nextLayout,
    preview: {
      totalGroups: importedGroups.length,
      newGroups,
      existingGroups,
      warningCount: importedGroups.reduce((sum, group) => sum + group.warnings.length, 0),
      majorRows: importedGroups.reduce((sum, group) => sum + group.majors.length, 0),
      groupSummaries,
    },
  };
}

export function createInitialExcelPlan(groups: VolunteerGroup[]): ExcelMergeResult {
  return mergeQuarkExcelImport(
    { preambleMarkdown: "# 高考志愿表", groupsById: {} },
    createEmptyLayout(),
    groups,
  );
}

function buildHeaderMap(headers: string[]): HeaderMap {
  const entries = headers.map((header) => [normalizeHeader(header), header] as const);
  const find = (...needles: string[]) =>
    entries.find(([normalized]) => needles.every((needle) => normalized.includes(needle)))?.[1];

  return {
    sourceOrder: find("志愿序号"),
    groupCode: find("专业组代码"),
    schoolName: find("院校名称"),
    majorCode: find("专业代码"),
    majorName: find("专业名称"),
    scoreRank2025: entries.find(
      ([header]) => header.includes("最低分") && header.includes("排名") && header.includes("2025"),
    )?.[1],
    lowestScore2025: entries.find(
      ([header]) => header.includes("2025") && header.includes("最低分") && !header.includes("排名"),
    )?.[1],
    lowestRank2025: entries.find(
      ([header]) =>
        header.includes("2025") &&
        (header.includes("最低位次") || header.includes("最低排名") || header.includes("排名")),
    )?.[1],
    durationAndTuition: entries.find(
      ([header]) => header.includes("学制") && header.includes("学费"),
    )?.[1],
    duration: find("学制"),
    tuition: find("学费"),
    plan2026: entries.find(
      ([header]) =>
        header.includes("2026计划") ||
        header.includes("2026") ||
        header.includes("招生人数") ||
        header.includes("计划数") ||
        header.includes("招生") ||
        header.includes("计划"),
    )?.[1],
    note: find("备注"),
    selectionRequirement: entries.find(([header]) => header.includes("选科"))?.[1],
  };
}

function normalizeHeader(header: string): string {
  return header.replace(/\s+/g, "").replace(/\n/g, "").trim();
}

function toRawRow(headers: string[], row: string[]): RawRow {
  const record: RawRow = {};
  headers.forEach((header, index) => {
    record[header] = String(row[index] ?? "").trim();
  });
  return record;
}

function getField(row: RawRow, header?: string): string | undefined {
  if (!header) {
    return undefined;
  }
  const value = row[header]?.trim();
  return value || undefined;
}

function parseGroupToken(token?: string): { schoolCode?: string; groupCode?: string; warnings: string[] } {
  const value = token?.trim();
  if (!value) {
    return { warnings: ["专业组代码为空。"] };
  }
  const parenMatch = value.match(/^(.+?)[（(]([^)）]+)[）)]$/);
  if (parenMatch) {
    return {
      schoolCode: parenMatch[1].trim(),
      groupCode: parenMatch[2].trim(),
      warnings: [],
    };
  }
  const loose = value.match(/([A-Za-z0-9]+).*?([A-Za-z0-9]{3})$/);
  if (loose) {
    return { schoolCode: loose[1], groupCode: loose[2], warnings: [] };
  }
  return { groupCode: value, warnings: [`专业组代码“${value}”未能拆分院校代码。`] };
}

function parseSourceOrder(value?: string): number | undefined {
  const match = value?.match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

function buildMajor(row: RawRow, rowIndex: number, headerMap: HeaderMap): Major {
  const scoreRank = splitScoreRank(getField(row, headerMap.scoreRank2025));
  const durationAndTuitionField = getField(row, headerMap.durationAndTuition);
  const duration = getField(row, headerMap.duration);
  const tuition = getField(row, headerMap.tuition);
  const durationAndTuition = [duration && `${duration}年`, tuition && `${tuition}元`]
    .filter(Boolean)
    .join(" / ");
  const name = getField(row, headerMap.majorName) || "未命名专业";

  return {
    id: `excel-major-${rowIndex}-${hashString(JSON.stringify(row))}`,
    code: getField(row, headerMap.majorCode),
    name,
    selected: false,
    rank: null,
    note: getField(row, headerMap.note),
    durationAndTuition: durationAndTuitionField || durationAndTuition || duration || tuition,
    plan2026: getField(row, headerMap.plan2026),
    lowestScore2025: getField(row, headerMap.lowestScore2025) ?? scoreRank.score,
    lowestRank2025: getField(row, headerMap.lowestRank2025) ?? scoreRank.rank,
    rawFields: row,
  };
}

function splitScoreRank(value?: string): { score?: string; rank?: string } {
  if (!value) {
    return {};
  }
  const [score, rank] = value.split(/[/／]/).map((part) => part.trim());
  return { score, rank };
}

function makeUniqueGroupId(baseId: string, groupsById: VolunteerPlan["groupsById"]): string {
  let id = baseId;
  let suffix = 2;
  while (groupsById[id]) {
    id = `${baseId}-${suffix}`;
    suffix += 1;
  }
  return id;
}

function toSummary(group: VolunteerGroup, isExisting: boolean): ExcelMergePreview["groupSummaries"][number] {
  return {
    canonicalKey: group.canonicalKey,
    schoolName: group.schoolName,
    groupCode: group.groupCode,
    majorCount: group.majors.length,
    isExisting,
  };
}
