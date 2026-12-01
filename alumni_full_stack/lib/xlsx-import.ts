import readExcelFile from "read-excel-file/node";
import { Open } from "unzipper-esm";
import { HttpError } from "./auth";
import { encodeCsvRow, prepareAlumniImport } from "./forms-csv";

export async function prepareXlsxImport(data: Buffer, template: string) {
  let sheets: Awaited<ReturnType<typeof readExcelFile>>;
  try {
    const archive = await Open.buffer(data);
    if (archive.files.length > 1000) throw new HttpError(400, "Excel workbook contains too many files.");
    let expandedSize = 0;
    for (const entry of archive.files) {
      if (entry.type !== "File") continue;
      for await (const chunk of entry.stream()) {
        expandedSize += chunk.length;
        if (expandedSize > 50_000_000) throw new HttpError(400, "Expanded Excel workbook exceeds 50 MB.");
      }
    }
    sheets = await readExcelFile(data);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "Unable to read the Excel workbook. Choose a valid .xlsx file.");
  }
  if (sheets.length !== 1) {
    throw new HttpError(400, "The Excel workbook must contain exactly one worksheet.");
  }
  if (sheets[0].data.length > 5001) {
    throw new HttpError(400, "Upload between 1 and 5,000 alumni per file.");
  }
  const csv = sheets[0].data.map((row) => encodeCsvRow(row.map((cell) => {
    if (cell === null) return "";
    return cell instanceof Date ? cell.toISOString() : String(cell);
  }))).join("\r\n");
  return prepareAlumniImport(csv, template);
}