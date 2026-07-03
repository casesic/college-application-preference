import {
  EXPORT_HEADINGS,
  FORMAL_TIERS,
  LayoutState,
  Major,
  ParsedVolunteerDocument,
  Tier,
  VolunteerGroup,
  VolunteerPlan,
} from "./types";
import { createEmptyLayout } from "./layout";
import { buildExportMajorRows } from "./exportMajors";
import { normalizePlanMajorSelections } from "./majorSelection";

type HeadingMatch = {
  tier: Exclude<Tier, "pending" | "removed">;
  index: number;
  endIndex: number;
  text: string;
};

type EntryBlock = {
  heading: string;
  body: string;
  sourceIndex: number;
};

const tierPatterns: Record<HeadingMatch["tier"], RegExp> = {
  rush: /(^|[、\s（(])冲|冲刺/,
  steady: /(^|[、\s（(])稳|稳妥/,
  safe: /保|保底/,
};

export function parseVolunteerMarkdown(markdown: string): ParsedVolunteerDocument {
  const source = normalizeLineEndings(markdown);
  const tierHeadings = findTierHeadings(source);
  const warnings: string[] = [];
  const groupsById: Record<string, VolunteerGroup> = {};
  const layout: LayoutState = createEmptyLayout();

  if (tierHeadings.length === 0) {
    warnings.push("未识别到冲、稳、保分区，已保留全文作为前言。");
    return {
      plan: { preambleMarkdown: source, groupsById },
      layout,
      warnings,
    };
  }

  const preambleMarkdown = source.slice(0, tierHeadings[0].index).trimEnd();
  const usedIds = new Set<string>();

  tierHeadings.forEach((heading, headingIndex) => {
    const nextHeading = tierHeadings[headingIndex + 1];
    const sectionEnd = nextHeading?.index ?? source.length;
    const section = source.slice(heading.endIndex, sectionEnd);
    const entries = parseSectionEntries(section);

    if (entries.length === 0) {
      warnings.push(`${heading.text} 未识别到志愿组条目。`);
    }

    entries.forEach((entry) => {
      const id = makeUniqueId(createStableId(entry.heading, entry.body), usedIds);
      const group = buildMarkdownVolunteerGroup(id, entry.heading, entry.body, entry.sourceIndex);
      groupsById[id] = group;
      layout[heading.tier].push(id);
    });
  });

  return {
    plan: normalizePlanMajorSelections({ preambleMarkdown, groupsById }),
    layout,
    warnings,
  };
}

export function exportVolunteerMarkdown(plan: VolunteerPlan, layout: LayoutState): string {
  const chunks: string[] = [];
  const preamble = plan.preambleMarkdown.trimEnd();
  if (preamble) {
    chunks.push(preamble);
  }

  let displayNumber = 1;
  FORMAL_TIERS.forEach((tier) => {
    const sectionLines: string[] = [EXPORT_HEADINGS[tier]];
    layout[tier].forEach((id) => {
      const group = plan.groupsById[id];
      if (!group) {
        return;
      }
      sectionLines.push("");
      sectionLines.push(`### ${displayNumber}. ${exportTitle(group)}`);
      sectionLines.push(exportBody(group).trimEnd());
      displayNumber += 1;
    });
    chunks.push(sectionLines.join("\n").trimEnd());
  });

  return `${chunks.join("\n\n")}\n`;
}

export function normalizeCanonicalPart(value?: string): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[（）]/g, (char) => (char === "（" ? "(" : ")"));
}

export function makeCanonicalKey(schoolName: string, schoolCode?: string, groupCode?: string): string {
  const normalizedSchoolCode = normalizeCanonicalPart(schoolCode);
  const normalizedGroupCode = normalizeCanonicalPart(groupCode);
  if (normalizedSchoolCode && normalizedGroupCode) {
    return `${normalizedSchoolCode}|${normalizedGroupCode}`;
  }
  return `${normalizeCanonicalPart(schoolName)}|${normalizedGroupCode}`;
}

