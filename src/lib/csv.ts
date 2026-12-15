export type CsvRow = Record<string, string | number | null | undefined>;

function cell(value: string | number | null | undefined) {
  if (value == null) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(rows: CsvRow[]) {
  const headers = [
    "sku",
    "name",
    "warehouse",
    "family",
    "section",
    "section_label",
    "base",
    "condition",
    "grade",
    "product_type",
    "finish",
    "length",
    "units_on_hand",
    "unit",
  ];
  const lines = [headers.join(",")];
  for (const row of rows) lines.push(headers.map((header) => cell(row[header])).join(","));
  return `${lines.join("\n")}\n`;
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
