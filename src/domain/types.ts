export type Tier = "pending" | "rush" | "steady" | "safe" | "removed";

export type FormalTier = "rush" | "steady" | "safe";

export type GroupSource = "markdown" | "quark_excel" | "manual";

export type Major = {
  id: string;
  code?: string;
  name: string;
  selected: boolean;
  rank: number | null;
  note?: string;
  durationAndTuition?: string;
  plan2026?: string;
  lowestScore2025?: string;
  lowestRank2025?: string;
  rawFields?: Record<string, string>;
};

export type VolunteerGroup = {
  id: string;
  source: GroupSource;
  canonicalKey: string;
  sourceOrder?: number;
  title: string;
  schoolName: string;
  schoolCode?: string;
  groupCode?: string;
  pageStatus?: string;
  selectionRequirement?: string;
  majors: Major[];
  rawBodyMarkdown?: string;
  rawSourceRows?: Record<string, string>[];
  userNote?: string;
  isLocked?: boolean;
  warnings: string[];
};

export type VolunteerPlan = {
  preambleMarkdown: string;
  groupsById: Record<string, VolunteerGroup>;
};

export type LayoutState = Record<Tier, string[]>;

export type ParsedVolunteerDocument = {
  plan: VolunteerPlan;
  layout: LayoutState;
  warnings: string[];
};

export const TIERS: Tier[] = ["pending", "rush", "steady", "safe", "removed"];

export const FORMAL_TIERS: FormalTier[] = ["rush", "steady", "safe"];

export const TIER_LABELS: Record<Tier, string> = {
  pending: "待整理",
  rush: "冲刺",
  steady: "稳妥",
  safe: "保底",
  removed: "已移除",
};

export const EXPORT_HEADINGS: Record<FormalTier, string> = {
  rush: "## 一、冲（冲刺志愿）",
  steady: "## 二、稳（稳妥志愿）",
  safe: "## 三、保底（保底志愿）",
};
