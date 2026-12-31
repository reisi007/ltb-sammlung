import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/vitest";
import { expect } from "vitest";
import { parseCsv } from "./csv";

const cell = gen.stringOf(
  gen.constantFrom("a", "ä", "東京", "€", ",", '"', "\r", "\n", " "),
  { minLength: 0, maxLength: 12 },
);
const row = gen.array(cell, { minLength: 1, maxLength: 5 });
const rows = gen.array(row, { minLength: 1, maxLength: 6 });

// A valid CSV producer may quote every cell; this intentionally does so even
// for empty fields, distinguishing an explicit empty record from no record.
function encodeRows(values: string[][], newline: string): string {
  return values.map((fields) => fields.map((value) => `"${value.replaceAll('"', '""')}"`).join(",")).join(newline);
}

propTest(
  "round-trips every explicitly quoted CSV cell and record",
  { seed: 424242, maxRuns: 300, failureDir: "none" },
  property(rows, gen.constantFrom("\n", "\r\n"), gen.bool(), gen.bool(), (values, newline, trailing, bom) => {
    const encoded = (bom ? "\uFEFF" : "") + encodeRows(values, newline) + (trailing ? newline : "");
    expect(parseCsv(encoded)).toEqual(values);
  }),
);
