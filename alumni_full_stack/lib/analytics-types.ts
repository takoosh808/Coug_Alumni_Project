export const analyticsFields = {
  major: "Major",
  degree: "Recorded degree",
  current_company: "Company",
  industry: "Industry",
  employment_status: "Employment status",
  professional_location: "Professional location",
  opportunities: "Support opportunity",
} as const;

export type AnalyticsField = keyof typeof analyticsFields;
export type CategoryOption = { category: string };
export type Point = CategoryOption & { count: number; population: number };
export type AnalyticsData = {
  overview: {
    total: number; companies: number; industries: number; majors: number;
    interested: number; year_min: number | null; year_max: number | null;
  };
  options: Partial<Record<AnalyticsField, CategoryOption[]>>;
  choices: Partial<Record<AnalyticsField, CategoryOption[]>>;
  selected: Record<string, string>;
  charts: Record<string, Point[]>;
};
