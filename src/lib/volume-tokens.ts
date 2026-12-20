/**
 * Zerlegt Nummern-Eingaben in Tokens. Bereiche ("120 - 130") bleiben zusammen,
 * reine Präfixe wandern an das nächste Token, damit "LTB 219" und
 * "LTB 120-130" je ein Token ergeben.
 */

/** "120 - 130" -> "120-130"; "LTB-Nr. 219" bleibt unberührt. */
function joinRangeSeparators(text: string): string {
  return text.replace(/(\d)\s*[-–]\s*(?=\d)/g, "$1-");
}

/** Allein stehende Präfixe, die zur nächsten Nummer gehören. */
const PREFIX = /^(?:ltb|nr\.?|nummer|#)$/i;

/**
 * Teilt eine Eingabe in Tokens für die Nummern-Erfassung. Getrennt wird an
 * Komma, Semikolon und Leerraum; "120 - 130" bleibt als Bereich zusammen.
 * Reine Präfixe ("LTB", "Nr.", "Nummer", "#") werden mit dem nächsten Token
 * zusammengeführt ("LTB 219", "LTB 120-130"); "#" bleibt ohne Leerzeichen
 * ("#219").
 */
export function splitVolumeTokens(text: string): string[] {
  const parts = joinRangeSeparators(text)
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const tokens: string[] = [];
  let prefix = "";

  for (const part of parts) {
    if (PREFIX.test(part)) {
      prefix += part === "#" ? "#" : prefix === "" ? part : ` ${part}`;
      continue;
    }

    if (prefix === "") {
      tokens.push(part);
    } else if (prefix === "#") {
      tokens.push(`#${part}`);
    } else {
      tokens.push(`${prefix} ${part}`);
    }

    prefix = "";
  }

  if (prefix !== "") {
    tokens.push(prefix);
  }

  return tokens;
}
