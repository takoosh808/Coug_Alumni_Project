import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { convertFormsCsv } from "../lib/forms-csv";

async function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output)
    throw new Error("Usage: npm run convert:forms -- <forms.csv> <output.csv>");
  const [source, template] = await Promise.all([
    readFile(input, "utf8"),
    readFile(join(process.cwd(), "public", "alumni-template.csv"), "utf8"),
  ]);
  const result = convertFormsCsv(source, template);
  for (const rejected of result.rejected)
    console.error(`Skipped data row ${rejected.row}: ${rejected.reason}`);
  if (result.unmappedHeaders.length)
    console.error(
      `Unmapped populated columns: ${result.unmappedHeaders.join(", ")}`,
    );
  if (!result.count)
    throw new Error(
      "No eligible rows to write. Review the skipped rows in the source CSV.",
    );
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, result.csv, { flag: "wx", mode: 0o600 });
  console.log(
    `Created ${output}: ${result.count} importable rows; ${result.rejected.length} rows skipped.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Conversion failed.");
  process.exitCode = 1;
});
