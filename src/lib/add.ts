/**
 * Reine Helfer für das Erfassen von Bänden: Eingabe parsen, Scan-Payload
 * auswerten und Duplikate zählen. Bewusst ohne UI, damit es testbar bleibt.
 */
import type { CollectionRow } from "./collection";

/** Obergrenze pro Anlege-Vorgang; bewusst hoch, damit Bulk-Eingaben nicht brechen. */
export const MAX_ADD_ITEMS = 200;
/** Die Suche bleibt bei drei Eingaben, damit die Trefferleiste lesbar bleibt. */
export const MAX_SEARCH_NUMBERS = 3;
export const MAX_VOLUME_NUMBER = 99999;
/**
 * Obergrenze für eine Range ("1-200"): schützt die Oberfläche davor, aus
 * "1-99999" zehntausende Zeilen zu bauen.
 */
export const MAX_RANGE_SPAN = MAX_ADD_ITEMS;

export type AddValidationError =
  | "empty"
  | "too-many"
  | "invalid-number"
  | "number-out-of-range";

export interface AddValidation {
  ok: boolean;
  numbers: number[];
  error: AddValidationError | null;
}

/**
 * Liest eine Nummer aus einem Scan-Payload. Unterstützt:
 * - reine Ziffern ("219")
 * - Präfixe wie "LTB 219", "LTB-Nr. 219", "#219"
 * - URLs mit der Nummer am Ende ("https://…/band-219")
 *
 * Alles andere (z. B. eine ISBN/EAN-13) ergibt `null`: Die Nummer wäre sonst
 * geraten, und ein falsch erfasster Band ist schlimmer als kein Treffer.
 */
export function extractNumberFromScan(payload: string): number | null {
  const trimmed = payload.trim();

  if (trimmed === "") {
    return null;
  }

  const direct = /^(?:ltb[\s\-–]*(?:nr\.?|nummer)?[\s\-–]*)?#?(\d{1,5})$/i.exec(
    trimmed,
  );

  if (direct !== null) {
    return toVolumeNumber(direct[1]);
  }

  const url = /(?:^|\/)(?:band|ltb)[-_ ]?(\d{1,5})\/?$/i.exec(trimmed);

  if (url !== null) {
    return toVolumeNumber(url[1]);
  }

  return null;
}

function toVolumeNumber(raw: string): number | null {
  const number = Number.parseInt(raw, 10);

  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_VOLUME_NUMBER) {
    return null;
  }

  return number;
}

/**
 * Normalisiert Leerraum um einen Bindestrich zwischen Ziffern ("120 - 130"
 * wird "120-130"). "LTB-Nr. 219" bleibt unberührt, weil dort keine Ziffern am
 * Bindestrich stehen.
 */
function joinRangeSeparators(text: string): string {
  return text.replace(/(\d)\s*[-–]\s*(?=\d)/g, "$1-");
}

/**
 * Liest ein Token als einzelne Nummer oder als Range. "120-130", "120 – 130"
 * und "LTB 120-130" ergeben [120, …, 130]; alles andere ergibt `null`.
 * Absteigende Ranges ("130-120") werden bewusst nicht still getauscht.
 */
export function extractNumbersFromToken(token: string): number[] | null {
  const single = extractNumberFromScan(token);

  if (single !== null) {
    return [single];
  }

  const match =
    /^(?:ltb[\s\-–]*(?:nr\.?|nummer)?[\s\-–]*)?#?(\d{1,5})\s*[-–]\s*(\d{1,5})$/i.exec(
      token.trim(),
    );

  if (match === null) {
    return null;
  }

  const start = toVolumeNumber(match[1]);
  const end = toVolumeNumber(match[2]);

  if (
    start === null ||
    end === null ||
    start > end ||
    end - start + 1 > MAX_RANGE_SPAN
  ) {
    return null;
  }

  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

/**
 * Teilt eine Eingabe in Tokens für die Nummern-Erfassung. "120 - 130" bleibt
 * als Range zusammen; getrennt wird an Komma, Semikolon und Leerraum.
 */
