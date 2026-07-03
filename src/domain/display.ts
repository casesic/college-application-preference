import { Major, VolunteerGroup } from "./types";

export type MajorDisplayRow = {
  id: string;
  selected: boolean;
  rank: number | null;
  canSelect: boolean;
  code: string;
  nameAndNote: string;
  durationAndTuition: string;
  plan2026: string;
  lowestScore2025: string;
  lowestRank2025: string;
};

export type MajorFormattedFields = Pick<
  MajorDisplayRow,
  "code" | "nameAndNote" | "durationAndTuition" | "plan2026" | "lowestScore2025" | "lowestRank2025"
>;

export function buildMajorDisplayRows(group: VolunteerGroup): MajorDisplayRow[] {
  const selectedCount = group.majors.filter((major) => major.selected).length;
  return group.majors.map((major) => ({
    id: major.id,
    selected: major.selected,
    rank: major.rank,
    canSelect: major.selected || selectedCount < 6,
    ...buildMajorFormattedFields(major),
  }));
}

export function buildMajorFormattedFields(major: Major): MajorFormattedFields {
  return {
    code: valueOrNone(major.code),
    nameAndNote: buildNameAndNote(major),
    durationAndTuition: valueOrNone(
      major.durationAndTuition ?? joinDurationAndTuition(major.rawFields),
    ),
    plan2026: normalizePeopleCount(
      major.plan2026 ?? findRawField(major.rawFields, ["2026计划", "2026 计划", "招生人数", "招生", "计划数", "计划"]),
    ),
    lowestScore2025: valueOrNone(
      major.lowestScore2025 ?? findRawField(major.rawFields, ["2025最低分", "2025 最低分", "最低分"]),
    ),
    lowestRank2025: valueOrNone(
      major.lowestRank2025 ??
        findRawField(major.rawFields, ["2025最低位次", "2025 最低位次", "2025最低排名", "最低排名", "最低位次"]),
    ),
  };
}

function buildNameAndNote(major: Major): string {
  const name = valueOrNone(major.name);
  if (!major.note?.trim()) {
    return name;
  }
  return `${name}（${major.note.trim()}）`;
}

function joinDurationAndTuition(rawFields?: Record<string, string>): string | undefined {
  const duration = findRawField(rawFields, ["学制"]);
  const tuition = findRawField(rawFields, ["学费"]);
  if (!duration && !tuition) {
    return undefined;
  }
  return [appendUnit(duration, "年"), appendUnit(tuition, "元")].filter(Boolean).join(" / ");
}

function normalizePeopleCount(value?: string): string {
  const normalized = valueOrNone(value);
  if (normalized === "无") {
    return normalized;
  }
  return /^\d+$/.test(normalized) ? `${normalized}人` : normalized;
}

function appendUnit(value: string | undefined, unit: string): string | undefined {
  if (!value?.trim()) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.endsWith(unit) ? trimmed : `${trimmed}${unit}`;
}

function findRawField(rawFields: Record<string, string> | undefined, aliases: string[]): string | undefined {
  if (!rawFields) {
    return undefined;
  }
  const entries = Object.entries(rawFields).map(([key, value]) => [normalizeKey(key), value] as const);
  for (const alias of aliases) {
    const normalizedAlias = normalizeKey(alias);
    const match = entries.find(([key]) => key.includes(normalizedAlias));
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  return undefined;
}

function normalizeKey(value: string): string {
  return value.replace(/\s+/g, "").replace(/\n/g, "").trim();
}

function valueOrNone(value?: string): string {
  return value?.trim() ? value.trim() : "无";
}
