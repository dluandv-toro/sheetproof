import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escapeCsvCell, serializeCsv } from "./csv.ts";

describe("CSV export serializer (UTF-8 BOM + formula-injection guard)", () => {
  it("prefixes UTF-8 BOM and preserves Vietnamese accents and CRLF", () => {
    const out = serializeCsv(
      ["Khách hàng", "Doanh thu"],
      [["Nguyễn Văn Đức", 1250000]],
    );
    assert.equal(out.startsWith("\uFEFF"), true);
    assert.equal(out, "\uFEFFKhách hàng,Doanh thu\r\nNguyễn Văn Đức,1250000");
  });

  it("escapes commas, quotes, and newlines per RFC 4180", () => {
    assert.equal(escapeCsvCell('Mì "Hảo Hảo", gói'), '"Mì ""Hảo Hảo"", gói"');
    assert.equal(escapeCsvCell("Dòng 1\nDòng 2"), '"Dòng 1\nDòng 2"');
  });

  it("neutralizes formula-injection strings without breaking negative numbers", () => {
    assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
    assert.equal(escapeCsvCell("+1+2"), "'+1+2");
    assert.equal(escapeCsvCell("-2+3"), "'-2+3");
    assert.equal(escapeCsvCell("@HYPERLINK"), "'@HYPERLINK");
    assert.equal(escapeCsvCell("\t=cmd"), "'\t=cmd");
    // Real JS numeric negatives remain numeric
    assert.equal(escapeCsvCell(-0.11), "-0.11");
    assert.equal(escapeCsvCell(-150000), "-150000");
    assert.equal(escapeCsvCell(null), "");
    assert.equal(escapeCsvCell(undefined), "");
    assert.equal(escapeCsvCell(Number.NaN), "");
  });
});
