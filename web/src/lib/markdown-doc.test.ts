import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createHeadingIdFactory,
  extractMarkdownHeadings,
  isSafeMarkdownHref,
  type MdastNode,
  remarkHeadingIds,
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

  it("remarkHeadingIds assigns exact same IDs as extractMarkdownHeadings", () => {
    const md = [
      "# Title ignored",
      "## **Tổng quan** (`VND`)",
      "### Chi tiết đổi trả",
      "## Tổng quan",
      "## Tổng quan",
    ].join("\n");

    const tree: MdastNode = {
      type: "root",
      children: [
        {
          type: "heading",
          depth: 1,
          children: [{ type: "text", value: "Title ignored" }],
        },
        {
          type: "heading",
          depth: 2,
          children: [
            {
              type: "strong",
              children: [{ type: "text", value: "Tổng quan" }],
            },
            { type: "text", value: " (" },
            { type: "inlineCode", value: "VND" },
            { type: "text", value: ")" },
          ],
        },
        {
          type: "heading",
          depth: 3,
          children: [{ type: "text", value: "Chi tiết đổi trả" }],
        },
        {
          type: "heading",
          depth: 2,
          children: [{ type: "text", value: "Tổng quan" }],
        },
        {
          type: "heading",
          depth: 2,
          children: [{ type: "text", value: "Tổng quan" }],
        },
      ],
    };

    remarkHeadingIds()(tree);

    const assigned = (tree.children ?? [])
      .filter(
        (node) =>
          node.type === "heading" && (node.depth === 2 || node.depth === 3),
      )
      .map((node) => node.data?.hProperties?.id);

    assert.equal(tree.children?.[0]?.data?.hProperties?.id, undefined);
    assert.deepEqual(
      assigned,
      extractMarkdownHeadings(md).map((h) => h.id),
    );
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
