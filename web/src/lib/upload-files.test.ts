import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyUploadFileRole, toMarkdownFilename } from "./upload-files.ts";

describe("upload-files classification and markdown wrapping", () => {
  it("classifies README.md, notes.md, and non-rulebook .txt files as readme (never overwriting rulebook)", () => {
    assert.equal(classifyUploadFileRole("README.md"), "readme");
    assert.equal(classifyUploadFileRole("README.txt"), "readme");
    assert.equal(classifyUploadFileRole("notes.txt"), "readme");
    assert.equal(classifyUploadFileRole("ghi_chu.md"), "readme");
  });

  it("classifies English and Vietnamese rulebook filenames as rulebook", () => {
    assert.equal(classifyUploadFileRole("rulebook.md"), "rulebook");
    assert.equal(classifyUploadFileRole("Rulebook_2026.txt"), "rulebook");
    assert.equal(classifyUploadFileRole("quy_tac_ban_hang.md"), "rulebook");
    assert.equal(classifyUploadFileRole("business-rules.md"), "rulebook");
  });

  it("classifies calendar CSVs, tabular files, and unsupported extensions properly", () => {
    assert.equal(classifyUploadFileRole("calendar.csv"), "calendar");
    assert.equal(classifyUploadFileRole("calendar_2026.csv"), "calendar");
    assert.equal(classifyUploadFileRole("SoBanHang.xlsx"), "data");
    assert.equal(classifyUploadFileRole("orders.parquet"), "data");
    assert.equal(classifyUploadFileRole("shop.sqlite"), "data");
    assert.equal(classifyUploadFileRole("archive.zip"), null);
  });

  it("wraps .txt filenames as .md for Server mode readme uploads", () => {
    assert.equal(toMarkdownFilename("README.txt"), "README.md");
    assert.equal(toMarkdownFilename("notes.TXT"), "notes.md");
    assert.equal(toMarkdownFilename("README.md"), "README.md");
    assert.equal(toMarkdownFilename("notes"), "notes.md");
  });
});
