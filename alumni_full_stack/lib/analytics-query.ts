import { db } from "./db";
import { analyticsFields, type AnalyticsData } from "./analytics-types";
import { analyticsConsent, analyticsFilters, analyticsKey, cleanAnalyticsText, opportunitySql, refusalSql } from "./analytics-filters";
import { answerKey } from "./normalize";
import { suggestions } from "./profile-fields";

const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
const scalarFields = [
  "major", "degree", "current_company", "industry", "employment_status",
  "professional_location", "job_title", "participation_format",
  "contact_frequency", "student_contact", "alumni_updates",
] as const;
const countRows = (source: string) => `(SELECT COUNT(*)::int FROM ${source})`;

function display(field: typeof scalarFields[number]) {
  const cleaned = cleanAnalyticsText(field);
  const options = suggestions[field];
  if (!options?.length) return cleaned;
  return `CASE ${analyticsKey(field)} ${options.map((option) =>
    `WHEN ${quote(option.toLowerCase())} THEN ${quote(option)}`,
  ).join(" ")} ELSE ${cleaned} END`;
}

function categorical(field: string, source = "filtered", { unknown = false, top = false, order }: {
  unknown?: boolean; top?: boolean; order?: string;
} = {}) {
  return `SELECT CASE WHEN ${field}_key = '' THEN 'Unknown' ELSE MIN(${field} COLLATE "C") END AS category,
    COUNT(*)::int AS count, ${countRows(source)} AS population
    FROM ${source} ${unknown ? "" : `WHERE ${field}_key <> ''`}
    GROUP BY ${field}_key
    ORDER BY ${order ?? "count DESC, category"} ${top ? "LIMIT 10" : ""}`;
}

function multi(field: "expertise" | "opportunities", source = "filtered") {
  const selections = field === "expertise"
    ? `ARRAY(SELECT MIN(${cleanAnalyticsText("answer")} COLLATE "C")
        FROM unnest(string_to_array(expertise, ';')) AS opt(answer)
        WHERE ${analyticsKey("answer")} <> '' GROUP BY ${analyticsKey("answer")})`
    : "recognized";
  return `SELECT MIN(selection COLLATE "C") AS category, COUNT(*)::int AS count,
    ${countRows(source)} AS population FROM ${source}
    CROSS JOIN LATERAL unnest(${selections}) AS opt(selection)
    GROUP BY LOWER(selection) ORDER BY count DESC, category
    LIMIT 10`;
}

function jsonRows(sql: string) {
  return `COALESCE((SELECT json_agg(row_to_json(result)) FROM (${sql}) result), '[]'::json)`;
}

