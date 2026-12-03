import { parse } from "csv-parse/sync";
import {
  isValidAlumniEmail,
  parseAlumniCsv,
  parseAlumniImportCsv,
} from "./csv";
import { HttpError } from "./auth";
import { normalizeField } from "./normalize";

const aliases: Record<string, string> = {
  "first name": "first_name",
  "last name": "last_name",
  email2: "email",
  linkedin: "linked_in",
  "graduation year": "graduation_year",
  "highest level of degree earned": "degree",
  "bachelor major or academic program": "major",
  "current employment status": "employment_status",
  "current job title": "job_title",
  "current company": "current_company",
  industry: "industry",
  "areas of professional expertise or interest": "expertise",
  "preferred participation format": "participation_format",
  "how frequently may wsu eecs contact you?": "contact_frequency",
  "contact information visibility": "contact_visibility",
  "may wsu eecs students contact you directly?": "student_contact",
  "alumni news and updates": "alumni_updates",
};

const ignoredMetadata = new Set([
  "id",
  "start time",
  "completion time",
  "email",
  "name",
  "last modified time",
]);
const additionalMajors = new Set([
  "certificate/credential",
  "doctorate program2",
  "master's program2",
]);

function normalizedHeader(value: string) {
  return value
    .replace(/&#x0*a;|&#10;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function targetForHeader(header: string, templateColumns: string[]) {
  const key = normalizedHeader(header);
  if (templateColumns.includes(key)) return key;
  if (aliases[key]) return aliases[key];
  if (additionalMajors.has(key)) return "major";
  if (key.startsWith("current professional location"))
    return "professional_location";
  if (
    key.startsWith(
      "how might you or your organization be interested in supporting",
    )
  )
    return "opportunities";
  if (key.startsWith("additional comments or opportunities"))
    return "additional_comments";
  if (key.startsWith("permission to store and use your information"))
    return "storage_consent";
  if (key.startsWith("internal alumni directory permission"))
    return "profile_visibility";
  return undefined;
}

export function encodeCsvRow(values: string[]) {
  return values.map((value) => `"${value.replaceAll('"', '""')}"`).join(",");
}

export function convertFormsCsv(
  source: string,
  template: string,
  { handleWithdrawals = false } = {},
) {
  const rows: string[][] = parse(source, { bom: true, skip_empty_lines: true });
  const templateRows: string[][] = parse(template, {
    bom: true,
    skip_empty_lines: true,
  });
  const templateColumns = templateRows[0];
  if (!rows.length || !templateColumns?.length)
    throw new Error("Source CSV or template is empty.");
  const hasFormEmail = rows[0].some(
    (value) => normalizedHeader(value) === "email2",
  );
  const headers = rows[0].map((source) => ({
    source,
    target:
      hasFormEmail && normalizedHeader(source) === "email"
        ? undefined
        : targetForHeader(source, templateColumns),
  }));
  for (const required of [
    "first_name",
    "last_name",
    "email",
    "storage_consent",
  ]) {
    if (!headers.some((header) => header.target === required)) {
      throw new Error(
        `Missing a recognized ${required} column in the source CSV.`,
      );
    }
  }

  const unmapped = new Set<string>();
  const candidates: { row: number; data: Record<string, string> }[] = [];
  rows.slice(1).forEach((row, index) => {
    const data: Record<string, string> = {};
    for (const [columnIndex, value] of row.entries()) {
      const header = headers[columnIndex];
      const cleaned = value.trim();
      if (!cleaned) continue;
      if (!header.target) {
        if (!ignoredMetadata.has(normalizedHeader(header.source)))
          unmapped.add(header.source);
      } else if (header.target === "major" && data.major) {
        data.major += `; ${cleaned}`;
      } else if (data[header.target] && data[header.target] !== cleaned) {
        throw new Error(
          `Data row ${index + 1}: conflicting values for ${header.target}.`,
        );
      } else {
        data[header.target] = cleaned;
      }
    }
    if (Object.keys(data).length) candidates.push({ row: index + 1, data });
  });

  const emailCounts = new Map<string, number>();
  const withdrawalEmails = new Set<string>();
  for (const candidate of candidates) {
    const email = normalizeField("email", candidate.data.email ?? "");
    if (email) emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);
    if (
      handleWithdrawals &&
      normalizeField(
        "storage_consent",
        candidate.data.storage_consent ?? "",
      ) === "No" &&
      isValidAlumniEmail(email) &&
      email.length <= 10000
    )
      withdrawalEmails.add(email);
  }
  const csvRows = [encodeCsvRow(templateColumns)];
  const rejected: { row: number; reason: string }[] = [];
  for (const candidate of candidates) {
    const email = normalizeField("email", candidate.data.email ?? "");
    if (withdrawalEmails.has(email)) continue;
    if (
      handleWithdrawals &&
      normalizeField(
        "storage_consent",
        candidate.data.storage_consent ?? "",
      ) === "No"
    ) {
      rejected.push({
        row: candidate.row,
        reason: "valid email required for declined storage consent",
      });
      continue;
    }
    if (email && (emailCounts.get(email) ?? 0) > 1) {
      rejected.push({
        row: candidate.row,
        reason: "duplicate email in source file",
      });
      continue;
    }
    const csvRow = encodeCsvRow(
      templateColumns.map((column) => candidate.data[column] ?? ""),
    );
    try {
      parseAlumniCsv(`${csvRows[0]}\r\n${csvRow}\r\n`, {
        requireStorageConsent: true,
      });
      csvRows.push(csvRow);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const reason = message.includes("storage consent")
        ? "affirmative storage consent required"
        : message.includes("first_name, last_name")
          ? "name or valid email missing"
          : message.includes("graduation_year")
            ? "invalid graduation year"
            : message.includes("linked_in")
              ? "invalid LinkedIn URL"
              : "row does not meet importer requirements";
      rejected.push({ row: candidate.row, reason });
    }
  }
  const count = csvRows.length - 1;
  const csv = count ? `${csvRows.join("\r\n")}\r\n` : "";
  if (csv) {
    if (Buffer.byteLength(csv, "utf8") > 2_000_000)
      throw new Error("Converted CSV exceeds the 2 MB upload limit.");
    parseAlumniCsv(csv, { requireStorageConsent: true });
  }
  return {
    csv,
    count,
    rejected,
    unmappedHeaders: [...unmapped],
    withdrawalEmails: [...withdrawalEmails],
  };
}

export function prepareAlumniImport(source: string, template: string) {
  let headers: string[];
  try {
    const records: string[][] = parse(source, {
      bom: true,
      skip_empty_lines: true,
    });
    headers = (records[0] ?? []).map(normalizedHeader);
  } catch {
    throw new HttpError(
      400,
      "Invalid CSV file. Check its formatting and try again.",
    );
  }

  const isForms =
    headers.includes("email2") ||
    (headers.includes("first name") && headers.includes("last name"));
  if (!isForms) {
    return {
      ...parseAlumniImportCsv(source),
      conversion: null,
    };
  }

  try {
    const result = convertFormsCsv(source, template, {
      handleWithdrawals: true,
    });
    return {
      rows: result.csv
        ? parseAlumniCsv(result.csv, { requireStorageConsent: true })
        : [],
      withdrawalEmails: result.withdrawalEmails,
      conversion: {
        rejected: result.rejected,
        unmappedHeaders: result.unmappedHeaders,
      },
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      400,
      error instanceof Error ? error.message : "Unable to convert Forms CSV.",
    );
  }
}
