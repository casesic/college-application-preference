import { buildMajorFormattedFields, MajorFormattedFields } from "./display";
import { normalizeMajorSelections } from "./majorSelection";
import { Major, VolunteerGroup } from "./types";

export type ExportMajorRow = MajorFormattedFields & {
  major: Major;
  selectionStatus: "已选" | "未选";
  intraGroupPreference: string;
};

export function buildExportMajorRows(group: VolunteerGroup): ExportMajorRow[] {
  const indexedMajors = normalizeMajorSelections(group.majors).map((major, index) => ({ major, index }));
  const selected = indexedMajors
    .filter(({ major }) => major.selected)
    .sort((left, right) => (left.major.rank ?? 99) - (right.major.rank ?? 99));
  const unselected = indexedMajors.filter(({ major }) => !major.selected);

  return [...selected, ...unselected].map(({ major }) => ({
    major,
    selectionStatus: major.selected ? "已选" : "未选",
    intraGroupPreference: major.selected && major.rank ? `志愿${major.rank}` : "—",
    ...buildMajorFormattedFields(major),
  }));
}
