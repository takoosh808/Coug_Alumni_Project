import { connection } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { db } from "@/lib/db";
import { apiError, checkOrigin, HttpError, requireUser } from "@/lib/auth";
import { columns } from "@/lib/csv";
import { prepareAlumniImport } from "@/lib/forms-csv";
import { prepareXlsxImport } from "@/lib/xlsx-import";
import { saveAlumni } from "@/lib/alumni-store";

export async function GET() {
  await connection();
  try {
    await requireUser(["admin", "super_admin"]);
    const result = await db.query(
      "SELECT i.id,i.filename,i.row_count,i.created_at,u.name FROM imports i LEFT JOIN users u ON u.id=i.user_id ORDER BY i.created_at DESC LIMIT 20",
    );
    return Response.json({ imports: result.rows });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await requireUser(["admin", "super_admin"]);
    if (Number(request.headers.get("content-length")) > 3_000_000)
      throw new HttpError(400, "Files must be under 2 MB.");
    const form = await request.formData();
    const file = form.get("file");
    if (
      !(file instanceof File) ||
      !/\.(csv|xlsx)$/i.test(file.name) ||
      file.size > 2_000_000
    )
      throw new HttpError(400, "Choose a .csv or .xlsx file under 2 MB.");
    const template = await readFile(
      join(process.cwd(), "public", "alumni-template.csv"),
      "utf8",
    );
    const { rows, conversion, withdrawalEmails } = file.name
      .toLowerCase()
      .endsWith(".xlsx")
      ? await prepareXlsxImport(Buffer.from(await file.arrayBuffer()), template)
      : prepareAlumniImport(await file.text(), template);
    if (form.get("preview") === "true")
      return Response.json({
        count: rows.length,
        withdrawalCount: withdrawalEmails.length,
        conversion,
        preview: rows
          .slice(0, 5)
          .map((row) =>
            Object.fromEntries(columns.map((key, index) => [key, row[index]])),
          ),
      });
    if (!rows.length && !withdrawalEmails.length)
      throw new HttpError(400, "No eligible rows to import.");
    if (
      conversion &&
      (conversion.rejected.length || conversion.unmappedHeaders.length) &&
      form.get("acceptConversionWarnings") !== "true"
    )
      throw new HttpError(
        400,
        "Review and confirm the skipped rows and unmapped columns before importing.",
      );
    const client = await db.connect();
    let deletedCount = 0;
    let skippedCount = 0;
    try {
      await client.query("BEGIN");
      if (withdrawalEmails.length) {
        const deleted = await client.query<{ email: string }>(
          "DELETE FROM alumni WHERE lower(btrim(email)) = ANY($1::text[]) RETURNING lower(btrim(email)) AS email",
          [withdrawalEmails],
        );
        deletedCount = deleted.rowCount ?? 0;
        skippedCount =
          withdrawalEmails.length -
          new Set(deleted.rows.map(({ email }) => email)).size;
      }
      for (const row of rows) {
        await saveAlumni(client, row);
      }
      await client.query(
        "INSERT INTO imports(filename,row_count,user_id) VALUES($1,$2,$3)",
        [file.name.slice(0, 255), rows.length, user.id],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return Response.json({ count: rows.length, deletedCount, skippedCount });
  } catch (error) {
    return apiError(error);
  }
}
