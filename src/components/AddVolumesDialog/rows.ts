import {
  extractNumberFromScan,
  extractNumbersFromToken,
  splitNumberInput,
} from "../../lib/add";

export interface AddRowState {
  id: number;
  value: string;
  note: string;
}

export interface ParsedRow {
  row: AddRowState;
  numbers: number[];
  invalid: boolean;
}

let nextRowId = 1;

export function createRow(value = "", note = ""): AddRowState {
  return { id: nextRowId++, value, note };
}

/**
 * Liest ein Token als Range, wenn es mehr als eine Nummer ergibt. Eine
 * einzelne Nummer ("219", "LTB 219") bleibt unverändert, damit der
 * Originaltext erhalten bleibt; "120-120" wird trotzdem zu "120".
 */
function expandToken(token: string): number[] | null {
  const numbers = extractNumbersFromToken(token);

  if (numbers === null) {
    return null;
  }

  const single = extractNumberFromScan(token);

  return numbers.length > 1 || single !== numbers[0] ? numbers : null;
}

/**
 * Teilt Zeilen mit mehreren Nummern oder Bereichen in je eine Zeile auf. Die
 * Notiz bleibt an der ersten Nummer; die weiteren starten leer. So bleibt pro
 * Band eine eigene Notiz möglich, auch wenn die Nummern kommagetrennt oder als
 * Bereich ("120-130") eingegeben wurden. Ungültige Tokens bleiben als Zeile
 * sichtbar, damit der Fehler nicht verschwindet.
 */
export function expandRows(rows: AddRowState[]): AddRowState[] {
  const expanded: AddRowState[] = [];
  let changed = false;

  for (const row of rows) {
    const tokens = splitNumberInput(row.value);
    const ranges = tokens.map(expandToken);

    if (tokens.length < 2 && !ranges.some((range) => range !== null)) {
      expanded.push(row);
      continue;
    }

    changed = true;
    let first = true;

    tokens.forEach((token, index) => {
      const range = ranges[index];

      if (range !== null) {
        for (const number of range) {
          expanded.push(createRow(String(number), first ? row.note : ""));
          first = false;
        }

        return;
      }

      expanded.push(createRow(token, first ? row.note : ""));
      first = false;
    });
  }

  return changed ? expanded : rows;
}

export function parseRows(rows: AddRowState[]): ParsedRow[] {
  return rows.map((row) => {
    const tokens = splitNumberInput(row.value);
    const rowNumbers = tokens.map((token) => extractNumbersFromToken(token));

    return {
      row,
      numbers: rowNumbers.flatMap((numbers) => numbers ?? []),
      invalid: rowNumbers.some((numbers) => numbers === null),
    };
  });
}
