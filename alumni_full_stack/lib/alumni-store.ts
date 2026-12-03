import type { PoolClient } from "pg";
import { columns } from "./csv";
import { profileGroups } from "./profile-fields";

const legacyLabels: Record<string, string> = {
  q_internship: "Internship opportunities",
  q_guest_lecture: "Guest lecture",
  q_capstone_mentor: "Senior capstone project",
  q_company_visits: "Company visit",
  q_resume_help: "Resume help",
  q_career_fair: "Career fair booth",
};

const tableFields = {
  alumni_education: ["degree", "major", "graduation_year"],
  alumni_professional: [
    "employment_status",
    "job_title",
    "current_company",
    "industry",
    "professional_location",
    "expertise",
  ],
  alumni_privacy_preferences: [
    "storage_consent",
    "profile_visibility",
    "contact_visibility",
    "student_contact",
    "alumni_updates",
  ],
  alumni_support_preferences: [
    "opportunities",
    "support_interests",
    "participation_format",
    "contact_frequency",
    "additional_comments",
  ],
};
export function profileFromRow(row: (string | number | boolean | null)[]) {
  const record = Object.fromEntries(columns.map((key, i) => [key, row[i]]));
  if (!record.opportunities)
    record.opportunities = Object.entries(legacyLabels)
      .filter(([key]) => record[key] === true)
      .map(([, label]) => label)
      .join("; ");
  return record;
}
/** Caller owns the transaction so all five entities commit or roll back together. */
export async function saveAlumni(
  client: PoolClient,
  row: (string | number | boolean | null)[],
) {
  const alumni_entry = profileFromRow(row);
  const result = await client.query(
    `INSERT INTO alumni(first_name,last_name,email,linked_in) VALUES($1,$2,$3,$4)
     ON CONFLICT(email) DO UPDATE SET first_name=EXCLUDED.first_name,last_name=EXCLUDED.last_name,linked_in=EXCLUDED.linked_in,updated_at=NOW() RETURNING id`,
    [
      alumni_entry.first_name,
      alumni_entry.last_name,
      alumni_entry.email,
      alumni_entry.linked_in,
    ],
  );
  const id = result.rows[0].id;
  for (const [group, table] of [
    ["professional", "alumni_professional"],
    ["support", "alumni_support_preferences"],
    ["privacy", "alumni_privacy_preferences"],
    ["education", "alumni_education"],
  ] as const) {
    for (const [table, fields] of Object.entries(tableFields)) {
      const values = fields.map((field) => {
        if (field === "graduation_year") {
          return alumni_entry[field] ?? null;
        }

        return alumni_entry[field] ?? "";
      });
      await client.query(
        `INSERT INTO ${table}(alumni_id,${fields.join(",")}) VALUES($1,${fields.map((_, i) => `$${i + 2}`).join(",")}) ON CONFLICT(alumni_id) DO UPDATE SET ${fields.map((f) => `${f}=EXCLUDED.${f}`).join(",")}`,
        [id, ...values],
      );
    }
  }
}
