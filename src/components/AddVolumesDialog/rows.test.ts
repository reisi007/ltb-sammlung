import { describe, expect, it } from "vitest";
import { createRow, expandRows, parseRows } from "./rows";

describe("expandRows", () => {
  it("teilt einen Bereich in eine Zeile pro Band auf", () => {
    const rows = expandRows([createRow("120-122", "Mammut 1")]);

    expect(rows.map((row) => row.value)).toEqual(["120", "121", "122"]);
    expect(rows.map((row) => row.note)).toEqual(["Mammut 1", "", ""]);
  });

  it("lässt eine einzelne Nummer mit ihrem Originaltext stehen", () => {
    const row = createRow("LTB 219", "MM 4");

    expect(expandRows([row])).toEqual([row]);
  });

  it("teilt eine Range mit nur einem Band auf seine Nummer", () => {
    const rows = expandRows([createRow("120-120")]);

    expect(rows.map((row) => row.value)).toEqual(["120"]);
  });

  it("behält ungültige Tokens als Zeile sichtbar", () => {
    const rows = expandRows([createRow("120-122, abc")]);

    expect(rows.map((row) => row.value)).toEqual(["120", "121", "122", "abc"]);
    expect(rows.map((row) => row.note)).toEqual(["", "", "", ""]);
  });

  it("legt die Notiz nur an die erste aufgeweitete Zeile", () => {
    const rows = expandRows([createRow("12, 120-121", "Erste")]);

    expect(rows.map((row) => row.value)).toEqual(["12", "120", "121"]);
    expect(rows.map((row) => row.note)).toEqual(["Erste", "", ""]);
  });
});

describe("parseRows", () => {
  it("liest einen Bereich als alle Nummern", () => {
    const parsed = parseRows([createRow("120-122")]);

    expect(parsed[0]?.numbers).toEqual([120, 121, 122]);
    expect(parsed[0]?.invalid).toBe(false);
  });

  it("markiert nicht lesbare Tokens als ungültig", () => {
    const parsed = parseRows([createRow("120-130-140")]);

    expect(parsed[0]?.numbers).toEqual([]);
    expect(parsed[0]?.invalid).toBe(true);
  });

  it("sammelt gültige Nummern trotz ungültiger Teile", () => {
    const parsed = parseRows([createRow("12, abc, 120-121")]);

    expect(parsed[0]?.numbers).toEqual([12, 120, 121]);
    expect(parsed[0]?.invalid).toBe(true);
  });
});
