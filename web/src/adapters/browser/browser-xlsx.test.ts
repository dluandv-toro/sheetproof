import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deflateRawSync } from "node:zlib";
import readXlsxFile from "read-excel-file/node";
import {
  convertParsedSheetsToRawFiles,
  detectHeaderRowIndex,
  escapeCsvField,
  formatXlsxCell,
  MAX_BROWSER_XLSX_ROWS,
  MAX_BROWSER_XLSX_SHEETS,
  normalizeHeaders,
  sheetRowsToCsvBytes,
} from "./browser-xlsx.ts";

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let b = 0; b < 8; b += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(
  files: Array<{ name: string; content: string }>,
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const rawBuf = Buffer.from(file.content, "utf8");
    const compressed = deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, end]);
}

function buildMinimalMultiSheetXlsx(): Buffer {
  return buildStoredZip([
    {
      name: "[Content_Types].xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`,
    },
    {
      name: "_rels/.rels",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Bán hàng" sheetId="1" r:id="rId1"/>
    <sheet name="Danh mục" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    },
    {
      name: "xl/styles.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font/></fonts>
  <fills count="1"><fill/></fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf/></cellStyleXfs>
  <cellXfs count="2">
    <xf/>
    <xf numFmtId="14" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>BÁO CÁO BÁN HÀNG 2025</t></is></c>
    </row>
    <row r="2">
      <c r="A2" t="inlineStr"><is><t>Ngày</t></is></c>
      <c r="B2" t="inlineStr"><is><t>Mã đơn</t></is></c>
      <c r="C2" t="inlineStr"><is><t>Mặt hàng</t></is></c>
      <c r="D2" t="inlineStr"><is><t>Trạng thái</t></is></c>
      <c r="E2" t="inlineStr"><is><t>Thành tiền</t></is></c>
    </row>
    <row r="3">
      <c r="A3" s="1"><v>45689</v></c>
      <c r="B3" t="inlineStr"><is><t>ORD-001</t></is></c>
      <c r="C3" t="inlineStr"><is><t>Cà phê sữa, đá</t></is></c>
      <c r="D3" t="inlineStr"><is><t>đã xong</t></is></c>
      <c r="E3"><v>45000</v></c>
    </row>
    <row r="4">
      <c r="A4" s="1"><v>45931</v></c>
      <c r="B4" t="inlineStr"><is><t>ORD-002</t></is></c>
      <c r="C4" t="inlineStr"><is><t>Trà đào "đặc biệt"</t></is></c>
      <c r="D4" t="inlineStr"><is><t>Hoàn thành</t></is></c>
      <c r="E4"><v>55000</v></c>
    </row>
    <row r="5">
      <c r="A5" t="inlineStr"><is><t>Tổng cộng</t></is></c>
      <c r="E5"><v>100000</v></c>
    </row>
  </sheetData>
</worksheet>`,
    },
    {
      name: "xl/worksheets/sheet2.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>Mã SP</t></is></c>
      <c r="B1" t="inlineStr"><is><t>Tên hàng</t></is></c>
    </row>
    <row r="2">
      <c r="A2" t="inlineStr"><is><t>SP01</t></is></c>
      <c r="B2" t="inlineStr"><is><t>Cà phê sữa</t></is></c>
    </row>
  </sheetData>
</worksheet>`,
    },
  ]);
}

function slugify(name: string, used: Set<string>): string {
  const stem = name.replace(/\.[^.]+$/, "");
  const clean = stem
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  let out = clean || "table";
  let n = 2;
  while (used.has(out)) {
    out = `${clean}_${n}`;
    n += 1;
  }
  used.add(out);
  return out;
}

