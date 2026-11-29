import { opportunities } from "./types";
import { textFields } from "./profile-fields";
import { HttpError } from "./auth";
import { normalizeText } from "./normalize";
import { analyticsConsent, analyticsFilters } from "./analytics-filters";

// Members can include students. Custom or missing permissions require staff review.
// Keep legacy records with unverified consent out of the member directory.
export const memberVisibility = `LOWER(TRIM(storage_consent)) IN ('yes','true','1','y','i agree')
 AND LOWER(TRIM(profile_visibility)) = 'authorized wsu eecs faculty, staff, and students'`;
export function directorySource(admin: boolean) {
  if (admin) return "SELECT * FROM alumni_directory";
  const fields = [
    "id",
    "first_name",
    "last_name",
    "linked_in",
    "email",
    "updated_at",
    "graduation_year",
    ...textFields,
    ...Object.keys(opportunities),
  ];
  return `SELECT ${[...new Set(fields)]
    .map((field) => {
      if (field === "email")
        return `CASE WHEN LOWER(TRIM(contact_visibility)) IN ('email address only','both email address and linkedin profile','both email and address and linked in profile') AND LOWER(TRIM(student_contact)) IN ('yes by email','yes by either email or linkedin') THEN email ELSE '' END AS email`;
      if (field === "linked_in")
        return `CASE WHEN LOWER(TRIM(contact_visibility)) IN ('linkedin profile only','both email address and linkedin profile','both email and address and linked in profile') AND LOWER(TRIM(student_contact)) IN ('yes through linkedin','yes by either email or linkedin') THEN linked_in ELSE '' END AS linked_in`;
      if (field === "additional_comments")
        return "''::text AS additional_comments";
      return field;
    })
    .join(",")} FROM alumni_directory WHERE ${memberVisibility}`;
}
export function directoryFilters(params: URLSearchParams) {
  const values: (string | number | string[])[] = [],
    conditions: string[] = [];
  const add = (value: string | number | string[]) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (params.get("analytics") === "1") conditions.push(analyticsConsent, analyticsFilters(params, add));
  const literal = (value: string) =>
    `%${value.slice(0, 200).replace(/[\\%_]/g, "\\$&")}%`;
  const search = params.get("search")?.trim();
  if (search) {
    const p = add(literal(search));
    conditions.push(
      `(CONCAT_WS(' ',first_name,last_name,email,linked_in,graduation_year,${textFields.join(",")}) ILIKE ${p})`,
    );
  }
  for (const field of textFields) {
    const value = normalizeText(params.get(field) ?? "");
    if (value) conditions.push(`REGEXP_REPLACE(${field}, '[[:space:]]+', ' ', 'g') ILIKE ${add(literal(value))}`);
  }
  for (const [key, op] of [
    ["year_from", ">="],
    ["year_to", "<="],
  ]) {
    const raw = params.get(key);
    if (raw && params.get("analytics") !== "1") {
      const year = Number(raw);
      if (!Number.isInteger(year) || year < 1900 || year > 2100)
        throw new HttpError(
          400,
          "Graduation years must be between 1900 and 2100.",
        );
      conditions.push(`graduation_year ${op} ${add(year)}`);
    }
  }
  if (
    params.get("analytics") !== "1" &&
    Number(params.get("year_from")) > Number(params.get("year_to")) &&
    params.has("year_to")
  )
    throw new HttpError(
      400,
      "The starting graduation year must not be later than the ending year.",
    );
  const selected = params.getAll("opportunity");
  if (selected.some((key) => !Object.hasOwn(opportunities, key)))
    throw new HttpError(400, "Unknown opportunity filter.");
  const opportunityConditions = selected.map((key) => `${key}=TRUE`);
  for (const value of params.getAll("opportunity_value")) {
    if (value.trim())
      opportunityConditions.push(
        `EXISTS (SELECT 1 FROM unnest(string_to_array(opportunities, ';')) AS offered(answer) WHERE LOWER(BTRIM(REGEXP_REPLACE(answer, '[[:space:]]+', ' ', 'g'))) = LOWER(${add(normalizeText(value))}))`,
      );
  }
  if (opportunityConditions.length)
    conditions.push(
      `(${opportunityConditions.join(params.get("match") === "any" ? " OR " : " AND ")})`,
    );
  return {
    values,
    where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
  };
}
