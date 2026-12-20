import { describe, expect, it } from "vitest";
import {
  MAX_ADD_ITEMS,
  MAX_RANGE_SPAN,
  MAX_SEARCH_NUMBERS,
  buildAddItems,
  canonicalSeriesName,
  extractNumberFromScan,
  extractNumbersFromToken,
  getDuplicateNumbers,
  parseSearchNumbers,
  parseVolumeInput,
  splitNumberInput,
  splitVolumeTokens,
  toAddItems,
  validateAddNumbers,
} from "./add";
import type { CollectionRow } from "./collection";

describe("extractNumberFromScan", () => {
  it("liest reine Nummern und übliche Präfixe", () => {
    expect(extractNumberFromScan("219")).toBe(219);
    expect(extractNumberFromScan("  #219 ")).toBe(219);
    expect(extractNumberFromScan("LTB 219")).toBe(219);
    expect(extractNumberFromScan("LTB-Nr. 219")).toBe(219);
    expect(extractNumberFromScan("ltb nummer 42")).toBe(42);
  });

  it("liest die Nummer aus Band-URLs", () => {
    expect(
      extractNumberFromScan("https://www.lustiges-taschenbuch.de/ausgaben/band-219"),
    ).toBe(219);
    expect(extractNumberFromScan("/nebenreihen/spezial/band-133")).toBe(133);
  });

  it("lehnt fremde Payloads ab, statt eine Nummer zu raten", () => {
    expect(extractNumberFromScan("")).toBeNull();
    expect(extractNumberFromScan("978-3-7704-0000-0")).toBeNull();
    expect(extractNumberFromScan("https://example.test/shop")).toBeNull();
    expect(extractNumberFromScan("0")).toBeNull();
    expect(extractNumberFromScan("123456")).toBeNull();
  });
});

describe("extractNumbersFromToken", () => {
  it("liest Bereiche mit Bindestrich, Leerraum, Präfix und #", () => {
    const expected = Array.from({ length: 11 }, (_, index) => 120 + index);

    expect(extractNumbersFromToken("120-130")).toEqual(expected);
    expect(extractNumbersFromToken("120 – 130")).toEqual(expected);
    expect(extractNumbersFromToken("LTB 120-130")).toEqual(expected);
    expect(extractNumbersFromToken("#120-130")).toEqual(expected);
  });

  it("liest weiterhin einzelne Nummern", () => {
    expect(extractNumbersFromToken("219")).toEqual([219]);
    expect(extractNumbersFromToken("LTB 219")).toEqual([219]);
  });

  it("lehnt absteigende, zu lange und fremde Bereiche ab", () => {
    expect(MAX_RANGE_SPAN).toBe(MAX_ADD_ITEMS);
    expect(extractNumbersFromToken("130-120")).toBeNull();
    expect(extractNumbersFromToken("978-3-7704-0000-0")).toBeNull();
    expect(extractNumbersFromToken("12-13-14")).toBeNull();
    expect(extractNumbersFromToken("1-201")).toBeNull();
    expect(extractNumbersFromToken("abc")).toBeNull();
  });
});

describe("parseVolumeInput", () => {
  it("trennt mehrere Nummern an Komma, Semikolon und Leerzeichen", () => {
    expect(parseVolumeInput("12, 13;14")).toEqual([12, 13, 14]);
    expect(parseVolumeInput("LTB 1   LTB 2")).toEqual([1, 2]);
  });

  it("ignoriert ungültige Teile", () => {
    expect(parseVolumeInput("12, abc, 13")).toEqual([12, 13]);
    expect(parseVolumeInput("   ")).toEqual([]);
  });

  it("expandiert Bereiche zwischen Nummern", () => {
    expect(parseVolumeInput("12, 120-123")).toEqual([12, 120, 121, 122, 123]);
    expect(parseVolumeInput("120 - 123")).toEqual([120, 121, 122, 123]);
  });
});

