import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFile } from "node:fs/promises";
import { testPool } from "../support/database";
import { profile, validatedRow } from "../support/fixtures";
import { saveAlumni } from "../../lib/alumni-store";
import { directoryFilters, directorySource } from "../../lib/directory-query";
import { directoryFacets, facetOptions } from "../../lib/directory-facets";

const pool = testPool();
after(() => pool.end());

test("CSV parser + store + joined view persist all five entities and replace by email", async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const original = { ...profile(100), current_company: "Integration company", opportunities: "Resume help" };
    await saveAlumni(client, validatedRow(original));
    const first = (await client.query("SELECT * FROM alumni_directory WHERE email=$1", [original.email])).rows[0];
    assert.equal(first.current_company, "Integration company");
    assert.equal(first.degree, "MS");
    assert.equal(first.major, "Robotics");
    assert.equal(first.q_resume_help, true);
    assert.equal(first.storage_consent, "Yes");
    for (const table of ["alumni_professional", "alumni_support_preferences", "alumni_privacy_preferences"]) {
      assert.equal((await client.query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE alumni_id=$1`, [first.id])).rows[0].n, 1);
    }
    await saveAlumni(client, validatedRow({ first_name: "Changed", last_name: "Name", email: original.email }));
    const replaced = (await client.query("SELECT * FROM alumni_directory WHERE email=$1", [original.email])).rows[0];
    assert.equal(replaced.id, first.id);
    assert.equal(replaced.first_name, "Changed");
    assert.equal(replaced.current_company, "");
    assert.equal(replaced.storage_consent, "");
    assert.equal(replaced.graduation_year, null);
    assert.equal(replaced.opportunities, "");
    assert.equal((await client.query("SELECT COUNT(*)::int AS n FROM alumni WHERE email=$1", [original.email])).rows[0].n, 1);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("a later database failure rolls back an earlier valid profile and import log", async () => {
  const client = await pool.connect();
  const email = "rollback@test.example";
  try {
    await client.query("BEGIN");
    await saveAlumni(client, validatedRow({ ...profile(101), email }));
    await client.query("INSERT INTO imports(filename,row_count) VALUES('rollback.csv',1)");
    await assert.rejects(client.query("INSERT INTO alumni_education(alumni_id,graduation_year) VALUES($1,1800)",
      [(await client.query("SELECT id FROM alumni WHERE email=$1", [email])).rows[0].id]),
    (error: unknown) => (error as { code: string }).code === "23514");
    await client.query("ROLLBACK");
    assert.equal((await client.query("SELECT COUNT(*)::int AS n FROM alumni WHERE email=$1", [email])).rows[0].n, 0);
    assert.equal((await client.query("SELECT COUNT(*)::int AS n FROM imports WHERE filename='rollback.csv'")).rows[0].n, 0);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("real SQL enforces same-qualification matching, literal wildcards, and member-safe facets", async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await saveAlumni(client, validatedRow({ ...profile(102), current_company: "100%_Real", contact_visibility: "Neither", industry: "Visible custom industry" }));
    await saveAlumni(client, validatedRow({ ...profile(103), storage_consent: "", industry: "Hidden custom industry" }));
    const source = `WITH directory AS (${directorySource(false)})`;
    const find = (params: Record<string, string>) => {
      const { where, values } = directoryFilters(new URLSearchParams(params));
      return client.query(`${source} SELECT * FROM directory ${where}`, values);
    };
    assert.equal((await find({ current_company: "100%_", degree: "BS", major: "Robotics" })).rowCount, 0);
    const found = (await find({ current_company: "100%_", degree: "MS", major: "Robotics" })).rows;
    assert.equal(found.length, 1);
    assert.equal(found[0].email, "");
    assert.equal(found[0].linked_in, "");
    assert.equal(found[0].additional_comments, "");
    assert.equal((await find({ search: "alumnus-102@test.example" })).rowCount, 0);
    const facets = facetOptions((await client.query(`${source} ${directoryFacets}`)).rows);
    assert.ok(facets.industry?.includes("Visible custom industry"));
    assert.ok(!facets.industry?.includes("Hidden custom industry"));
    assert.ok(!facets.additional_comments?.length);
    assert.ok(facets.expertise?.includes("AI"));
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("schema initialization is repeatable without restoring stale legacy fields", async () => {
  const client = await pool.connect();
  try {
    await client.query("UPDATE alumni_professional SET current_company='Updated after migration' WHERE alumni_id=(SELECT id FROM alumni WHERE email='alumnus-0@test.example')");
    await client.query(await readFile("db/schema.sql", "utf8"));
    const row = (await client.query("SELECT * FROM alumni_directory WHERE email='alumnus-0@test.example'")).rows[0];
    assert.equal(row.current_company, "Updated after migration");
    assert.equal(row.graduation_year, 2024);
  } finally {
    await client.query("UPDATE alumni_professional SET current_company='Test Network' WHERE alumni_id=(SELECT id FROM alumni WHERE email='alumnus-0@test.example')");
    client.release();
  }
});

test("analytics aggregates consented profiles, normalizes selections, and composes global and cohort filters", async () => {
  const { loadAnalytics } = await import("../../lib/analytics-query");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE alumni_privacy_preferences SET storage_consent=''");
    for (const [index, fields] of [
      { current_company: "Metric Systems", major: "Robotics", degree: "Bachelor of Science (BS)", graduation_year: 2020, industry: "Analytics industry", expertise: "AI; ai; Web development", opportunities: "Internship opportunities; Provide or share internship opportunities; Guest lecture" },
      { current_company: "metric systems", major: "Robotics", degree: "", graduation_year: 2022, industry: "Analytics industry", expertise: "AI", opportunities: "None" },
      { current_company: "Metric Systems Lab", major: "", degree: "Certificate", graduation_year: "", industry: "Analytics industry", opportunities: "No internship opportunities" },
      { current_company: "Hidden Company", major: "Robotics", storage_consent: "No", opportunities: "Guest lecture" },
      { current_company: "Missing Consent", storage_consent: "", opportunities: "Guest lecture" },
      {},
    ].entries()) {
      await saveAlumni(client, validatedRow({ first_name: "Analytics", last_name: "Fixture",
        email: `analytics-${index}@test.example`, storage_consent: "Yes", ...fields }));
    }
    // Exercise raw stored spacing and capitalization, even for values imported before normalization.
    await client.query(`UPDATE alumni_professional SET current_company = '  METRIC   SYSTEMS  '
      WHERE alumni_id = (SELECT id FROM alumni WHERE email = 'analytics-1@test.example')`);
    const result = await loadAnalytics(new URLSearchParams(), client);
    assert.deepEqual(result.overview, {
      total: 4, companies: 2, industries: 1, majors: 1, interested: 1,
      year_min: 2020, year_max: 2022,
    });
    assert.deepEqual(result.charts.companies.map(({ count }) => count), [2, 1]);
    assert.equal(result.charts.degrees.find((point) => point.category === "Unknown")?.count, 2);
    assert.equal(result.charts.majorsByCompany[0].population, 2);
    assert.equal(result.charts.expertise.find((point) => point.category.toLowerCase() === "ai")?.count, 2);
    assert.deepEqual(Object.fromEntries(result.charts.interest.map(({ category, count }) => [category, count])),
      { Unknown: 2, "Explicitly not interested": 1, Interested: 1 });
    assert.deepEqual(result.charts.opportunities.map(({ count }) => count), [1, 1]);
    assert.equal(Object.keys(result.charts).length, 20);
    assert.ok(!JSON.stringify(result).includes("@test.example"));
    assert.ok(!result.options.current_company?.some(({ category }) => category === "Hidden Company"));

    const filters = new URLSearchParams([
      ["a_major", "robotics"], ["a_industry", "analytics industry"],
      ["a_current_company", "metric systems"], ["a_current_company", "other company"],
      ["a_opportunities", "provide or share internship opportunities"], ["a_opportunities", "resume help"],
      ["by_current_company", "metric systems"], ["year_from", "2020"],
    ]);
    const scoped = await loadAnalytics(filters, client);
    assert.equal(scoped.overview.total, 1);
    assert.equal(scoped.charts.degreesByCompany[0].population, 1);
    filters.set("by_current_company", "metric systems lab");
    assert.deepEqual((await loadAnalytics(filters, client)).charts.degreesByCompany, []);

    filters.set("analytics", "1");
    filters.set("drill_current_company", "metric systems");
    const { where, values } = directoryFilters(filters);
    const drilled = await client.query(`WITH directory AS (${directorySource(true)}) SELECT email FROM directory ${where}`, values);
    assert.deepEqual(drilled.rows, [{ email: "analytics-0@test.example" }]);
    filters.set("drill_current_company", "metric");
    const wrong = directoryFilters(filters);
    assert.equal((await client.query(`SELECT id FROM alumni_directory ${wrong.where}`, wrong.values)).rowCount, 0);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
