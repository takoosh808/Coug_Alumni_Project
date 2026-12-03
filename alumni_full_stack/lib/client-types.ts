import type { Alumni, User } from "./types";
export type Directory = {
  alumni: Alumni[];
  total: number;
  page: number;
  stats: {
    total: number;
    companies: number;
    volunteers: number;
    internships: number;
    graduation_year_min: number | null;
    graduation_year_max: number | null;
  };
  majors: string[];
  filterOptions: import("./directory-facets").FilterOptions;
};
export type ImportRecord = {
  id: number;
  filename: string;
  row_count: number;
  name: string;
  created_at: string;
};
export type Preview = {
  count: number;
  withdrawalCount: number;
  preview: Alumni[];
  conversion: { rejected: { row: number; reason: string }[]; unmappedHeaders: string[] } | null;
};
export const number = new Intl.NumberFormat("en-US");
export const roleName = (role: string) =>
  role === "super_admin"
    ? "Super admin"
    : role === "admin"
      ? "Administrator"
      : "Member";

export type Navigate = (tab: string, query?: string) => void;
export type { User };
