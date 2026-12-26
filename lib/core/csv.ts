import { parse } from "csv-parse/sync";
import type { RecordData, Input } from "../contract";
import { example } from "./decide";
type Entry = { raw: Record<string, string>; data: RecordData };
export function stage(
  text: string,
  mapping?: Input["mapping"],
  filename?: string,
) {
  if (Buffer.byteLength(text) > 12 * 1024 * 1024)
    throw Error("Choose a CSV under 12 MB.");
  let lines: string[][];
  try {
    lines = parse(text, {
      skip_empty_lines: true,
      bom: true,
      max_record_size: 100_000,
      to: 50002,
    });
  } catch {
    throw Error(
      "Invalid CSV. Check the row lengths, header and quotation marks.",
    );
  }
  const header = lines.shift()?.map((k) => k.trim().toLowerCase());
  if (!header || !lines.length)
    throw Error("Choose a CSV with headers and at least one company row.");
  if (lines.length > 50000)
    throw Error("Split the CSV into files of up to 50,000 records.");
  if (
    header.length > 80 ||
    header.some((k) => !k) ||
    new Set(header).size !== header.length
  )
    throw Error("Use unique, non-empty column names and at most 80 columns.");
  const available = header.filter((k) =>
    ["registration_number", "company_number"].includes(k),
  );
  if (!available.length || (mapping && !available.includes(mapping)))
    throw Error("Missing registration_number column. Check the mapping.");
  if (available.length > 1 && !mapping)
    throw Error(
      "Two registration columns found. Choose the correct mapping before importing.",
    );
  const number = mapping ?? available[0];
  const missing = [
    "company_name",
    "industry_code",
    "jurisdiction",
    "status",
    "source_ref",
    "observed_at",
  ].filter((k) => !header.includes(k));
  if (missing.length)
    throw Error(
      "Missing column(s) " + missing.join(", ") + ". Check the CSV template.",
    );
  const rows = lines.map((values): Entry => {
    const raw = Object.fromEntries(header.map((k, i) => [k, values[i]]));
    return {
      raw,
      data: {
        company_name: raw.company_name,
        registration_number: raw[number],
        industry_code: raw.industry_code,
        jurisdiction: raw.jurisdiction,
        status: raw.status,
        region: raw.region ?? "",
        source_ref: raw.source_ref,
        observed_at: raw.observed_at,
      },
    };
  });
  const origins = new Set(
    rows
      .filter((r) => r.data.source_ref.trim())
      .map((r) => example(r.data.source_ref)),
  );
  if (origins.size > 1 || (filename === "example.csv" && origins.has(false)))
    throw Error("Keep example and actual source rows in separate files.");
  const repair =
    available.length > 1
      ? "Mapping · operator chose " + number
      : number === "company_number"
        ? "Mapping v1 · company_number → registration_number"
        : undefined;
  return {
    rows,
    repair,
    fixture: origins.has(true) || filename === "example.csv",
    mapping: number,
  };
}