export function splitVolumeTokens(text: string): string[] {
  return joinRangeSeparators(text)
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/**
 * Parst eine Texteingabe. Kommas, Semikolons, Leerzeichen und Zeilenumbrüche
 * trennen mehrere Nummern; "LTB 219", "#219" und Ranges ("120-130") sind
 * erlaubt.
 */
export function parseVolumeInput(text: string): number[] {
  const numbers: number[] = [];

  for (const part of splitVolumeTokens(text)) {
    numbers.push(...(extractNumbersFromToken(part) ?? []));
  }

  return numbers;
}

export interface SearchNumberGroup {
  /** Erste Nummer der Eingabe. */
  start: number;
  /** Letzte Nummer; bei einer Einzelnummer gleich {@link start}. */
  end: number;
  /** Alle Nummern der Eingabe, bei einer Range expandiert. */
  numbers: number[];
}

export interface SearchNumbers {
  /** Alle Nummern der Suche (für Filter und "Alle hinzufügen"). */
  numbers: number[];
  /** Eine Gruppe je Eingabe (Nummer oder Range) für die Trefferleiste. */
  groups: SearchNumberGroup[];
  /** Ziffernfolgen ausserhalb von 1..{@link MAX_VOLUME_NUMBER}. */
  invalid: string[];
  /** true, wenn mehr als {@link MAX_SEARCH_NUMBERS} Eingaben kamen. */
  tooMany: boolean;
}

function toSearchGroup(numbers: number[]): SearchNumberGroup {
  return {
    start: numbers[0],
    end: numbers[numbers.length - 1],
    numbers,
  };
}

/** Zahl mit Bindestrich (auch mit Leerraum): sieht aus wie eine Range. */
function looksLikeRange(part: string): boolean {
  return /^\D*\d+\s*[-–]\s*\d+/.test(part);
}

/**
 * Erkennt eine Suche nach mehreren Nummern oder Bereichen ("12, 13 14",
 * "120-130"). Eine Range zählt als eine Eingabe; die Suche bleibt bei
 * {@link MAX_SEARCH_NUMBERS} Eingaben und {@link MAX_ADD_ITEMS} Nummern.
 * Nicht-numerische Teile machen daraus eine normale Textsuche (`null`).
 * Eine einzelne Nummer ist Sache der exakten Trefferleiste.
 */
export function parseSearchNumbers(query: string): SearchNumbers | null {
  const trimmed = query.trim();

  if (trimmed === "") {
    return null;
  }

  // Eine einzelne Range ist bereits eine Mehrfach-Suche (auch "LTB 120-130").
  const whole = extractNumbersFromToken(trimmed);

  if (whole !== null && (whole.length > 1 || looksLikeRange(trimmed))) {
    return {
      numbers: whole,
      groups: [toSearchGroup(whole)],
      invalid: [],
      tooMany: false,
    };
  }

  const parts = joinRangeSeparators(trimmed)
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");

  if (parts.length < 2) {
    if (parts.length === 1 && looksLikeRange(parts[0])) {
      return { numbers: [], groups: [], invalid: [parts[0]], tooMany: false };
    }

    return null;
  }

  const groups: SearchNumberGroup[] = [];
  const invalid: string[] = [];
  let tooMany = false;
  let total = 0;

  for (const part of parts) {
    const numbers = extractNumbersFromToken(part);

    if (numbers === null) {
      if (/^\d+$/.test(part) || looksLikeRange(part)) {
        invalid.push(part);
      } else {
        return null;
      }

      continue;
    }

    if (
      groups.length >= MAX_SEARCH_NUMBERS ||
      total + numbers.length > MAX_ADD_ITEMS
    ) {
      tooMany = true;
      continue;
    }

    groups.push(toSearchGroup(numbers));
    total += numbers.length;
  }

  return {
    numbers: groups.flatMap((group) => group.numbers),
    groups,
    invalid,
    tooMany,
  };
}

export function validateAddNumbers(
  numbers: readonly number[],
  limit: number = MAX_ADD_ITEMS,
): AddValidation {
  if (numbers.length === 0) {
    return { ok: false, numbers: [], error: "empty" };
  }

  if (numbers.length > limit) {
    return { ok: false, numbers: [...numbers], error: "too-many" };
  }

  for (const number of numbers) {
    if (!Number.isFinite(number) || !Number.isInteger(number)) {
      return { ok: false, numbers: [...numbers], error: "invalid-number" };
    }

    if (number < 1 || number > MAX_VOLUME_NUMBER) {
      return { ok: false, numbers: [...numbers], error: "number-out-of-range" };
    }
  }

  return { ok: true, numbers: [...numbers], error: null };
}

/** Anzahl der Exemplare je Nummer; nur Nummern mit mehr als einer Zeile. */
export function getDuplicateNumbers(
  rows: readonly CollectionRow[],
): Map<number, number> {
  const counts = new Map<number, number>();

  for (const row of rows) {
    counts.set(row.number, (counts.get(row.number) ?? 0) + 1);
  }

  for (const [number, count] of counts) {
    if (count < 2) {
      counts.delete(number);
    }
  }

  return counts;
}

/**
 * Frühere bzw. abgekürzte Reihennamen -> offizielle Schreibweise. Die Liste ist
 * die Obermenge für Eingaben im Dialog; die Datenbank-Migration
 * (`SERIES_RENAMES` in `api/src/Store.php`) deckt die dort gespeicherten
 * Altnamen exakt ab.
 */
export const SERIES_ALIASES: Record<string, string> = {
  "enten edition": "LTB Enten-Edition",
  "ltb-premium": "LTB Premium",
  "premium+": "LTB Premium +",
  "ultimativer phantomias": "LTB Ultimate Phantomias",
  "ultimate phantomias": "LTB Ultimate Phantomias",
  young: "LTB Young Comics",
  "young comics": "LTB Young Comics",
  halloween: "LTB Halloween",
  "ltb-history": "LTB History",
  "phantomias collection": "LTB Phantomias Collection",
  "entenhausens unterwelt": "Entenhausens Unterwelt",
  "ltb sonderedition – entenhausens unterwelt": "Entenhausens Unterwelt",
  "ltb sonderedition - entenhausens unterwelt": "Entenhausens Unterwelt",
  "sonderedition – entenhausens unterwelt": "Entenhausens Unterwelt",
  "sonderedition - entenhausens unterwelt": "Entenhausens Unterwelt",
  "sonderedition entenhausens unterwelt": "Entenhausens Unterwelt",
};

/**
 * Bringt eine Eingabe auf den offiziellen Reihennamen. Bekannte Namen werden
 * ohne Rücksicht auf Groß-/Kleinschreibung übernommen; unbekannte Namen
 * bleiben (getrimmt) erhalten, damit neue Reihen möglich sind.
 */
export function canonicalSeriesName(
  value: string,
  known: readonly string[] = [],
): string {
  const normalized = value.trim().replace(/\s+/g, " ");

  if (normalized === "") {
    return "";
  }

  const candidate = SERIES_ALIASES[normalized.toLowerCase()] ?? normalized;

  return (
    known.find((name) => name.toLowerCase() === candidate.toLowerCase()) ??
    candidate
  );
}

/**
 * Teilt eine Dialogzeile an Komma, Semikolon oder Zeilenumbruch. Leerzeichen
 * bleiben Teil eines Tokens, damit "LTB 219" zusammenbleibt.
 */
export function splitNumberInput(text: string): string[] {
  return text
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

export interface AddItem {
  number: number;
  containedIn: string | null;
}

export interface AddRowInput {
  /** `null`, wenn die Zeile leer oder ungültig ist. */
  number: number | null;
  note: string;
}

/**
 * Baut die API-Einträge aus den Dialogzeilen. Leere Zeilen werden
 * übersprungen; die Notiz bleibt an ihrer Zeile — auch wenn dazwischen eine
 * Zeile leer ist.
 */
export function buildAddItems(rows: readonly AddRowInput[]): AddItem[] {
  return rows
    .filter(
      (row): row is AddRowInput & { number: number } => row.number !== null,
    )
    .map((row) => {
      const note = row.note.trim();

      return { number: row.number, containedIn: note === "" ? null : note };
    });
}

export function toAddItems(
  numbers: readonly number[],
  notes: readonly string[] = [],
): AddItem[] {
  return numbers.map((number, index) => {
    const note = notes[index]?.trim() ?? "";

    return { number, containedIn: note === "" ? null : note };
  });
}
