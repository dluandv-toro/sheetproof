export interface MarkdownHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

export function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/\s+#+\s*$/, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifyHeading(text: string): string {
  const cleaned = stripInlineMarkdown(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "section";
}

export function createHeadingIdFactory(): (text: string) => string {
  const counts = new Map<string, number>();
  return (text: string) => {
    const base = slugifyHeading(text);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen + 1}`;
  };
}

export interface MdastNode {
  type: string;
  depth?: number;
  value?: string;
  children?: MdastNode[];
  data?: {
    hProperties?: Record<string, unknown>;
    [key: string]: unknown;
  };
}

export function extractMdastText(node: MdastNode | null | undefined): string {
  if (!node) return "";
  if (
    (node.type === "text" || node.type === "inlineCode") &&
    typeof node.value === "string"
  ) {
    return node.value;
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractMdastText).join("");
  }
  return "";
}

/**
 * Remark plugin that assigns deterministic `hProperties.id` values to `h2`/`h3`
 * headings once per AST parse (immune to React StrictMode double-renders).
 */
export function remarkHeadingIds() {
  return (tree: MdastNode) => {
    const nextId = createHeadingIdFactory();
    const visit = (node: MdastNode | null | undefined) => {
      if (!node) return;
      if (node.type === "heading" && (node.depth === 2 || node.depth === 3)) {
        const text = extractMdastText(node).replace(/\s+/g, " ").trim();
        if (text) {
          const id = nextId(text);
          const existingData = node.data ?? {};
          const existingHProps = existingData.hProperties ?? {};
          node.data = {
            ...existingData,
            hProperties: {
              ...existingHProps,
              id,
            },
          };
        }
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          visit(child);
        }
      }
    };
    visit(tree);
  };
}

/**
 * Extracts `##` and `###` headings outside fenced code blocks (` ``` ` / `~~~`)
 * using the exact same ID factory as `remarkHeadingIds()`.
 */
export function extractMarkdownHeadings(markdown: string): MarkdownHeading[] {
  const headings: MarkdownHeading[] = [];
  const nextId = createHeadingIdFactory();
  const lines = String(markdown ?? "").split(/\r?\n/);
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  for (const line of lines) {
    const trimmed = line.trimStart();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        trimmed.slice(marker.length).trim() === ""
      ) {
        inFence = false;
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }
    if (inFence) continue;

    const match = trimmed.match(/^(#{2,3})\s+(.+?)\s*$/);
    if (!match) continue;
    const level = match[1].length as 2 | 3;
    const text = stripInlineMarkdown(match[2]);
    if (!text) continue;
    headings.push({ id: nextId(text), text, level });
  }

  return headings;
}

export function isSafeMarkdownHref(href: string | undefined): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