export function hashString(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function normalizeLineEndings(markdown: string): string {
  return markdown.replace(/\r\n?/g, "\n");
}

function findTierHeadings(markdown: string): HeadingMatch[] {
  const matches: HeadingMatch[] = [];
  const headingRegex = /^##\s+(.+)$/gm;
  let match: RegExpExecArray | null;

  while ((match = headingRegex.exec(markdown)) !== null) {
    const text = match[1].trim();
    const tier = classifyTier(text);
    if (!tier) {
      continue;
    }
    matches.push({ tier, index: match.index, endIndex: headingRegex.lastIndex, text });
  }

  return matches.sort((a, b) => a.index - b.index);
}

function classifyTier(text: string): HeadingMatch["tier"] | undefined {
  return FORMAL_TIERS.find((tier) => tierPatterns[tier].test(text));
}

function parseSectionEntries(section: string): EntryBlock[] {
  const detailed = parseDetailedEntries(section);
  if (detailed.length > 0) {
    return detailed;
  }
  return parseListEntries(section);
}

function parseDetailedEntries(section: string): EntryBlock[] {
  const headingRegex = /^###\s+(.+)$/gm;
  const headings: Array<{ heading: string; index: number; endIndex: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = headingRegex.exec(section)) !== null) {
    headings.push({
      heading: stripDisplayNumber(match[1].trim()),
      index: match.index,
      endIndex: headingRegex.lastIndex,
    });
  }

  return headings.map((heading, index) => ({
    heading: heading.heading,
    body: section.slice(heading.endIndex, headings[index + 1]?.index ?? section.length),
    sourceIndex: heading.index,
  }));
}

function parseListEntries(section: string): EntryBlock[] {
  const entries: EntryBlock[] = [];
  const lineRegex = /^(\s*)(\d+)[.、]\s+(.+?)\s*$/gm;
  let match: RegExpExecArray | null;

  while ((match = lineRegex.exec(section)) !== null) {
    entries.push({
      heading: stripDisplayNumber(match[3].trim()),
      body: "",
      sourceIndex: match.index,
    });
  }

  return entries;
}

function stripDisplayNumber(title: string): string {
  return title.replace(/^\d+\s*[.、]\s*/, "").trim();
}

function buildMarkdownVolunteerGroup(
  id: string,
  heading: string,
  rawBodyMarkdown: string,
  sourceIndex: number,
): VolunteerGroup {
  const warnings: string[] = [];
  const title = heading.trim() || `未命名志愿组 ${sourceIndex + 1}`;
  const parsed = parseTitle(title);
  const schoolCode = findBodyValue(rawBodyMarkdown, "院校代码");
  const selectionRequirement = findBodyValue(rawBodyMarkdown, "选科要求");
  const majors = parseMarkdownMajors(rawBodyMarkdown);
  const schoolName = parsed.schoolName || title;
  const groupCode = parsed.groupCode;

  if (!parsed.schoolName) {
    warnings.push("未能从标题中识别学校名称。");
  }
  if (!groupCode) {
    warnings.push("未能从标题中识别专业组代码。");
  }

  return {
    id,
    source: "markdown",
    canonicalKey: makeCanonicalKey(schoolName, schoolCode, groupCode),
    title,
    schoolName,
    schoolCode,
    groupCode,
    pageStatus: parsed.pageStatus,
    selectionRequirement,
    majors,
    rawBodyMarkdown,
    warnings,
  };
}

function parseTitle(title: string): Pick<VolunteerGroup, "schoolName" | "groupCode" | "pageStatus"> {
  const dashParts = title.split(/\s*[—-]{1,2}\s*/);
  const schoolName =
    title.match(/^(.+?)(?:\s*[｜|]\s*专业组|\s*[—-]{1,2}\s*专业组|\s+专业组)/)?.[1]?.trim() ??
    dashParts[0]?.trim() ??
    undefined;
  const groupCode =
    title.match(/专业组\s*([A-Za-z0-9]+)/)?.[1] ??
    title.match(/[（(]([A-Za-z0-9]+)[）)]/)?.[1] ??
    dashParts.slice(1).join(" ").match(/[A-Za-z0-9]+[A-Za-z0-9、，,\s]*/)?.[0]?.trim();
  const pageStatus =
    title.match(/页面显示[：:]\s*([^，,。\n]+)/)?.[1]?.trim() ??
    title.match(/[冲稳保难]\s*\d+%/)?.[0]?.trim();

  return { schoolName, groupCode, pageStatus };
}

