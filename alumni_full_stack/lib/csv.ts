import { parse } from "csv-parse/sync";
import { opportunities } from "./types";
import { HttpError } from "./auth";
import { textFields } from "./profile-fields";
import { normalizeField } from "./normalize";

export const columns = [
  "first_name",
  "last_name",
  "email",
  "current_company",
  "graduation_year",
  "major",
  "linked_in",
  ...Object.keys(opportunities),
  ...textFields.filter(
    (field) => !["current_company", "major"].includes(field),
  ),
];
function consent(value: string, row: number, column: string) {
  if (!value || ["unknown", "n/a"].includes(value.toLowerCase())) return null;
  if (["yes", "true", "1", "y"].includes(value.toLowerCase())) return true;
  if (["no", "false", "0", "n"].includes(value.toLowerCase())) return false;
  throw new HttpError(
    400,
    `Row ${row}: ${column} must be yes, no, true, false, 1, 0, or blank.`,
  );
}
export function parseAlumniCsv(source: string, { requireStorageConsent = false } = {}) {
  return parseCsv(source, requireStorageConsent, false).rows;
}

export function parseAlumniImportCsv(source: string) {
  return parseCsv(source, true, true);
}

export function isValidAlumniEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function parseCsv(source: string, requireStorageConsent: boolean, handleWithdrawals: boolean) {
  let records: Record<string, string>[];
  try {
    records = parse(source, {
      bom: true,
      columns: (headers: string[]) => {
        const normalized = headers.map((h) => h.replace(/&#x0*a;|&#10;/gi, " ").replace(/\s+/g, " ").trim().toLowerCase());
        if (new Set(normalized).size !== normalized.length)
          throw new Error("Duplicate column headers.");
        const required = ["first_name", "last_name", "email"];
        if (requireStorageConsent) required.push("storage_consent");
        for (const name of required)
          if (!normalized.includes(name))
            throw new Error(`Missing required header: ${name}.`);
        for (const name of normalized)
          if (!columns.includes(name))
            throw new Error(
              `Unknown header: ${name}. Download the template for supported columns.`,
            );
        return normalized;
      },
      skip_empty_lines: true,
      trim: true,
      max_record_size: 100000,
    });
  } catch (error) {
    throw new HttpError(400, `Invalid CSV: ${(error as Error).message}`);
  }
  if (!records.length || records.length > 5000)
    throw new HttpError(400, "Upload between 1 and 5,000 alumni per file.");
  const withdrawalEmails = new Set<string>();
  if (handleWithdrawals) {
    for (const [index, record] of records.entries()) {
      if (normalizeField("storage_consent", record.storage_consent ?? "") !== "No")
        continue;
      const email = normalizeField("email", record.email ?? "");
      if (!isValidAlumniEmail(email) || email.length > 10000)
        throw new HttpError(400, `Row ${index + 2}: a valid email is required for declined storage consent.`);
      withdrawalEmails.add(email);
    }
  }
  const seen = new Set<string>();
  const rows = records.flatMap((record, index) => {
    const row = index + 2;
    if (withdrawalEmails.has(normalizeField("email", record.email ?? "")))
      return [];
    for (const [field, value] of Object.entries(record)) {
      if (value.length > 10000)
        throw new HttpError(400, `Row ${row}: fields must be 10,000 characters or fewer.`);
      record[field] = normalizeField(field, value);
    }
    if (requireStorageConsent && !["yes", "true", "1", "y", "i agree"].includes((record.storage_consent ?? "").toLowerCase()))
      throw new HttpError(400, `Row ${row}: affirmative storage consent is required.`);
    const email = (record.email ?? "").toLowerCase();
    if (
      !record.first_name ||
      !record.last_name ||
      !isValidAlumniEmail(email)
    )
      throw new HttpError(
        400,
        `Row ${row}: first_name, last_name, and a valid email are required.`,
      );
    if (seen.has(email))
      throw new HttpError(
        400,
        `Row ${row}: duplicate email ${email} in this file.`,
      );
    seen.add(email);
    const year = record.graduation_year ? Number(record.graduation_year) : null;
    if (
      year !== null &&
      (!Number.isInteger(year) || year < 1900 || year > 2100)
    )
      throw new HttpError(
        400,
        `Row ${row}: graduation_year must be between 1900 and 2100.`,
      );
    if (
      record.linked_in &&
      !/^https:\/\/(www\.)?linkedin\.com\//i.test(record.linked_in)
    )
      throw new HttpError(
        400,
        `Row ${row}: linked_in must be an https://linkedin.com/ URL.`,
      );
    return [columns.map((column) =>
      column in opportunities
        ? consent(record[column] ?? "", row, column)
        : column === "graduation_year"
          ? year
          : column === "email"
            ? email
            : (record[column] ?? ""),
    )];
  });
  return { rows, withdrawalEmails: [...withdrawalEmails] };
}