export async function loadAnalytics(params: URLSearchParams, database: Pick<typeof db, "query"> = db) {
  const values: (string | number | string[])[] = [];
  const add = (value: typeof values[number]) => {
    values.push(value);
    return `$${values.length}`;
  };
  const conditions = analyticsFilters(params, add);
  const selectorFields = ["major", "current_company", "industry"] as const;
  const selections = selectorFields.map((field) =>
    `COALESCE(${add(answerKey(params.get(`by_${field}`) ?? ""))}::text, '') AS requested_${field}`,
  );
  const selectorKeys = selectorFields.map((field) =>
    `COALESCE(NULLIF(requested_${field}, ''), (SELECT ${field}_key FROM filtered
      WHERE ${field}_key <> '' GROUP BY ${field}_key ORDER BY COUNT(*) DESC, ${field}_key COLLATE "C" LIMIT 1), '') AS ${field}`,
  );
  const filteredFields = scalarFields.flatMap((field) =>
    [`${display(field)} AS ${field}`, `${analyticsKey(field)} AS ${field}_key`],
  );
  const orderedFrequency = `CASE contact_frequency_key ${suggestions.contact_frequency!.map((label, index) =>
    `WHEN ${quote(label.toLowerCase())} THEN ${index}`,
  ).join(" ")} WHEN '' THEN 100 ELSE 99 END, category`;
  const charts = {
    companies: categorical("current_company", "filtered", { top: true }),
    industries: `SELECT category, count, population FROM (
      SELECT category, count, population FROM industry_rank WHERE missing OR position <= 8
      UNION ALL SELECT 'Other industries', SUM(count)::int, MAX(population) FROM industry_rank
        WHERE NOT missing AND position > 8 HAVING COUNT(*) > 0
      ) grouped ORDER BY count DESC, category`,
    employment: categorical("employment_status", "filtered", { unknown: true }),
    jobs: categorical("job_title", "filtered", { top: true }),
    expertise: multi("expertise"),
    locations: categorical("professional_location", "filtered", { top: true }),
    degrees: categorical("degree", "filtered", { unknown: true }),
    majors: categorical("major", "filtered", { top: true }),
    opportunities: multi("opportunities"),
    interest: `SELECT interest AS category, COUNT(*)::int AS count, ${countRows("filtered")} AS population
      FROM filtered GROUP BY interest ORDER BY count DESC, category`,
    participation: categorical("participation_format", "filtered", { unknown: true }),
    frequency: categorical("contact_frequency", "filtered", { unknown: true, order: orderedFrequency }),
    student: categorical("student_contact", "filtered", { unknown: true }),
    updates: categorical("alumni_updates", "filtered", { unknown: true }),
    companiesByMajor: categorical("current_company", "from_major", { top: true }),
    majorsByCompany: categorical("major", "from_current_company", { unknown: true }),
    degreesByCompany: categorical("degree", "from_current_company", { unknown: true }),
    industriesByMajor: categorical("industry", "from_major", { unknown: true }),
    expertiseByIndustry: multi("expertise", "from_industry"),
    rateByMajor: `SELECT MIN(major COLLATE "C") AS category, COUNT(*) FILTER (WHERE cardinality(recognized)>0)::int AS count,
      COUNT(*)::int AS population FROM filtered WHERE major_key <> '' GROUP BY major_key
      ORDER BY COUNT(*) FILTER (WHERE cardinality(recognized)>0)::numeric / COUNT(*) DESC, category`,
  };
  const facets = Object.keys(analyticsFields).map((field) => {
    const sql = field === "opportunities"
      ? `SELECT DISTINCT selection AS category FROM eligible CROSS JOIN LATERAL unnest(recognized) AS opt(selection)
        ORDER BY category`
      : `SELECT MIN(${field} COLLATE "C") AS category FROM eligible WHERE ${field}_key <> ''
        GROUP BY ${field}_key ORDER BY category`;
    return `${quote(field)}, ${jsonRows(sql)}`;
  });
  const query = `
    WITH entries AS MATERIALIZED (
      SELECT ${scalarFields.join(", ")}, graduation_year, opportunities, expertise,
        ${conditions} AS matches FROM alumni_directory WHERE ${analyticsConsent}
    ), eligible AS MATERIALIZED (
      SELECT graduation_year, matches,
        ${filteredFields.join(", ")}, expertise, offered.recognized,
        CASE WHEN cardinality(offered.recognized)>0 THEN 'Interested'
          WHEN offered.refused THEN 'Explicitly not interested' ELSE 'Unknown' END AS interest
      FROM entries CROSS JOIN LATERAL (
        SELECT COALESCE(array_agg(DISTINCT label) FILTER (WHERE label IS NOT NULL), ARRAY[]::text[]) AS recognized,
          bool_or(refused) AS refused
        FROM (SELECT ${opportunitySql} AS label, ${refusalSql} AS refused
          FROM unnest(string_to_array(opportunities, ';')) AS raw(answer)) answers
      ) offered
    ), filtered AS MATERIALIZED (SELECT * FROM eligible WHERE matches),
    requested AS (SELECT ${selections.join(", ")}),
    selected AS (SELECT ${selectorKeys.join(", ")} FROM requested),
    ${selectorFields.map((field) => `from_${field} AS (
      SELECT filtered.* FROM filtered CROSS JOIN selected WHERE ${field}_key <> '' AND ${field}_key = selected.${field}
    )`).join(",\n")},
    industry_rank AS (
      SELECT CASE WHEN industry_key = '' THEN 'Unknown' ELSE MIN(industry COLLATE "C") END AS category,
        COUNT(*)::int AS count, ${countRows("filtered")} AS population, industry_key = '' AS missing,
        ROW_NUMBER() OVER (PARTITION BY industry_key = '' ORDER BY COUNT(*) DESC, industry_key COLLATE "C") AS position
      FROM filtered GROUP BY industry_key
    )
    SELECT (SELECT json_build_object(
      'total', COUNT(*)::int, 'companies', COUNT(DISTINCT NULLIF(current_company_key,''))::int,
      'industries', COUNT(DISTINCT NULLIF(industry_key,''))::int, 'majors', COUNT(DISTINCT NULLIF(major_key,''))::int,
      'interested', COUNT(*) FILTER (WHERE cardinality(recognized)>0)::int,
      'year_min', MIN(graduation_year), 'year_max', MAX(graduation_year)
    ) FROM filtered) AS overview,
    json_build_object(${facets.join(", ")}) AS options,
    json_build_object(${selectorFields.map((field) => `${quote(field)}, ${jsonRows(categorical(field))}`).join(", ")}) AS choices,
    (SELECT row_to_json(selected) FROM selected) AS selected,
    (${Object.entries(charts).map(([name, sql]) => `jsonb_build_object(${quote(name)}, ${jsonRows(sql)})`).join(" || ")}) AS charts
  `;
  const result = await database.query<AnalyticsData>(query, values);
  return result.rows[0];
}