function findBodyValue(body: string, label: string): string | undefined {
  const match = body.match(new RegExp(`${label}[：:]\\s*([^\\n]+)`));
  return match?.[1]?.trim();
}

function parseMarkdownMajors(body: string): Major[] {
  const lines = body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"));
  if (lines.length < 3) {
    return [];
  }
  const headers = splitTableRow(lines[0]);
  return lines
    .slice(2)
    .filter((line) => !/^\|\s*-+/.test(line))
    .map((line, index) => {
      const cells = splitTableRow(line);
      const row: Record<string, string> = {};
      headers.forEach((header, cellIndex) => {
        row[header] = cells[cellIndex] ?? "";
      });
      const explicitStatus = parseSelectionStatus(row["填报状态"]);
      const rank = parseMajorRank(row["组内志愿"] || row["专业志愿"] || row["志愿"]);
      const selected = explicitStatus ?? rank !== null;
      return {
        id: `md-major-${index}-${hashString(line)}`,
        code: row["专业代号"] || row["专业代码"],
        name: row["专业名称 / 备注"] || row["专业名称"] || "未命名专业",
        selected,
        rank: selected ? rank : null,
        durationAndTuition: row["学制 / 学费"] || row["学制"] || row["学费"],
        plan2026: row["2026计划"] || row["2026 计划"],
        lowestScore2025: row["2025最低分"] || row["2025 最低分"],
        lowestRank2025: row["2025最低位次"] || row["2025 最低位次"],
        rawFields: row,
      };
    });
}

function parseSelectionStatus(value?: string): boolean | undefined {
  const normalized = value?.trim();
  if (!normalized) {
    return undefined;
  }
  if (normalized.includes("已选")) {
    return true;
  }
  if (normalized.includes("未选")) {
    return false;
  }
  return undefined;
}

function parseMajorRank(value?: string): number | null {
  const rank = Number(value?.match(/\d+/)?.[0]);
  return Number.isInteger(rank) && rank >= 1 && rank <= 6 ? rank : null;
}

function splitTableRow(line: string): string[] {
  return line
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function exportTitle(group: VolunteerGroup): string {
  if (group.source === "markdown") {
    return group.title;
  }
  const groupCode = group.groupCode ? `｜专业组 ${group.groupCode}` : "";
  const status = group.pageStatus ? `｜页面显示：${group.pageStatus}` : "";
  return `${group.schoolName}${groupCode}${status}`;
}

function exportBody(group: VolunteerGroup): string {
  const lines: string[] = [];
  if (group.schoolCode) {
    lines.push(`- 院校代码：${group.schoolCode}`);
  }
  if (group.selectionRequirement) {
    lines.push(`- 选科要求：${group.selectionRequirement}`);
  }
  lines.push(`- 来源：${group.source === "quark_excel" ? "夸克 Excel 导入" : "手工新增"}`);
  if (group.userNote) {
    lines.push(`- 用户备注：${group.userNote}`);
  }
  lines.push("");

  const majorRows = buildExportMajorRows(group);

  if (majorRows.length === 0) {
    lines.push("暂无专业明细（手工新增）");
    return lines.join("\n");
  }

  lines.push("| 填报状态 | 组内志愿 | 专业代号 | 专业名称 / 备注 | 学制 / 学费 | 2026计划 | 2025最低分 | 2025最低位次 |");
  lines.push("|---|---|---|---|---:|---:|---:|---:|");
  majorRows.forEach((row) => {
    lines.push(
      `| ${row.selectionStatus} | ${row.intraGroupPreference} | ${escapeTableCell(row.code)} | ${escapeTableCell(
        row.nameAndNote,
      )} | ${escapeTableCell(row.durationAndTuition)} | ${escapeTableCell(row.plan2026)} | ${escapeTableCell(
        row.lowestScore2025,
      )} | ${escapeTableCell(row.lowestRank2025)} |`,
    );
  });
  return lines.join("\n");
}

function escapeTableCell(value: string): string {
  return value.trim().replace(/\|/g, "/");
}

function createStableId(heading: string, body: string): string {
  return `group-${hashString(`${heading}\n${body}`)}`;
}

function makeUniqueId(baseId: string, usedIds: Set<string>): string {
  let id = baseId;
  let suffix = 2;
  while (usedIds.has(id)) {
    id = `${baseId}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(id);
  return id;
}
