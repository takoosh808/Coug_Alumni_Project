import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { columns } from "../lib/csv";
import { prepareXlsxImport } from "../lib/xlsx-import";
import { makeXlsx } from "./support/xlsx";

const template = readFileSync("public/alumni-template.csv", "utf8");
const headers = ["Name", "Email", "First Name", "Last Name", "Email2", "Permission to Store and Use Your Information", "Current Company", "Extra question"];

test("reads a real XLSX archive and converts Forms data with warnings", async () => {
  const workbook = makeXlsx([[headers,
    ["Ignored", "anonymous", "Alex", "Chen", "alex@example.com", "Yes", "Company, Inc.", "Review"],
    ["Ignored", "anonymous", "Sam", "Lee", "sam@example.com", "No", "", ""],
  ]]);
  const result = await prepareXlsxImport(workbook, template);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0][columns.indexOf("first_name")], "Alex");
  assert.equal(result.rows[0][columns.indexOf("current_company")], "Company, Inc.");
  assert.deepEqual(result.conversion?.rejected, []);
  assert.deepEqual(result.withdrawalEmails, ["sam@example.com"]);
  assert.deepEqual(result.conversion?.unmappedHeaders, ["Extra question"]);
});

test("accepts template-format XLSX data without changing CSV validation", async () => {
  const workbook = makeXlsx([[["first_name", "last_name", "email", "storage_consent"], ["A", "B", "a@example.com", "Yes"]]]);
  const result = await prepareXlsxImport(workbook, template);
  assert.equal(result.rows.length, 1);
  assert.equal(result.conversion, null);
});

test("rejects malformed or multi-sheet workbooks", async () => {
  await assert.rejects(prepareXlsxImport(Buffer.from("not a workbook"), template), /valid .xlsx/);
  await assert.rejects(prepareXlsxImport(makeXlsx([[headers], [headers]]), template), /exactly one worksheet/);
});

test("rejects highly compressed workbooks beyond the expanded-size limit", async () => {
  const workbook = makeXlsx([[["first_name", "last_name", "email", "storage_consent"], ["A".repeat(50_000_001), "B", "a@example.com", "Yes"]]]);
  assert.ok(workbook.length < 2_000_000);
  await assert.rejects(prepareXlsxImport(workbook, template), /exceeds 50 MB/);
});
