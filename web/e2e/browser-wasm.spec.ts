import { expect, test } from "@playwright/test";

test.describe("Browser Wasm Local-First Engine", () => {
  test("loads demo ledger, detects 4 traps, executes Vietnamese SQL, enforces Guard 2, and persists across reload", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const externalDuckDbExtensionRequests: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.route(/^https:\/\/extensions\.duckdb\.org\//, (route) => {
      externalDuckDbExtensionRequests.push(route.request().url());
      return route.abort();
    });

    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/css",
        body: "",
      }),
    );

    await page.addInitScript(() => {
      window.localStorage.setItem("sheetproof:engine-mode", "browser");
    });

    // 1. Open home and load 100% synthetic demo retail ledger
    await page.goto("/");
    const loadDemoBtn = page.getByRole("button", {
      name: /Load Demo Retail Ledger/i,
    });
    await expect(loadDemoBtn).toBeVisible();
    await loadDemoBtn.click();

    await page.waitForURL("**/workspaces/demo_retail**");
    await expect(
      page
        .getByRole("heading", { name: /demo_retail/i })
        .or(page.getByText("STATUS_FINGERPRINTS")),
    ).toBeVisible();

    // 2. Verify all 4 Data Traps are surfaced on the Audit screen
    for (const trapCode of [
      "STATUS_FINGERPRINTS",
      "MIXED_UNIT_PRICE_SPREAD",
      "DUPLICATE_EXPORT_ROWS",
      "EXCLUDED_SUMMARY_ROWS",
    ]) {
      await expect(page.getByText(trapCode).first()).toBeVisible();
    }
    await expect(page.getByText("đã xong").first()).toBeVisible();
    await expect(page.getByText("Hoàn thành").first()).toBeVisible();

    // 2b. Verify real OPFS persistence with versioned filename (catches silent opfs:// -> memory-idb regressions)
    const opfsDbSize = await page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      const entries = (
        dir as unknown as {
          entries(): AsyncIterable<[string, FileSystemHandle]>;
        }
      ).entries();
      for await (const [name, handle] of entries) {
        if (
          handle.kind === "file" &&
          /^sheetproof_ws_demo_retail.*\.duckdb$/.test(name)
        ) {
          const file = await (handle as FileSystemFileHandle).getFile();
          return file.size;
        }
      }
      return 0;
    });
    expect(opfsDbSize).toBeGreaterThan(0);

    // 3. Click "Inspect SQL" on STATUS_FINGERPRINTS and confirm handoff to SQL Playground
    const statusTrapArticle = page
      .locator("article")
      .filter({ hasText: "STATUS_FINGERPRINTS" })
      .first();
    await statusTrapArticle
      .getByRole("button", { name: /Inspect SQL/i })
      .click();
    await page.waitForURL("**/workspaces/demo_retail/sql**");
    const editor = page.locator(".cm-content");
    await expect(editor).toBeVisible();
    await expect(editor).toContainText("GROUP BY 1");

    const runBtn = page.getByRole("button", { name: /Run/i });
    const replaceEditorSql = async (sql: string) => {
      await editor.click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.insertText(sql);
      await runBtn.click();
    };

    // 4. Run accent-insensitive Vietnamese DuckDB query & verify v6 Chart + Columns drawer
    await replaceEditorSql(
      `SELECT replace(strip_accents(lower("Trạng thái")), 'đ', 'd') AS st, COUNT(*) AS n FROM sales GROUP BY 1 ORDER BY 2 DESC`,
    );
    await expect(page.getByText("hoan thanh").first()).toBeVisible();
    await expect(page.getByText("da xong").first()).toBeVisible();

    await page.getByRole("button", { name: /^Chart$/i }).click();
    await expect(page.locator(".recharts-surface").first()).toBeVisible();
    await page.getByRole("button", { name: /^Columns$/i }).click();
    const columnsDrawer = page.getByRole("complementary", {
      name: /Column quick statistics/i,
    });
    await expect(columnsDrawer).toBeVisible();
    await page.getByRole("button", { name: /^Results$/i }).click();
    // Verify SQL results table footer and Columns drawer stay bounded inside viewport (no void / overflow)
    const layoutMetrics = await page.evaluate(() => {
      const aside = document.querySelector(
        'aside[aria-label="Column quick statistics"]',
      );
      const tableRegion = document.querySelector(
        'section[aria-label="SQL Playground query results"]',
      );
      if (!aside || !tableRegion) return null;
      const asideRect = aside.getBoundingClientRect();
      const tableRect = tableRegion.getBoundingClientRect();
      return {
        viewportH: window.innerHeight,
        asideBottom: asideRect.bottom,
        tableHeight: tableRect.height,
        asideHeight: asideRect.height,
      };
    });
    expect(layoutMetrics).not.toBeNull();
    if (layoutMetrics) {
      expect(layoutMetrics.asideBottom).toBeLessThanOrEqual(
        layoutMetrics.viewportH + 2,
      );
      expect(layoutMetrics.tableHeight).toBeGreaterThan(80);
    }

    // 5. Verify Guard 2 blocks local file scans
    await replaceEditorSql("SELECT * FROM '/etc/hosts'");
    await expect(
      page.getByText(/Blocked by read-only sandbox \(Guard 2/i).first(),
    ).toBeVisible();

    // 6. Hard reload and confirm OPFS / IndexedDB persistence (3,370 clean rows)
    await page.reload();
    await expect(editor).toBeVisible();
    await replaceEditorSql("SELECT COUNT(*) AS n FROM sales");
    await expect(
      page.getByRole("cell", { name: /3,370|3370/ }).first(),
    ).toBeVisible();

    // 7. Verify custom L3 Workspace Switcher dropdown on Home (no native <select>)
    await page.getByRole("link", { name: /^Home$/i }).click();
    await page.waitForURL("**/");
    const wsSwitcher = page.locator("button#home-ws-select");
    await expect(wsSwitcher).toBeVisible();
    await expect(page.locator("select#home-ws-select")).toHaveCount(0);
    await wsSwitcher.click();
    await expect(page.getByRole("menuitem").first()).toBeVisible();
    await page.keyboard.press("Escape");

    expect(
      externalDuckDbExtensionRequests,
      `Unexpected external DuckDB extension requests: ${externalDuckDbExtensionRequests.join(" | ")}`,
    ).toEqual([]);
    expect(
      consoleErrors,
      `Unexpected console errors: ${consoleErrors.join(" | ")}`,
    ).toEqual([]);
    expect(
      pageErrors,
      `Unexpected page errors: ${pageErrors.join(" | ")}`,
    ).toEqual([]);
  });

  test("synchronizes theme preference immediately between Scene 2 toggle and Scene 1 Settings", async ({
    page,
  }) => {
    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/css",
        body: "",
      }),
    );

    await page.addInitScript(() => {
      window.localStorage.setItem("sheetproof:engine-mode", "browser");
    });

    await page.goto("/");
    await page
      .getByRole("button", { name: /See how SheetProof verifies/i })
      .click();

    const scene2DarkBtn = page.getByRole("button", {
      name: /Switch to dark mode/i,
    });
    await expect(scene2DarkBtn).toBeVisible();
    await scene2DarkBtn.click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    await page.getByRole("button", { name: /Back to Q&A/i }).click();
    await page.getByRole("button", { name: /^Settings$/i }).click();
    await expect(page.getByRole("button", { name: /^Dark$/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Reverse round-trip: Settings -> Light -> Scene 2 button says "Switch to dark mode"
    await page.getByRole("button", { name: /^Light$/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: /See how SheetProof verifies/i })
      .click();
    await expect(
      page.getByRole("button", { name: /Switch to dark mode/i }),
    ).toBeVisible();
  });

  test("supports Scene 2 interactive Guard 2 demo, flow pause control, and Cmd/Ctrl+K palette", async ({
    page,
  }) => {
    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
      route.fulfill({ status: 200, contentType: "text/css", body: "" }),
    );
    await page.addInitScript(() => {
      window.localStorage.setItem("sheetproof:engine-mode", "browser");
    });

    await page.goto("/");
    await page
      .getByRole("button", { name: /See how SheetProof verifies/i })
      .click();

    // Click inline capability pill -> SQL Sandbox -> DROP TABLE sales -> Guard 2 block
    await page.getByRole("button", { name: /Read-Only DuckDB/i }).click();
    await page.getByRole("button", { name: /DROP TABLE sales/i }).click();
    await expect(
      page.getByText(/Guard 2 Blocked · HTTP 400/i).first(),
    ).toBeVisible();

    // Pause Hub-and-Spoke flow diagram animation (button toggles label without conflicting aria-pressed)
    const pauseBtn = page.getByRole("button", { name: /Pause animation/i });
    await pauseBtn.click();
    const playBtn = page.getByRole("button", { name: /Play animation/i });
    await expect(playBtn).toBeVisible();
    await playBtn.click();
    await expect(
      page.getByRole("button", { name: /Pause animation/i }),
    ).toBeVisible();

    // Verify Scene 2 pill-rail scrollspy lock: clicking Architecture stays active without bouncing
    const archNavBtn = page
      .getByRole("navigation", { name: /Overview sections/i })
      .getByRole("button", { name: /^Architecture$/i });
    await archNavBtn.click();
    await expect(archNavBtn).toHaveAttribute("aria-current", "location");
    await page.waitForTimeout(350);
    await expect(archNavBtn).toHaveAttribute("aria-current", "location");

    // Return via Back to Q&A and exercise Cmd/Ctrl+K Command Palette -> Settings (2-col, footerless)
    await page.getByRole("button", { name: /Back to Q&A/i }).click();
    await page.keyboard.press("ControlOrMeta+k");
    const cmdInput = page.getByRole("textbox", { name: /Search commands/i });
    await expect(cmdInput).toBeVisible();
    await cmdInput.fill("Open Settings");
    await page.keyboard.press("Enter");
    const settingsDialog = page.getByRole("dialog");
    await expect(settingsDialog.getByText("Settings").first()).toBeVisible();
    await expect(
      settingsDialog.getByRole("tab", { name: /^General$/i }),
    ).toBeVisible();
    await expect(
      settingsDialog.getByRole("tab", { name: /^Engine & AI$/i }),
    ).toBeVisible();
    await expect(
      settingsDialog.getByRole("tab", { name: /^System$/i }),
    ).toBeVisible();
    await expect(
      settingsDialog.getByRole("button", { name: /^Done$/i }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Verify standalone Local Profile dialog opens separately from Settings
    await page
      .getByRole("button", { name: /Open local profile/i })
      .first()
      .click();
    const profileDialog = page.getByRole("dialog");
    await expect(
      profileDialog.getByText(/Display profile/i).first(),
    ).toBeVisible();
    await expect(
      profileDialog.getByText(/Local-only · no cloud sign-in/i),
    ).toBeVisible();
  });
});
