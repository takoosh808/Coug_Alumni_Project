import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "csv-parse/sync";
import { exportAlumniCsv, exportColumns } from "../lib/csv-export";
import { columns, parseAlumniCsv } from "../lib/csv";

test("CSV export quotes text and single education fields and can be imported again", () => {
  const source = exportAlumniCsv([{ first_name: "Alex", last_name: "Chen", email: "alex@example.com", current_company: 'Example, "Inc."', additional_comments: "First line\nSecond line", opportunities: "Guest lecture; Company visit", degree: "BS", major: "Computer Science", graduation_year: 2026 }]);
  const [row] = parseAlumniCsv(source);
  assert.equal(row[columns.indexOf("current_company")], 'Example, "Inc."');
  assert.equal(row[columns.indexOf("additional_comments")], "First line\nSecond line");
  assert.equal(row[columns.indexOf("degree")], "BS");
  assert.equal(row[columns.indexOf("major")], "Computer Science");
  assert.equal(row[columns.indexOf("graduation_year")], 2026);
  assert.ok(!exportColumns.includes("education_history"));
  assert.equal(parse(exportAlumniCsv([]), { bom: true })[0].length, exportColumns.length);
});

test("CSV export keeps spreadsheet formula-like answers inert", () => {
  for (const value of ["=1+1", "+SUM(A1)", "@SUM(A1)", "-1+2", "  =1+1", "\tformula"]) {
    const [record] = parse<Record<string, string>>(exportAlumniCsv([{ current_company: value }]), { bom: true, columns: true });
    assert.equal(record.current_company, `'${value}`);
  }
});
