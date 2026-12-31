/**
 * Kleiner, abhängigkeitsfreier CSV-Parser für die Google-Sheets-Exporte.
 *
 * Unterstützt Anführungszeichen (inkl. Kommas und Zeilenumbrüchen innerhalb
 * eines Feldes), verdoppelte Anführungszeichen als Escape und CRLF/LF.
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let rowHasQuotedField = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          rowHasQuotedField = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      rowHasQuotedField = false;
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0 || rowHasQuotedField) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}
