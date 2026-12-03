"use client";
import { useState } from "react";
import Icon from "./ui-icon";
import { number, type ImportRecord, type Preview } from "@/lib/client-types";
export default function ImportsView({
  file,
  preview,
  imports,
  busy,
  setFile,
  setPreview,
  setError,
  importCsv,
}: {
  file: File | null;
  preview: Preview | null;
  imports: ImportRecord[];
  busy: boolean;
  setFile: (f: File | null) => void;
  setPreview: (p: Preview | null) => void;
  setError: (s: string) => void;
  importCsv: (commit: boolean, acceptConversionWarnings?: boolean) => void;
}) {
  const [acknowledgedPreview, setAcknowledgedPreview] = useState<Preview | null>(null);
  const hasConversionWarnings = Boolean(preview?.conversion && (
    preview.conversion.rejected.length || preview.conversion.unmappedHeaders.length
  ));
  return (
    <div className="admin-layout">
      <section className="surface admin-panel">
        <h2>Import alumni from CSV or XLSX</h2>
        <p>
          Upload a template or Microsoft Forms CSV or single-sheet .xlsx file,
          up to 5,000 rows in a file under 2 MB.
        </p>
        <a href="/alumni-template.csv" download className="template-link">
          Download CSV template
        </a>
        <div className="upload-area">
          <Icon name="upload" />
          <label>
            Choose your CSV or XLSX file
            <input
              key={file?.name ?? "empty"}
              type="file"
              name="csv"
              accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPreview(null);
                setError("");
              }}
            />
          </label>
          <small>
            {file
              ? file.name
              : "Required: first_name, last_name, email, storage_consent"}
          </small>
        </div>
        <div className="import-note">
          <strong>Existing emails update matching alumni.</strong>
          <p>
            Imported records replace matching alumni data. Missing optional
            columns clear those fields, including education and optional
            visibility preferences.
          </p>
          <p>A storage consent answer of No deletes any matching alumni record.</p>
        </div>
        <details className="import-note">
          <summary>Import columns and multiple answers</summary>
          <p>Only these two columns accept semicolon-separated answers:</p>
          <ul>
            <li>
              Areas of Professional Expertise or Interest (
              <code>expertise</code>): Software Engineering; Cybersecurity; Web
              development
            </li>
            <li>
              Supporting WSU (<code>opportunities</code>): Sponsor a Senior
              Design or Capstone project; Participate in a career fair
            </li>
          </ul>
        </details>

        <button
          className="primary"
          disabled={!file || busy}
          onClick={() => importCsv(false)}
        >
          {busy ? "Checking…" : "Validate & preview"}
        </button>
        {preview ? (
          <div className="preview" aria-live="polite">
            <h3>{number.format(preview.count)} valid rows</h3>
            {preview.withdrawalCount ? (
              <p role="status">
                {number.format(preview.withdrawalCount)} email(s) declined storage consent.
                Confirming this import will permanently delete any matching records.
              </p>
            ) : null}
            {preview.conversion ? <p>Microsoft Forms columns were converted automatically.</p> : null}
            {preview.conversion?.rejected.length ? (
              <div>
                <strong>Skipped responses:</strong>
                <ul>
                  {preview.conversion.rejected.map((item) => (
                    <li key={item.row}>Data row {item.row}: {item.reason}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {preview.conversion?.unmappedHeaders.length ? (
              <p>Populated columns not imported: {preview.conversion.unmappedHeaders.join(", ")}</p>
            ) : null}
            {preview.preview.length ? <p>First {preview.preview.length} records:</p> : null}
            <ul>
              {preview.preview.map((row) => (
                <li key={row.email}>
                  <strong>
                    {row.first_name} {row.last_name}
                  </strong>
                  <span>
                    {row.email} / {row.current_company || "No company"}
                  </span>
                </li>
              ))}
            </ul>
            {hasConversionWarnings ? (
              <label>
                <input
                  type="checkbox"
                  checked={acknowledgedPreview === preview}
                  onChange={(event) => setAcknowledgedPreview(event.target.checked ? preview : null)}
                />
                I reviewed the skipped responses and columns not imported.
              </label>
            ) : null}
            <button
              className="primary"
              disabled={busy || (!preview.count && !preview.withdrawalCount) || (hasConversionWarnings && acknowledgedPreview !== preview)}
              onClick={() => importCsv(true, acknowledgedPreview === preview)}
            >
              {busy
                ? "Importing…"
                : preview.withdrawalCount
                  ? "Confirm import and apply deletions"
                  : `Import ${number.format(preview.count)} alumni`}
            </button>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              Cancel
            </button>
          </div>
        ) : null}
      </section>
      <section className="surface admin-panel">
        <h2>Recent imports</h2>
        {imports.length ? (
          <ul className="history-list">
            {imports.map((item) => (
              <li key={item.id}>
                <strong>{item.filename}</strong>
                <span>
                  {number.format(item.row_count)} alumni ·{" "}
                  {item.name ?? "Former administrator"}
                </span>
                <small>
                  {new Intl.DateTimeFormat("en-US", {
                    dateStyle: "medium",
                  }).format(new Date(item.created_at))}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p>No imports yet. Your first upload will appear here.</p>
        )}
      </section>
    </div>
  );
}