describe("validateAddNumbers", () => {
  it("erlaubt viele Nummern inklusive Duplikaten", () => {
    expect(validateAddNumbers([219]).ok).toBe(true);
    expect(validateAddNumbers([219, 219]).ok).toBe(true);
    expect(validateAddNumbers([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).ok).toBe(true);
  });

  it("meldet die konkreten Grenzverletzungen", () => {
    expect(validateAddNumbers([]).error).toBe("empty");
    expect(
      validateAddNumbers(Array.from({ length: MAX_ADD_ITEMS + 1 }, (_, i) => i + 1))
        .error,
    ).toBe("too-many");
    expect(validateAddNumbers([1.5]).error).toBe("invalid-number");
    expect(validateAddNumbers([0]).error).toBe("number-out-of-range");
  });

  it("hält die Obergrenze aus der Konstante ein", () => {
    const numbers = Array.from({ length: MAX_ADD_ITEMS + 1 }, (_, index) => index + 1);

    expect(validateAddNumbers(numbers, MAX_ADD_ITEMS).error).toBe("too-many");
  });
});

describe("canonicalSeriesName", () => {
  const known = ["LTB Phantomias Collection", "LTB Ultimate Phantomias"];

  it("loest bekannte Kurzformen auf die offiziellen Namen auf", () => {
    expect(canonicalSeriesName("Phantomias Collection", known)).toBe(
      "LTB Phantomias Collection",
    );
    expect(canonicalSeriesName("  premium+ ", known)).toBe("LTB Premium +");
    expect(canonicalSeriesName("young", known)).toBe("LTB Young Comics");
  });

  it("uebernimmt bekannte Namen unabhaengig von der Schreibweise", () => {
    expect(canonicalSeriesName("ltb phantomias collection", known)).toBe(
      "LTB Phantomias Collection",
    );
  });

  it("laesst neue Namen stehen und normalisiert Leerraum", () => {
    expect(canonicalSeriesName("  Neue   Reihe  ", known)).toBe("Neue Reihe");
    expect(canonicalSeriesName("   ", known)).toBe("");
  });
});

describe("splitNumberInput", () => {
  it("trennt an Komma, Semikolon und Zeilenumbruch, aber nicht an Leerzeichen", () => {
    expect(splitNumberInput("219, 220;221\n222")).toEqual([
      "219",
      "220",
      "221",
      "222",
    ]);
    expect(splitNumberInput("LTB 219")).toEqual(["LTB 219"]);
  });
});

describe("splitVolumeTokens", () => {
  it("zieht Leerraum um einen Range-Bindestrich zusammen", () => {
    expect(splitVolumeTokens("120 - 130")).toEqual(["120-130"]);
    expect(splitVolumeTokens("12, 120 – 123; 130")).toEqual([
      "12",
      "120-123",
      "130",
    ]);
  });

  it("lässt Bindestriche ohne Ziffern davor und danach unberührt", () => {
    expect(splitVolumeTokens("LTB-Nr. 219")).toEqual(["LTB-Nr.", "219"]);
  });

  it("führt reine Präfixe mit der nächsten Nummer zusammen", () => {
    expect(splitVolumeTokens("LTB 219")).toEqual(["LTB 219"]);
    expect(splitVolumeTokens("LTB 120-130, 140")).toEqual([
      "LTB 120-130",
      "140",
    ]);
    expect(splitVolumeTokens("# 219")).toEqual(["#219"]);
    expect(splitVolumeTokens("LTB Nr. 219")).toEqual(["LTB Nr. 219"]);
  });
});

describe("parseSearchNumbers", () => {
  it("begrenzt die Suche weiterhin auf drei Eingaben", () => {
    const parsed = parseSearchNumbers("1, 2, 3, 4");

    expect(MAX_SEARCH_NUMBERS).toBe(3);
    expect(parsed?.numbers).toEqual([1, 2, 3]);
    expect(parsed?.groups).toHaveLength(3);
    expect(parsed?.tooMany).toBe(true);
  });
});

describe("getDuplicateNumbers", () => {
  const rows: CollectionRow[] = [
    { number: 219, containedIn: "MM 4" },
    { number: 219, containedIn: null },
    { number: 13, containedIn: null },
    { number: 31, containedIn: "Mammut 159" },
  ];

  it("liefert nur Nummern mit mindestens zwei Zeilen", () => {
    const duplicates = getDuplicateNumbers(rows);

    expect([...duplicates.entries()]).toEqual([[219, 2]]);
    expect(duplicates.get(13)).toBeUndefined();
  });

  it("verträgt eine leere Sammlung", () => {
    expect(getDuplicateNumbers([]).size).toBe(0);
  });
});

describe("buildAddItems", () => {
  it("lässt die Notiz an ihrer Zeile, auch wenn dazwischen eine Zeile leer ist", () => {
    expect(
      buildAddItems([
        { number: null, note: "" },
        { number: 219, note: "Zweites Exemplar" },
      ]),
    ).toEqual([{ number: 219, containedIn: "Zweites Exemplar" }]);
  });

  it("verwirft Notizen aus leeren Zeilen nicht auf die falsche Nummer", () => {
    expect(
      buildAddItems([
        { number: 12, note: "" },
        { number: null, note: "Notiz ohne Nummer" },
        { number: 13, note: "Mammut 159" },
      ]),
    ).toEqual([
      { number: 12, containedIn: null },
      { number: 13, containedIn: "Mammut 159" },
    ]);
  });

  it("trimmt Notizen und macht leere Notizen zu null", () => {
    expect(buildAddItems([{ number: 7, note: "  " }])).toEqual([
      { number: 7, containedIn: null },
    ]);
  });
});

describe("parseSearchNumbers", () => {
  it("erkennt zwei und drei Nummern", () => {
    expect(parseSearchNumbers("12, 13")).toEqual({
      numbers: [12, 13],
      groups: [
        { start: 12, end: 12, numbers: [12] },
        { start: 13, end: 13, numbers: [13] },
      ],
      invalid: [],
      tooMany: false,
    });
    expect(parseSearchNumbers(" 12  13,14 ")).toEqual({
      numbers: [12, 13, 14],
      groups: [
        { start: 12, end: 12, numbers: [12] },
        { start: 13, end: 13, numbers: [13] },
        { start: 14, end: 14, numbers: [14] },
      ],
      invalid: [],
      tooMany: false,
    });
  });

  it("behaelt die ersten drei Eingaben und meldet zu viele", () => {
    expect(parseSearchNumbers("12, 13, 14, 15")).toEqual({
      numbers: [12, 13, 14],
      groups: [
        { start: 12, end: 12, numbers: [12] },
        { start: 13, end: 13, numbers: [13] },
        { start: 14, end: 14, numbers: [14] },
      ],
      invalid: [],
      tooMany: true,
    });
  });

  it("nennt Ziffernfolgen ausserhalb des Bereichs", () => {
    expect(parseSearchNumbers("0, 12, 100000")).toEqual({
      numbers: [12],
      groups: [{ start: 12, end: 12, numbers: [12] }],
      invalid: ["0", "100000"],
      tooMany: false,
    });
  });

  it("liest eine einzelne Range bereits als Mehrfach-Suche", () => {
    const parsed = parseSearchNumbers("120-130");

    expect(parsed?.numbers).toHaveLength(11);
    expect(parsed?.numbers[0]).toBe(120);
    expect(parsed?.numbers[10]).toBe(130);
    expect(parsed?.groups).toEqual([
      {
        start: 120,
        end: 130,
        numbers: Array.from({ length: 11 }, (_, index) => 120 + index),
      },
    ]);
    expect(parsed?.tooMany).toBe(false);
    expect(parseSearchNumbers("120-120")?.groups).toEqual([
      { start: 120, end: 120, numbers: [120] },
    ]);
  });

  it("liest Bereiche mit Leerraum, Präfix und #", () => {
    expect(parseSearchNumbers("120 - 130")?.numbers).toHaveLength(11);
    expect(parseSearchNumbers("LTB 120-130")?.numbers).toHaveLength(11);
    expect(parseSearchNumbers("#120-130")?.numbers).toHaveLength(11);
  });

  it("liest ein Präfix auch neben weiteren Eingaben", () => {
    const parsed = parseSearchNumbers("LTB 120-130, 140");

    expect(parsed?.groups).toHaveLength(2);
    expect(parsed?.numbers).toHaveLength(12);
    expect(parsed?.tooMany).toBe(false);
  });

  it("zählt eine Range als eine Eingabe neben weiteren Nummern", () => {
    const parsed = parseSearchNumbers("120-130, 135");

    expect(parsed?.groups).toHaveLength(2);
    expect(parsed?.groups[1]).toEqual({
      start: 135,
      end: 135,
      numbers: [135],
    });
    expect(parsed?.numbers).toHaveLength(12);
    expect(parsed?.tooMany).toBe(false);
  });

  it("meldet nicht parsebare Bereiche als ungültig statt als Textsuche", () => {
    expect(parseSearchNumbers("0-5, 12")).toEqual({
      numbers: [12],
      groups: [{ start: 12, end: 12, numbers: [12] }],
      invalid: ["0-5"],
      tooMany: false,
    });
    expect(parseSearchNumbers("130-120, 12")?.invalid).toEqual(["130-120"]);
  });

  it("begrenzt die Gesamtzahl der expandierten Nummern", () => {
    const parsed = parseSearchNumbers("1-200, 201-400");

    expect(parsed?.tooMany).toBe(true);
    expect(parsed?.numbers).toHaveLength(MAX_ADD_ITEMS);
    expect(parsed?.groups).toHaveLength(1);
  });

  it("laesst Textsuche und einzelne Nummern unangetastet", () => {
    expect(parseSearchNumbers("Micky 219")).toBeNull();
    expect(parseSearchNumbers("219")).toBeNull();
    expect(parseSearchNumbers("219, Micky")).toBeNull();
  });
});

describe("toAddItems", () => {
  it("übernimmt Notizen und macht leere Notizen zu null", () => {
    expect(toAddItems([219, 13], [" MM 4 ", "  "])).toEqual([
      { number: 219, containedIn: "MM 4" },
      { number: 13, containedIn: null },
    ]);
  });
});