describe("browser-xlsx pure helpers", () => {
  it("skips Vietnamese title banner row when detecting headers", () => {
    const idx = detectHeaderRowIndex([
      ["BÁO CÁO BÁN HÀNG"],
      [null, null],
      ["Ngày", "Mã đơn", "Thành tiền"],
      ["2025-02-01", "ORD-1", 1000],
    ]);
    assert.equal(idx, 2);
  });

  it("normalizes blank and duplicate headers", () => {
    assert.deepEqual(
      normalizeHeaders(["Tên hàng", "", "tên hàng", "  Ghi chú  "]),
      ["Tên hàng", "col_2", "tên hàng_2", "Ghi chú"],
    );
  });

  it("formats UTC dates, numbers, booleans, and escapes RFC 4180 CSV fields", () => {
    assert.equal(
      formatXlsxCell(new Date("2025-09-01T00:00:00.000Z")),
      "2025-09-01",
    );
    assert.equal(formatXlsxCell(125000), "125000");
    assert.equal(formatXlsxCell(true), "true");
    assert.equal(formatXlsxCell(null), "");
    assert.equal(escapeCsvField('Cà phê, "đá"'), '"Cà phê, ""đá"""');
  });

  it("returns null for empty sheets and tracks 1-based sourceRowOffset", () => {
    assert.equal(sheetRowsToCsvBytes([]), null);
    assert.equal(sheetRowsToCsvBytes([[" ", null]]), null);
    const out = sheetRowsToCsvBytes([
      ["TITLE BANNER"],
      ["ColA", "ColB"],
      ["v1", "v2"],
    ]);
    assert.ok(out);
    assert.equal(out.dataRowCount, 1);
    assert.equal(out.sourceRowOffset, 3);
  });
});

describe("browser-xlsx multi-sheet parsing & RAM guardrails", () => {
  it("parses a real multi-sheet Vietnamese .xlsx buffer via read-excel-file/node", async () => {
    const xlsxBuf = buildMinimalMultiSheetXlsx();
    const parsed = await readXlsxFile(xlsxBuf, { trim: true, worker: false });
    const files = convertParsedSheetsToRawFiles(
      "so_ban_hang.xlsx",
      parsed.map((s) => ({ sheet: s.sheet, data: s.data as unknown[][] })),
      new Set(),
      slugify,
    );

    assert.equal(files.length, 2);
    assert.equal(files[0].name, "so_ban_hang.xlsx");
    assert.equal(files[0].sheetName, "Bán hàng");
    assert.equal(files[0].tableName, "so_ban_hang_ban_hang");
    assert.equal(files[0].sourceRowOffset, 3);

    const salesCsv = new TextDecoder().decode(files[0].bytes);
    assert.ok(salesCsv.includes("Ngày,Mã đơn,Mặt hàng,Trạng thái,Thành tiền"));
    assert.ok(salesCsv.includes('"Cà phê sữa, đá"'));
    assert.ok(salesCsv.includes('"Trà đào ""đặc biệt"""'));
    assert.ok(salesCsv.includes("2025-02-01"));
    assert.ok(salesCsv.includes("2025-10-01"));
    assert.ok(salesCsv.includes("đã xong"));
    assert.ok(salesCsv.includes("Hoàn thành"));
    assert.ok(salesCsv.includes("Tổng cộng"));

    assert.equal(files[1].sheetName, "Danh mục");
    assert.equal(files[1].tableName, "so_ban_hang_danh_muc");
    assert.equal(files[1].sourceRowOffset, 2);
  });

  it("enforces sheet-count and total-row limits with friendly ApiError", () => {
    const tooManySheets = Array.from(
      { length: MAX_BROWSER_XLSX_SHEETS + 1 },
      (_, i) => ({
        sheet: `S${i}`,
        data: [
          ["a", "b"],
          [1, 2],
        ],
      }),
    );
    assert.throws(
      () =>
        convertParsedSheetsToRawFiles(
          "huge.xlsx",
          tooManySheets,
          new Set(),
          slugify,
        ),
      /Browser Wasm limit is 12/,
    );

    const hugeRows = Array.from(
      { length: MAX_BROWSER_XLSX_ROWS + 2 },
      (_, i) => [i === 0 ? "a" : i, i === 0 ? "b" : i * 2],
    );
    assert.throws(
      () =>
        convertParsedSheetsToRawFiles(
          "rows.xlsx",
          [{ sheet: "Sheet1", data: hugeRows }],
          new Set(),
          slugify,
        ),
      /100,000 rows/,
    );
  });
});
