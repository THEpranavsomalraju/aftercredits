/**
 * Reads CSV text into rows of cells.
 *
 * Handles the cases a plain split(",") gets wrong: commas, quotes, and line
 * breaks inside a quoted cell. A doubled quote ("") inside a quoted cell is
 * one quote character.
 */
export function parseCsv(text: string): string[][] {
  // Some files start with an invisible byte-order mark. Drop it.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  // The last line may not end with a line break.
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Drop blank lines.
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

/**
 * Turns CSV text into one object per row, keyed by the header names in
 * lower case. Looking columns up by name means a new or reordered column
 * in the export does not break the import.
 */
export function parseCsvRecords(text: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const names = header.map((h) => h.trim().toLowerCase());
  return rows.map((cells) => {
    const record: Record<string, string> = {};
    names.forEach((name, i) => {
      record[name] = (cells[i] ?? "").trim();
    });
    return record;
  });
}
