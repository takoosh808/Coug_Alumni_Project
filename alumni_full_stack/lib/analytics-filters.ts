import { HttpError } from "./auth";
import { analyticsFields } from "./analytics-types";
import { answerKey } from "./normalize";

export const analyticsConsent =
  "LOWER(TRIM(storage_consent)) IN ('yes','true','1','y','i agree')";
export const cleanAnalyticsText = (field: string) =>
  `BTRIM(REGEXP_REPLACE(COALESCE(${field}, ''), '[[:space:]]+', ' ', 'g'))`;
export const analyticsKey = (field: string) =>
  `LOWER(${cleanAnalyticsText(field)})`;

// Exact current survey answers and equivalent answers from the original form.
export const opportunityAnswers = {
  "Provide or share internship opportunities": ["Internship opportunities"],
  "Deliver a guest lecture or technical talk": ["Guest lecture"],
  "Senior capstone project": [],
  "Sponsor a Senior Design or Capstone project": [],
  "Mentor a Senior Design or Capstone team": [],
  "Host a company visit or facility tour": ["Company visit"],
  "Resume help": [],
  "Participate in a career fair": ["Career fair booth"],
  "Participate in alumni networking activities": [],
  "Support research collaboration": [],
} as const;
const refusals = [
  "none",
  "no",
  "not interested",
  "not at this time",
  "not applicable at this time",
  "please do not contact me about engagement opportunities at this time",
];
export const opportunityPairs = Object.entries(opportunityAnswers).flatMap(
  ([label, aliases]) =>
    [label, ...aliases].map((answer) => [answer.toLowerCase(), label] as const),
);
export const opportunitySql = `CASE ${opportunityPairs
  .map(
    ([key, label]) =>
      `WHEN ${analyticsKey("answer")} = '${key}' THEN '${label}'`,
  )
  .join(" ")} END`;
export const refusalSql = `${analyticsKey("answer")} IN (${refusals.map((value) => `'${value}'`).join(",")})`;

export function analyticsFilters(
  params: URLSearchParams,
  add: (value: string | number | string[]) => string,
) {
  const conditions = [];
  for (const field of Object.keys(analyticsFields)) {
    const selections = params
      .getAll(`a_${field}`)
      .map(answerKey)
      .filter(Boolean);
    if (!selections.length) continue;
    const choices = add(
      field === "opportunities"
        ? selections.map(
            (selection) =>
              opportunityPairs
                .find(([key]) => key === selection)?.[1]
                .toLowerCase() ?? selection,
          )
        : selections,
    );
    conditions.push(
      field === "opportunities"
        ? `EXISTS (SELECT 1 FROM unnest(string_to_array(opportunities, ';')) AS offered(answer)
          WHERE LOWER(${opportunitySql}) = ANY(${choices}::text[]))`
        : `${analyticsKey(field)} = ANY(${choices}::text[])`,
    );
  }
  const from = params.get("year_from"),
    to = params.get("year_to");
  for (const [year, op] of [
    [from, ">="],
    [to, "<="],
  ] as const) {
    if (!year) continue;
    const value = Number(year);
    if (!/^\d{4}$/.test(year) || value < 1900 || value > 2100)
      throw new HttpError(
        400,
        "Graduation years must be between 1900 and 2100.",
      );
    conditions.push(`graduation_year ${op} ${add(value)}`);
  }
  if (from && to && Number(from) > Number(to))
    throw new HttpError(
      400,
      "The starting year must not be later than the ending year.",
    );
  for (const field of ["major", "current_company"]) {
    const value = params.get(`drill_${field}`);
    if (value)
      conditions.push(`${analyticsKey(field)} = ${add(answerKey(value))}`);
  }
  return conditions.join(" AND ") || "TRUE";
}
