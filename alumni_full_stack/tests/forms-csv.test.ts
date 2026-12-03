import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "csv-parse/sync";
import { parseAlumniCsv } from "../lib/csv";
import { convertFormsCsv, prepareAlumniImport } from "../lib/forms-csv";

const template = readFileSync("public/alumni-template.csv", "utf8");
const headers = "Name,Email,First Name,Last Name,Email2,Graduation Year,Current Company,Permission to Store and Use Your Information,Extra question";

test("maps Forms answers into the exact template and ignores metadata name/email", () => {
  const source = `${headers}\nMetadata Name,anonymous,Alex,Chen,alex@example.com,2020,"Example, Inc.",Yes,Review me\n`;
  const result = convertFormsCsv(source, template);
  const rows: string[][] = parse(result.csv);
  const templateRows: string[][] = parse(template);
  assert.deepEqual(rows[0], templateRows[0]);
  assert.equal(result.count, 1);
  assert.equal(rows[1][rows[0].indexOf("first_name")], "Alex");
  assert.equal(rows[1][rows[0].indexOf("last_name")], "Chen");
  assert.equal(rows[1][rows[0].indexOf("email")], "alex@example.com");
  assert.equal(rows[1][rows[0].indexOf("current_company")], "Example, Inc.");
  assert.deepEqual(result.unmappedHeaders, ["Extra question"]);
  assert.equal(parseAlumniCsv(result.csv, { requireStorageConsent: true }).length, 1);
});

test("skips all duplicate emails and records without affirmative consent", () => {
  const source = `${headers}\nN,,A,One,same@example.com,2020,,Yes,\nN,,B,Two,SAME@example.com,2020,,Yes,\nN,,C,Three,third@example.com,2020,,No,\nN,,D,Four,fourth@example.com,2020,,Yes,\n`;
  const result = convertFormsCsv(source, template);
  assert.equal(result.count, 1);
  assert.deepEqual(result.rejected, [
    { row: 1, reason: "duplicate email in source file" },
    { row: 2, reason: "duplicate email in source file" },
    { row: 3, reason: "affirmative storage consent required" },
  ]);
  assert.equal(parseAlumniCsv(result.csv, { requireStorageConsent: true }).length, 1);
});

test("rejects files missing a required Forms field", () => {
  assert.throws(() => convertFormsCsv("First Name,Last Name,Email2\nA,B,a@example.com\n", template), /storage_consent/);
});

test("prepares Forms uploads and reports skipped rows and unmapped answers", () => {
  const source = `${headers}\nIgnored,anonymous,A,One,a@example.com,2020,,Yes,unmapped\nIgnored,anonymous,B,Two,b@example.com,2020,,No,\n`;
  const result = prepareAlumniImport(source, template);
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.conversion?.rejected, []);
  assert.deepEqual(result.withdrawalEmails, ["b@example.com"]);
  assert.deepEqual(result.conversion?.unmappedHeaders, ["Extra question"]);
});

test("retains strict validation for template CSV uploads", () => {
  const result = prepareAlumniImport("first_name,last_name,email,storage_consent\nA,B,a@example.com,Yes\n", template);
  assert.equal(result.rows.length, 1);
  assert.equal(result.conversion, null);
  assert.throws(() => prepareAlumniImport("first_name,last_name,email,storage_consent\nA,B,a@example.com,Maybe\n", template), /consent/);
});

test("template and Forms withdrawals take precedence over other rows for the same email", () => {
  for (const header of [
    "first_name,last_name,email,storage_consent",
    "First Name,Last Name,Email2,Permission to Store and Use Your Information",
  ]) {
    const result = prepareAlumniImport(
      `${header}\nA,B,a@example.com,Yes\n,," A@EXAMPLE.com "," nO "\n,,a@example.com,No\n`,
      template,
    );
    assert.deepEqual(result.rows, []);
    assert.deepEqual(result.withdrawalEmails, ["a@example.com"]);
  }
});
