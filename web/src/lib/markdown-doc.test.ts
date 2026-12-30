import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createHeadingIdFactory,
  extractMarkdownHeadings,
  isSafeMarkdownHref,
  slugifyHeading,
  stripInlineMarkdown,
} from "./markdown-doc.ts";

describe("markdown-doc helpers", () => {
  it("slugifies Vietnamese headings and strips inline markdown", () => {
    assert.equal(
      slugifyHeading("Quy tắc doanh thu & Đổi trả"),
      "quy-tac-doanh-thu-doi-tra",
    );
    assert.equal(
      stripInlineMarkdown(
        "**Doanh thu** (`VND`) [Docs](https://example.com) ##",
      ),
      "Doanh thu (VND) Docs",
    );
    assert.equal(slugifyHeading("!!!"), "section");
  });

  it("deduplicates repeated heading IDs deterministically", () => {
    const nextId = createHeadingIdFactory();
    assert.equal(nextId("Tổng quan"), "tong-quan");
    assert.equal(nextId("Tổng quan"), "tong-quan-2");
    assert.equal(nextId("Tổng quan"), "tong-quan-3");
  });

  it("extracts h2/h3 headings while ignoring fenced code blocks", () => {
    const md = [
      "# Title ignored",
      "## **Tổng quan** (`VND`)",
      "```",
      "## Not a heading inside fence",
      "### Also ignored",
      "```",
      "~~~sql",
      "## SQL comment ignored",
      "~~~",
      "### Chi tiết doanh thu",
      "## Tổng quan",
      "## Tổng quan",
    ].join("\n");

    assert.deepEqual(extractMarkdownHeadings(md), [
      { id: "tong-quan-vnd", text: "Tổng quan (VND)", level: 2 },
      { id: "chi-tiet-doanh-thu", text: "Chi tiết doanh thu", level: 3 },
      { id: "tong-quan", text: "Tổng quan", level: 2 },
      { id: "tong-quan-2", text: "Tổng quan", level: 2 },
    ]);
  });

  it("allows only https/http markdown links", () => {
    assert.equal(isSafeMarkdownHref("https://sheetproof.example/docs"), true);
    assert.equal(isSafeMarkdownHref("http://example.com"), true);
    assert.equal(isSafeMarkdownHref("javascript:alert(1)"), false);
    assert.equal(isSafeMarkdownHref("data:text/html,hi"), false);
    assert.equal(isSafeMarkdownHref(""), false);
    assert.equal(isSafeMarkdownHref(undefined), false);
  });
});
