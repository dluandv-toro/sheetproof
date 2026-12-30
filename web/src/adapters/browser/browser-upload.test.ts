import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BrowserUploadError,
  computeSha256Hex,
  prepareBrowserUpload,
} from "./browser-upload.ts";
import type { StoredRawFile } from "./idb-store.ts";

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

const mockParseXlsx = async (
  file: File,
  used: Set<string>,
  slug: (n: string, u: Set<string>) => string,
): Promise<StoredRawFile[]> => [
  {
    name: file.name,
    ext: ".csv",
    tableName: slug(`${file.name.replace(/\.xlsx$/i, "")}_ban_hang.xlsx`, used),
    sheetName: "Bán hàng",
    sourceRowOffset: 2,
    bytes: new TextEncoder().encode("id,amount\n1,50000"),
  },
  {
    name: file.name,
    ext: ".csv",
    tableName: slug(`${file.name.replace(/\.xlsx$/i, "")}_danh_muc.xlsx`, used),
    sheetName: "Danh mục",
    sourceRowOffset: 2,
    bytes: new TextEncoder().encode("sku,name\nSP1,Cafe"),
  },
];

describe("prepareBrowserUpload", () => {
  it("handles full bundle (.xlsx + rulebook.md + calendar.csv + README.md)", async () => {
    const xlsx = new File([new Uint8Array([1, 2, 3])], "SoBanHang.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const readmeText = "# Ghi chú cửa hàng\nDữ liệu xuất từ POS cũ.";
    const readme = new File([readmeText], "README.md", {
      type: "text/markdown",
    });
    const rbText = "# Quy tắc\nĐơn hủy không tính doanh thu.";
    const rulebookFile = new File([rbText], "rulebook.md", {
      type: "text/markdown",
    });
    const calendarFile = new File(
      ["date,is_holiday\n2025-01-01,true\n"],
      "calendar.csv",
      { type: "text/csv" },
    );

    const res = await prepareBrowserUpload({
      uploadedFiles: [xlsx, readme],
      calendarFile,
      rulebookFile,
      parseXlsx: mockParseXlsx,
      slugifyTableName: slugify,
    });

    assert.equal(res.readme, readmeText);
    assert.equal(res.rulebook, rbText);
    assert.ok(res.rulebookSha256);
    assert.match(res.rulebookSha256, /^[0-9a-f]{64}$/);
    assert.equal(res.rulebookSha256, await computeSha256Hex(rbText));
    assert.deepEqual(
      res.files.map((f) => f.tableName),
      ["sobanhang_ban_hang", "sobanhang_danh_muc", "calendar"],
    );
    assert.equal(
      res.files.some((f) => f.name.toLowerCase().endsWith(".md")),
      false,
    );
  });

  it("joins multiple .md/.txt note files with filename headings", async () => {
    const csv = new File(["a,b\n1,2\n"], "sales.csv", { type: "text/csv" });
    const f1 = new File(["First note"], "README.md", { type: "text/markdown" });
    const f2 = new File(["Second note"], "NOTES.txt", { type: "text/plain" });

    const res = await prepareBrowserUpload({
      uploadedFiles: [csv, f1, f2],
      parseXlsx: mockParseXlsx,
      slugifyTableName: slugify,
    });

    assert.equal(
      res.readme,
      "## README.md\n\nFirst note\n\n## NOTES.txt\n\nSecond note",
    );
    assert.equal(res.rulebookSha256, null);
  });

  it("safely ignores empty calendar_file and empty rulebook_file", async () => {
    const csv = new File(["a,b\n1,2\n"], "calendar.csv", { type: "text/csv" });
    const emptyCal = new File(["   \n  "], "calendar.csv", {
      type: "text/csv",
    });
    const emptyRb = new File(["  "], "rulebook.md", { type: "text/markdown" });

    const res = await prepareBrowserUpload({
      uploadedFiles: [csv],
      calendarFile: emptyCal,
      rulebookFile: emptyRb,
      parseXlsx: mockParseXlsx,
      slugifyTableName: slugify,
    });

    assert.equal(res.files.length, 1);
    assert.equal(res.rulebook, "");
    assert.equal(res.rulebookSha256, null);
  });

  it("rejects README.md alone, unsupported binaries, and Server-only files", async () => {
    const onlyReadme = new File(["# Notes"], "README.md", {
      type: "text/markdown",
    });
    await assert.rejects(
      () =>
        prepareBrowserUpload({
          uploadedFiles: [onlyReadme],
          parseXlsx: mockParseXlsx,
          slugifyTableName: slugify,
        }),
      (err: unknown) =>
        err instanceof BrowserUploadError &&
        err.status === 400 &&
        /at least one/i.test(err.message),
    );

    for (const badName of ["payload.exe", "archive.zip"]) {
      const badFile = new File(["x"], badName);
      await assert.rejects(
        () =>
          prepareBrowserUpload({
            uploadedFiles: [badFile],
            parseXlsx: mockParseXlsx,
            slugifyTableName: slugify,
          }),
        (err: unknown) =>
          err instanceof BrowserUploadError &&
          err.status === 400 &&
          /Unsupported file format/i.test(err.message),
      );
    }

    for (const srvName of ["shop.sqlite", "shop.db"]) {
      const srvFile = new File(["x"], srvName);
      await assert.rejects(
        () =>
          prepareBrowserUpload({
            uploadedFiles: [srvFile],
            parseXlsx: mockParseXlsx,
            slugifyTableName: slugify,
          }),
        (err: unknown) =>
          err instanceof BrowserUploadError &&
          err.status === 400 &&
          /Server mode/i.test(err.message),
      );
    }
  });
});
