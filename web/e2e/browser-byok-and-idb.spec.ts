import { deflateRawSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";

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

function buildZipBuffer(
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

function buildMultiSheetTestXlsx(): Buffer {
  // 16 rows in BanHang with a mid-year status label shift (đã xong -> Hoàn thành) + 1 Tổng cộng footer
  const salesRows: string[] = [
    `<row r="1"><c r="A1" t="inlineStr"><is><t>SỔ BÁN HÀNG MẪU 2025</t></is></c></row>`,
    `<row r="2">
      <c r="A2" t="inlineStr"><is><t>Ngày</t></is></c>
      <c r="B2" t="inlineStr"><is><t>Mã đơn</t></is></c>
      <c r="C2" t="inlineStr"><is><t>Mặt hàng</t></is></c>
      <c r="D2" t="inlineStr"><is><t>Số lượng</t></is></c>
      <c r="E2" t="inlineStr"><is><t>Trạng thái</t></is></c>
      <c r="F2" t="inlineStr"><is><t>Thành tiền</t></is></c>
    </row>`,
  ];
  for (let i = 0; i < 8; i += 1) {
    const r = i + 3;
    const serial = 45658 + i * 10; // Jan-Mar 2025
    salesRows.push(`<row r="${r}">
      <c r="A${r}" s="1"><v>${serial}</v></c>
      <c r="B${r}" t="inlineStr"><is><t>ORD-E1-${i}</t></is></c>
      <c r="C${r}" t="inlineStr"><is><t>Cà phê sữa</t></is></c>
      <c r="D${r}"><v>2</v></c>
      <c r="E${r}" t="inlineStr"><is><t>đã xong</t></is></c>
      <c r="F${r}"><v>50000</v></c>
    </row>`);
  }
  for (let i = 0; i < 8; i += 1) {
    const r = i + 11;
    const serial = 45901 + i * 10; // Sep-Nov 2025
    salesRows.push(`<row r="${r}">
      <c r="A${r}" s="1"><v>${serial}</v></c>
      <c r="B${r}" t="inlineStr"><is><t>ORD-E2-${i}</t></is></c>
      <c r="C${r}" t="inlineStr"><is><t>Cà phê sữa</t></is></c>
      <c r="D${r}"><v>1</v></c>
      <c r="E${r}" t="inlineStr"><is><t>Hoàn thành</t></is></c>
      <c r="F${r}"><v>25000</v></c>
    </row>`);
  }
  salesRows.push(`<row r="19">
    <c r="A19" t="inlineStr"><is><t>Tổng cộng</t></is></c>
    <c r="F19"><v>600000</v></c>
  </row>`);

  return buildZipBuffer([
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
    <sheet name="BanHang" sheetId="1" r:id="rId1"/>
    <sheet name="DanhMuc" sheetId="2" r:id="rId2"/>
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
  <sheetData>${salesRows.join("")}</sheetData>
</worksheet>`,
    },
    {
      name: "xl/worksheets/sheet2.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>MaSP</t></is></c>
      <c r="B1" t="inlineStr"><is><t>TenHang</t></is></c>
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

function attachBrowserGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalDuckDbRequests: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));

  return {
    consoleErrors,
    pageErrors,
    externalDuckDbRequests,
    async setupRoutes() {
      await page.route(/^https:\/\/extensions\.duckdb\.org\//, (route) => {
        externalDuckDbRequests.push(route.request().url());
        return route.abort();
      });
      await page.route(
        /^https:\/\/fonts\.(googleapis|gstatic)\.com\//,
        (route) =>
          route.fulfill({ status: 200, contentType: "text/css", body: "" }),
      );
      await page.addInitScript(() => {
        window.localStorage.setItem("sheetproof:engine-mode", "browser");
      });
    },
    assertClean() {
      expect(externalDuckDbRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    },
  };
}

test.describe("Browser BYOK, IndexedDB v1->v2 Migration & .xlsx Upload", () => {
  test("saves BYOK key strictly in sessionStorage, streams Ask with lineage, and rewrites follow-ups", async ({
    page,
  }) => {
    const guards = attachBrowserGuards(page);
    await guards.setupRoutes();

    await page.route(
      "https://mock-llm.sheetproof.test/v1/chat/completions",
      async (route) => {
        const body = JSON.parse(route.request().postData() ?? "{}") as {
          messages?: Array<{ role: string; content: string }>;
        };
        const sysMsg = body.messages?.[0]?.content ?? "";
        const userMsg =
          body.messages?.[body.messages.length - 1]?.content ?? "";

        let reply = "";
        if (sysMsg.includes("rewrite follow-up")) {
          reply = "How many orders have Trạng thái = 'Đang giao hàng'?";
        } else if (userMsg.includes("Đang giao hàng")) {
          reply =
            "TYPE: number\n```sql\nSELECT COUNT(*) AS n FROM sales WHERE \"Trạng thái\" = 'Đang giao hàng'\n```";
        } else {
          reply =
            "TYPE: number\n```sql\nSELECT COUNT(*) AS n FROM sales WHERE \"Trạng thái\" IN ('Hoàn thành', 'đã xong')\n```";
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ choices: [{ message: { content: reply } }] }),
        });
      },
    );

    await page.goto("/");
    await page
      .getByRole("button", { name: /Load Demo Retail Ledger/i })
      .click();
    await page.waitForURL("**/workspaces/demo_retail**");

    // Configure BYOK Custom provider in SettingsDialog -> Engine & AI tab
    await page
      .getByRole("button", { name: /Settings/i })
      .first()
      .click();
    await page.getByRole("tab", { name: /^Engine & AI$/i }).click();
    await page.getByRole("button", { name: "Custom", exact: true }).click();
    await page
      .getByLabel("Custom OpenAI-compatible base URL")
      .fill("https://mock-llm.sheetproof.test/v1");
    await page.getByLabel("BYOK model name").fill("mock-sheetproof-1");
    await page
      .getByRole("textbox", { name: "BYOK API key", exact: true })
      .fill("sk-e2e-mock-secret-123456");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.keyboard.press("Escape");

    // Verify B2 key isolation: sessionStorage only, absent from localStorage
    const storageCheck = await page.evaluate(() => ({
      sessionKey: window.sessionStorage.getItem("sheetproof:byok-api-key"),
      localConfig: window.localStorage.getItem("sheetproof:byok-config") ?? "",
    }));
    expect(storageCheck.sessionKey).toBe("sk-e2e-mock-secret-123456");
    expect(storageCheck.localConfig).not.toContain("sk-e2e-mock-secret-123456");

    // Turn 1: Streaming Ask + Proof Inspector + Lineage chips
    await page.goto("/workspaces/demo_retail/ask");
    const composer = page.locator("textarea").first();
    await expect(composer).toBeVisible();
    await composer.fill("How many completed orders are there?");
    await composer.press("Enter");

    await expect(page.getByText(/SELECT COUNT\(\*\)/i).first()).toBeVisible();
    await expect(page.getByText("sales").first()).toBeVisible();
    await expect(page.getByText("Trạng thái").first()).toBeVisible();

    // Turn 2: Multi-turn follow-up triggering event: "rewrite"
    await composer.fill("Còn trạng thái Đang giao hàng thì sao?");
    await composer.press("Enter");

    await expect(
      page.getByText(/Interpreted in context:/i).first(),
    ).toBeVisible();
    await expect(
      page
        .getByText(/How many orders have Trạng thái = 'Đang giao hàng'\?/i)
        .first(),
    ).toBeVisible();

    guards.assertClean();
  });

  test("upgrades real Chromium IndexedDB v1 -> v2 preserving messages and deduplicating seq", async ({
    page,
  }) => {
    const guards = attachBrowserGuards(page);
    await guards.setupRoutes();
    // Navigate to a same-origin static asset so app JS doesn't hold an open v2 IDB connection
    await page.goto("/icon.svg");

    // Seed a real v1 database WITHOUT the v2 unique conversation_id_seq index
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const del = indexedDB.deleteDatabase("sheetproof_browser_v4");
        del.onsuccess = () => resolve();
        del.onerror = () => reject(del.error);
        del.onblocked = () => resolve();
      });

      await new Promise<void>((resolve, reject) => {
        const openReq = indexedDB.open("sheetproof_browser_v4", 1);
        openReq.onupgradeneeded = () => {
          const db = openReq.result;
          db.createObjectStore("workspaces", { keyPath: "workspace_id" });
          const convStore = db.createObjectStore("conversations", {
            keyPath: "id",
          });
          convStore.createIndex("workspace_id", "workspace_id", {
            unique: false,
          });
          const msgStore = db.createObjectStore("messages", { keyPath: "id" });
          msgStore.createIndex("conversation_id", "conversation_id", {
            unique: false,
          });
          msgStore.createIndex("workspace_id", "workspace_id", {
            unique: false,
          });
        };
        openReq.onsuccess = () => {
          const db = openReq.result;
          const tx = db.transaction(
            ["workspaces", "conversations", "messages"],
            "readwrite",
          );
          tx.objectStore("workspaces").put({
            workspace_id: "legacy_v1_ws",
            display_name: "Legacy V1 Ledger",
            meta: {
              workspace_id: "legacy_v1_ws",
              display_name: "Legacy V1 Ledger",
              tables: [],
              readme: "",
              has_rulebook: false,
              rulebook_sha256: null,
            },
            traps: [],
            rulebook: "",
            semantic_layer: { has_views: false, has_debts: false },
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
          });
          tx.objectStore("conversations").put({
            id: "conv_v1",
            workspace_id: "legacy_v1_ws",
            title: "Legacy Thread",
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
            message_count: 2,
          });
          // Deliberate duplicate (conversation_id, seq=1) to verify migration resequencing
          tx.objectStore("messages").put({
            id: "m1",
            conversation_id: "conv_v1",
            workspace_id: "legacy_v1_ws",
            seq: 1,
            role: "user",
            content: "First question",
            created_at: "2026-01-01T00:00:01.000Z",
          });
          tx.objectStore("messages").put({
            id: "m2",
            conversation_id: "conv_v1",
            workspace_id: "legacy_v1_ws",
            seq: 1,
            role: "assistant",
            content: "First answer",
            created_at: "2026-01-01T00:00:02.000Z",
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        openReq.onerror = () => reject(openReq.error);
      });
    });

    await page.goto("/");
    await expect(
      page.getByText(/Legacy V1 Ledger|legacy_v1_ws/i).first(),
    ).toBeVisible();

    const migrated = await page.evaluate(async () => {
      return await new Promise<{
        version: number;
        hasUniqueIndex: boolean;
        seqs: number[];
      }>((resolve, reject) => {
        const req = indexedDB.open("sheetproof_browser_v4");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("messages", "readonly");
          const store = tx.objectStore("messages");
          const hasIdx = store.indexNames.contains("conversation_id_seq");
          const unique = hasIdx
            ? store.index("conversation_id_seq").unique
            : false;
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const seqs = (allReq.result as Array<{ seq: number }>)
              .map((m) => m.seq)
              .sort((a, b) => a - b);
            const version = db.version;
            db.close();
            resolve({ version, hasUniqueIndex: unique, seqs });
          };
          allReq.onerror = () => reject(allReq.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    expect(migrated.version).toBe(2);
    expect(migrated.hasUniqueIndex).toBe(true);
    expect(migrated.seqs).toEqual([1, 2]);
    guards.assertClean();
  });

  test("uploads full bundle (.xlsx + rulebook.md + calendar.csv + README.md) lazily in Browser mode", async ({
    page,
  }) => {
    const guards = attachBrowserGuards(page);
    await guards.setupRoutes();
    await page.goto("/");

    const xlsxBuffer = buildMultiSheetTestXlsx();

    await page
      .getByRole("button", { name: /New workspace/i })
      .first()
      .click();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles([
      {
        name: "so_ban_hang_e2e.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: xlsxBuffer,
      },
      {
        name: "rulebook.md",
        mimeType: "text/markdown",
        buffer: Buffer.from(
          "# Quy tắc bán hàng\nĐơn hủy không tính doanh thu.",
          "utf8",
        ),
      },
      {
        name: "calendar.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("date,is_holiday\n2025-01-01,true\n", "utf8"),
      },
      {
        name: "README.md",
        mimeType: "text/markdown",
        buffer: Buffer.from(
          "# Ghi chú sổ bán hàng\nDữ liệu xuất từ POS cũ.",
          "utf8",
        ),
      },
    ]);

    await page.getByRole("button", { name: /Create workspace/i }).click();
    await page.waitForURL("**/workspaces/so_ban_hang_e2e**");

    await expect(page.getByText("STATUS_FINGERPRINTS").first()).toBeVisible();
    await expect(page.getByText("EXCLUDED_SUMMARY_ROWS").first()).toBeVisible();

    await page.getByRole("tab", { name: /Documents/i }).click();
    await expect(page.getByText(/sha256: [0-9a-f]{10}/).first()).toBeVisible();
    await expect(
      page.getByText(/Đơn hủy không tính doanh thu/).first(),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Notes (README)", exact: true })
      .click();
    await expect(
      page.getByText(/Dữ liệu xuất từ POS cũ/).first(),
    ).toBeVisible();

    await page.getByRole("tab", { name: /Schema/i }).click();
    await expect(
      page.getByText("so_ban_hang_e2e_banhang").first(),
    ).toBeVisible();
    await expect(
      page.getByText("so_ban_hang_e2e_danhmuc").first(),
    ).toBeVisible();
    await expect(page.getByText("calendar").first()).toBeVisible();

    guards.assertClean();
  });

  test("handles BIGINT ngay_ban Excel serial/YYYYMMDD dates without BIGINT->DATE crash and avoids mobile modal overflow", async ({
    page,
  }) => {
    const guards = attachBrowserGuards(page);
    await guards.setupRoutes();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const bigIntRows = [
      `<row r="1">
        <c r="A1" t="inlineStr"><is><t>ngay_ban</t></is></c>
        <c r="B1" t="inlineStr"><is><t>ma_don</t></is></c>
        <c r="C1" t="inlineStr"><is><t>trang_thai</t></is></c>
        <c r="D1" t="inlineStr"><is><t>thanh_tien</t></is></c>
      </row>`,
      `<row r="2">
        <c r="A2"><v>45689</v></c>
        <c r="B2" t="inlineStr"><is><t>ORD-S1</t></is></c>
        <c r="C2" t="inlineStr"><is><t>đã xong</t></is></c>
        <c r="D2"><v>50000</v></c>
      </row>`,
      `<row r="3">
        <c r="A3"><v>45931</v></c>
        <c r="B3" t="inlineStr"><is><t>ORD-S2</t></is></c>
        <c r="C3" t="inlineStr"><is><t>Hoàn thành</t></is></c>
        <c r="D3"><v>75000</v></c>
      </row>`,
      `<row r="4">
        <c r="A4"><v>20250615</v></c>
        <c r="B4" t="inlineStr"><is><t>ORD-S3</t></is></c>
        <c r="C4" t="inlineStr"><is><t>Đang giao hàng</t></is></c>
        <c r="D4"><v>30000</v></c>
      </row>`,
    ];
    const xlsxBuffer = buildZipBuffer([
      {
        name: "[Content_Types].xml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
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
  <sheets><sheet name="Sales" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
      },
      {
        name: "xl/worksheets/sheet1.xml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${bigIntRows.join("")}</sheetData>
</worksheet>`,
      },
    ]);

    await page
      .getByRole("button", { name: /New workspace|Open workspaces menu/i })
      .first()
      .click();
    const newWsBtn = page.getByRole("button", { name: /New workspace/i });
    if (await newWsBtn.isVisible().catch(() => false)) {
      await newWsBtn.first().click();
    }

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const overflow = await dialog.evaluate(
      (el) => el.scrollWidth - el.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await page.locator('input[type="file"]').first().setInputFiles({
      name: "bigint_dates.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: xlsxBuffer,
    });
    await page.getByRole("button", { name: /Create workspace/i }).click();
    await page.waitForURL("**/workspaces/bigint_dates**");

    await expect(page.getByText("STATUS_FINGERPRINTS").first()).toBeVisible();
    await expect(page.getByText(/2025-02-01/).first()).toBeVisible();
    await expect(page.getByText(/2025-10-01/).first()).toBeVisible();
    guards.assertClean();
  });

  test("dictates Vietnamese via BYOK Gemini header-only auth without auto-submitting", async ({
    page,
  }) => {
    const guards = attachBrowserGuards(page);
    await guards.setupRoutes();

    const testGeminiKey = "AIzaE2EMockTranscribeKey98765432";
    let transcribeCalls = 0;
    let capturedUrl = "";
    let capturedHeaderKey = "";
    let capturedMime = "";
    let capturedPrompt = "";

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => ({
            getTracks: () => [{ stop() {} }],
          }),
        },
      });
      class MockMediaRecorder {
        static isTypeSupported(mime: string) {
          return mime.startsWith("audio/webm");
        }
        mimeType = "audio/webm;codecs=opus";
        state: "inactive" | "recording" = "inactive";
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        start() {
          this.state = "recording";
        }
        stop() {
          this.state = "inactive";
          const fakeAudio = new Blob([new Uint8Array([82, 73, 70, 70, 1, 2])], {
            type: this.mimeType,
          });
          this.ondataavailable?.({ data: fakeAudio });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, "MediaRecorder", {
        configurable: true,
        value: MockMediaRecorder,
      });
      Object.defineProperty(window, "AudioContext", {
        configurable: true,
        value: undefined,
      });
    });

    await page.route(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-transcribe-1:generateContent*",
      async (route) => {
        transcribeCalls += 1;
        const req = route.request();
        capturedUrl = req.url();
        capturedHeaderKey = req.headers()["x-goog-api-key"] ?? "";
        const body = JSON.parse(req.postData() ?? "{}") as {
          contents?: Array<{
            parts?: Array<{
              text?: string;
              inlineData?: { mimeType?: string; data?: string };
            }>;
          }>;
        };
        const parts = body.contents?.[0]?.parts ?? [];
        capturedPrompt = parts[0]?.text ?? "";
        capturedMime = parts[1]?.inlineData?.mimeType ?? "";
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: "Có bao nhiêu đơn hàng có trạng thái Hoàn thành?" },
                  ],
                },
              },
            ],
          }),
        });
      },
    );

    await page.goto("/");
    await page
      .getByRole("button", { name: /Load Demo Retail Ledger/i })
      .click();
    await page.waitForURL("**/workspaces/demo_retail**");
    await page.goto("/workspaces/demo_retail/ask");

    const micBtn = page.getByRole("button", {
      name: /Dictate question by voice/i,
    });
    await expect(micBtn).toBeVisible();

    // Without Gemini BYOK key, clicking mic explains how to configure Settings and does not call Gemini
    await micBtn.click();
    await expect(
      page.getByText(/Settings → BYOK LLM → Gemini/i).first(),
    ).toBeVisible();
    expect(transcribeCalls).toBe(0);

    // Configure Gemini BYOK key in Settings -> Engine & AI tab
    await page
      .getByRole("button", { name: /Settings/i })
      .first()
      .click();
    await page.getByRole("tab", { name: /^Engine & AI$/i }).click();
    await page.getByRole("button", { name: "Gemini", exact: true }).click();
    await page
      .getByRole("textbox", { name: "BYOK API key", exact: true })
      .fill(testGeminiKey);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.keyboard.press("Escape");

    // Start recording -> waveform appears -> Stop and transcribe
    await micBtn.click();
    const stopBtn = page.getByRole("button", {
      name: /Stop and transcribe/i,
    });
    await expect(stopBtn).toBeVisible();
    await stopBtn.click();

    const composer = page.locator("textarea").first();
    await expect(composer).toHaveValue(
      "Có bao nhiêu đơn hàng có trạng thái Hoàn thành?",
    );
    // Must not auto-submit
    expect(page.url()).toContain("/workspaces/demo_retail/ask");
    expect(transcribeCalls).toBe(1);
    expect(capturedUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-transcribe-1:generateContent",
    );
    expect(capturedUrl).not.toContain("key=");
    expect(capturedUrl).not.toContain(testGeminiKey);
    expect(capturedHeaderKey).toBe(testGeminiKey);
    expect(capturedMime).toBe("audio/webm");
    expect(capturedPrompt).toContain("sales");

    guards.assertClean();
  });
});
