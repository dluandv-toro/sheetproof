import type {
  ColumnProfileTuple,
  ExcludedTableInfo,
  TableProfile,
  TrapWarning,
} from "../../lib/types.ts";

export interface MinimalQueryRunner {
  queryRows(sql: string): Promise<{
    columns: string[];
    rows: unknown[][];
  }>;
  exec(sql: string): Promise<void>;
}

export function quoteIdent(name: string): string {
  return `"${String(name).replaceAll('"', '""')}"`;
}

function stripDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function isCustomerColumn(name: string): boolean {
  const k = stripDiacritics(name);
  return /(khach|customer|buyer|client|kenh|channel|dia.?chi|address|nguoi.?mua)/.test(
    k,
  );
}

export function isProductColumn(name: string): boolean {
  if (isCustomerColumn(name)) return false;
  const k = stripDiacritics(name);
  return /(mat.?hang|ten.?hang|hang.?hoa|hang.?ban|san.?pham|product|sku|item|ten.?mon|ten.?thuoc)/.test(
    k,
  );
}

export function isStatusColumn(name: string): boolean {
  const k = stripDiacritics(name);
  return /(trang.?thai|tinh.?trang|status)/.test(k);
}

export function isOrderIdColumn(name: string): boolean {
  const k = stripDiacritics(name);
  return /(ma.?don|so.?don|order.?id|hoa.?don|ma.?hd|invoice|receipt)/.test(k);
}

export function isDateColumn(name: string, dtype = ""): boolean {
  const k = stripDiacritics(name);
  const dt = dtype.toUpperCase();
  if (dt.includes("DATE") || dt.includes("TIMESTAMP")) {
    return !/(phai.?tra|han.?tt|due|het.?han|sinh.?nhat|dob)/.test(k);
  }
  return /(^ngay$|ngay.?ban|ngay.?tao|order.?date|date)/.test(k);
}

export function isQtyColumn(name: string, dtype: string): boolean {
  const dt = dtype.toUpperCase();
  if (!/(INT|DOUBLE|FLOAT|DECIMAL|NUMERIC|BIGINT|HUGEINT|REAL)/.test(dt)) {
    return false;
  }
  const k = stripDiacritics(name);
  return /(so.?luong|^sl$|sl.?ban|qty|quantity)/.test(k);
}

export function isAmountColumn(name: string, dtype: string): boolean {
  const dt = dtype.toUpperCase();
  if (!/(INT|DOUBLE|FLOAT|DECIMAL|NUMERIC|BIGINT|HUGEINT|REAL)/.test(dt)) {
    return false;
  }
  const k = stripDiacritics(name);
  return /(thanh.?tien|tong.?tien|doanh.?thu|amount|revenue|total)/.test(k);
}

export function isNumericType(dtype: string): boolean {
  return /(INT|DOUBLE|FLOAT|DECIMAL|NUMERIC|BIGINT|HUGEINT|REAL)/.test(
    dtype.toUpperCase(),
  );
}

export function classifyStatusLabel(
  label: string,
  negativeShare: number,
): "completed" | "cancelled" | "returned" | "ambiguous" {
  const k = stripDiacritics(label);
  if (/(huy|cancel|khong.?giao.?duoc|failed|void|boom)/.test(k)) {
    return "cancelled";
  }
  if (
    /(tra.?hang|tra.?lai|doi.?tra|hang.?tra|return|refund|hoan.?hang)/.test(k)
  ) {
    return "returned";
  }
  if (negativeShare >= 0.2) {
    return "returned";
  }
  if (
    /(da.?xong|dang.?giao|dang.?ship|dang.?van.?chuyen|shipping|pending|cho.?giao)/.test(
      k,
    )
  ) {
    return "ambiguous";
  }
  if (
    /(hoan.?thanh|da.?hoan.?thanh|thanh.?cong|completed|delivered|done|paid|da.?giao)/.test(
      k,
    )
  ) {
    return "completed";
  }
  return "ambiguous";
}

/**
 * Converts a heterogeneous DuckDB column (DATE, TIMESTAMP, ISO/DMY VARCHAR,
 * YYYYMMDD integer, or Excel serial integer) to DATE without bind-time
 * `BIGINT -> DATE` cast failures.
 */
export function buildSafeDateExpr(colIdent: string): string {
  const asText = `TRIM(CAST(${colIdent} AS VARCHAR))`;
  const asBigInt = `TRY_CAST(${asText} AS BIGINT)`;
  const asDouble = `TRY_CAST(${asText} AS DOUBLE)`;
  return `COALESCE(
    TRY_CAST(${asText} AS DATE),
    CASE
      WHEN ${asBigInt} BETWEEN 19900101 AND 21001231
        THEN CAST(TRY_STRPTIME(CAST(${asBigInt} AS VARCHAR), '%Y%m%d') AS DATE)
      WHEN ${asDouble} BETWEEN 30000 AND 80000
        THEN DATE '1899-12-30' + CAST(ROUND(${asDouble}) AS INTEGER)
      ELSE NULL
    END,
    CAST(TRY_STRPTIME(${asText}, '%d/%m/%Y') AS DATE),
    CAST(TRY_STRPTIME(${asText}, '%d-%m-%Y') AS DATE)
  )`;
}

export function buildStatusFingerprintSql(
  tableName: string,
  statusCol: string,
  orderCol: string | null,
  amountCol: string | null,
  dateCol: string | null,
): string {
  const tbl = quoteIdent(tableName);
  const st = quoteIdent(statusCol);
  const ordersExpr = orderCol
    ? `COUNT(DISTINCT ${quoteIdent(orderCol)})`
    : `COUNT(*)`;
  const negExpr = amountCol
    ? `ROUND(AVG(CASE WHEN COALESCE(TRY_CAST(${quoteIdent(amountCol)} AS DOUBLE), 0) < 0 THEN 1.0 ELSE 0.0 END), 4)`
    : `0.0`;
  const safeDate = dateCol ? buildSafeDateExpr(quoteIdent(dateCol)) : null;
  const spanExpr = safeDate
    ? `CASE WHEN MIN(${safeDate}) IS NOT NULL THEN strftime(MIN(${safeDate}), '%Y-%m-%d') || '..' || strftime(MAX(${safeDate}), '%Y-%m-%d') ELSE '' END`
    : `''`;

  return `
    SELECT
      CAST(${st} AS VARCHAR) AS label,
      COUNT(*) AS rows,
      ${ordersExpr} AS orders,
      ${negExpr} AS negative_amount_share,
      ${spanExpr} AS date_span
    FROM ${tbl}
    WHERE ${st} IS NOT NULL AND TRIM(CAST(${st} AS VARCHAR)) <> ''
    GROUP BY 1
    ORDER BY rows DESC
    LIMIT 25
  `;
}

export function buildPriceSpreadSql(
  tableName: string,
  productCol: string,
  qtyCol: string,
  amountCol: string,
): string {
  const tbl = quoteIdent(tableName);
  const prod = quoteIdent(productCol);
  const qty = quoteIdent(qtyCol);
  const amt = quoteIdent(amountCol);
  return `
    WITH line_prices AS (
      SELECT
        CAST(${prod} AS VARCHAR) AS product,
        ABS(TRY_CAST(${amt} AS DOUBLE)) / NULLIF(ABS(TRY_CAST(${qty} AS DOUBLE)), 0) AS unit_price
      FROM ${tbl}
      WHERE ${prod} IS NOT NULL
        AND TRIM(CAST(${prod} AS VARCHAR)) <> ''
        AND ABS(TRY_CAST(${qty} AS DOUBLE)) > 0
        AND ABS(TRY_CAST(${amt} AS DOUBLE)) > 0
    ),
    stats AS (
      SELECT
        product,
        COUNT(*) AS lines,
        percentile_cont(0.05) WITHIN GROUP (ORDER BY unit_price) AS p05,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY unit_price) AS p95
      FROM line_prices
      GROUP BY 1
      HAVING COUNT(*) >= 10 AND p05 > 0 AND (p95 / p05) > 3.0
    )
    SELECT
      product,
      lines,
      ROUND(p05, 0) AS p05,
      ROUND(p95, 0) AS p95,
      ROUND(p95 / p05, 2) AS p95_p05_ratio
    FROM stats
    ORDER BY p95_p05_ratio DESC
    LIMIT 10
  `;
}

export interface CsvRejectInfo {
  rejectedCount: number;
  sampleRows: Array<Record<string, unknown>>;
}

export function buildRepeatedHeaderPredicate(colNames: string[]): string {
  if (colNames.length < 2) return "FALSE";
  const nonEmptyTerms = colNames.map(
    (name) =>
      `CASE WHEN ${quoteIdent(name)} IS NOT NULL AND TRIM(CAST(${quoteIdent(name)} AS VARCHAR)) <> '' THEN 1 ELSE 0 END`,
  );
  const matchTerms = colNames.map((name) => {
    const lit = name.trim().toLowerCase().replaceAll("'", "''");
    return `CASE WHEN LOWER(TRIM(COALESCE(CAST(${quoteIdent(name)} AS VARCHAR), ''))) = '${lit}' THEN 1 ELSE 0 END`;
  });
  const nonEmptySum = `(${nonEmptyTerms.join(" + ")})`;
  const matchSum = `(${matchTerms.join(" + ")})`;
  return `(${nonEmptySum} >= 2 AND (${matchSum}) * 1.0 / (${nonEmptySum}) >= 0.6)`;
}

export interface BrowserScanResult {
  tables: TableProfile[];
  excludedTables: Record<string, ExcludedTableInfo>;
  traps: TrapWarning[];
}

export async function isolateAndScanWorkspace(
  runner: MinimalQueryRunner,
  tableNames: string[],
  sourceFileMap: Record<string, string>,
  csvRejectsByTable: Record<string, CsvRejectInfo> = {},
): Promise<BrowserScanResult> {
  const tables: TableProfile[] = [];
  const excludedTables: Record<string, ExcludedTableInfo> = {};
  const traps: TrapWarning[] = [];

  for (const tname of tableNames) {
    const rejectInfo = csvRejectsByTable[tname];
    if (rejectInfo && rejectInfo.rejectedCount > 0) {
      traps.push({
        code: "MALFORMED_CSV_ROWS",
        severity: "high",
        scope: "workspace",
        table: tname,
        column: null,
        title: `Skipped ${rejectInfo.rejectedCount} malformed CSV rows`,
        detail: `DuckDB rejected ${rejectInfo.rejectedCount} malformed CSV row(s) while importing ${sourceFileMap[tname] ?? tname}. Totals may be incomplete until the source file is repaired.`,
        affected_rows: rejectInfo.rejectedCount,
        sample_rows: rejectInfo.sampleRows,
      });
    }
    const qt = quoteIdent(tname);
    const desc = await runner.queryRows(`DESCRIBE ${qt}`);
    const colsInfo = desc.rows.map((r) => ({
      name: String(r[0] ?? ""),
      dtype: String(r[1] ?? "VARCHAR"),
    }));
    const dataCols = colsInfo.filter((c) => !c.name.startsWith("_"));
    const oidCol = dataCols.find((c) => isOrderIdColumn(c.name))?.name ?? null;
    const prodCol = dataCols.find((c) => isProductColumn(c.name))?.name ?? null;
    const statusCol =
      dataCols.find((c) => isStatusColumn(c.name))?.name ?? null;
    const dateCol =
      dataCols.find((c) => isDateColumn(c.name, c.dtype))?.name ?? null;
    const qtyCol =
      dataCols.find((c) => isQtyColumn(c.name, c.dtype))?.name ?? null;
    const amountCol =
      dataCols.find((c) => isAmountColumn(c.name, c.dtype))?.name ?? null;

    // 1. Non-destructive separation into <table>__excluded
    const exclName = `${tname}__excluded`;
    const qExcl = quoteIdent(exclName);
    const dataColList = dataCols.map((c) => quoteIdent(c.name)).join(", ");
    const srcFileLiteral = (sourceFileMap[tname] ?? `${tname}.csv`).replaceAll(
      "'",
      "''",
    );

    const repeatedHeaderPred = buildRepeatedHeaderPredicate(
      dataCols.map((c) => c.name),
    );
    const summaryPredParts: string[] = [];
    if (oidCol) {
      summaryPredParts.push(
        `(${quoteIdent(oidCol)} IS NULL OR TRIM(CAST(${quoteIdent(oidCol)} AS VARCHAR)) = '')`,
      );
    }
    if (prodCol) {
      summaryPredParts.push(
        `regexp_matches(LOWER(COALESCE(CAST(${quoteIdent(prodCol)} AS VARCHAR), '')), '^(tổng cộng|tong cong|cộng trang|cong trang|tổng kết|tong ket|total|grand total)$')`,
      );
    }
    const summaryPred =
      summaryPredParts.length > 0 ? summaryPredParts.join(" OR ") : "FALSE";

    const totalRowPredParts: string[] = [];
    if (prodCol) {
      totalRowPredParts.push(
        `regexp_matches(LOWER(COALESCE(CAST(${quoteIdent(prodCol)} AS VARCHAR), '')), '^(tổng|tong|cộng|cong|total|grand total)')`,
      );
    }
    const totalRowPred =
      totalRowPredParts.length > 0 ? totalRowPredParts.join(" OR ") : "FALSE";

    // Build reason classification: repeated headers, summary/footer, then exact duplicates among remaining rows
    const stagedName = `__sp_stage_${tname.replace(/[^a-zA-Z0-9_]/g, "_")}`;
    const qStaged = quoteIdent(stagedName);
    await runner.exec(`
      CREATE OR REPLACE TEMP TABLE ${qStaged} AS
      WITH numbered AS (
        SELECT
          *,
          CASE
            WHEN ${repeatedHeaderPred} THEN 'repeated_header'
            WHEN ${summaryPred} THEN
              CASE WHEN ${totalRowPred} THEN 'total_row' ELSE 'footer_note' END
            ELSE NULL
          END AS _sp_pre_reason
        FROM ${qt}
      ),
      deduped AS (
        SELECT
          *,
          CASE
            WHEN _sp_pre_reason IS NOT NULL THEN _sp_pre_reason
            WHEN ROW_NUMBER() OVER (PARTITION BY ${dataColList} ORDER BY "__source_row") > 1 THEN 'duplicate_export_row'
            ELSE NULL
          END AS "__excluded_reason"
        FROM numbered
      )
      SELECT * EXCLUDE (_sp_pre_reason) FROM deduped
    `);

    const exclCountRes = await runner.queryRows(
      `SELECT "__excluded_reason", COUNT(*) AS cnt FROM ${qStaged} WHERE "__excluded_reason" IS NOT NULL GROUP BY 1`,
    );

    if (exclCountRes.rows.length > 0) {
      const reasons: Record<string, number> = {};
      let totalExcluded = 0;
      for (const r of exclCountRes.rows) {
        const key = String(r[0] ?? "footer_note");
        const cnt = Number(r[1] ?? 0);
        reasons[key] = cnt;
        totalExcluded += cnt;
      }

      await runner.exec(`
        CREATE OR REPLACE TABLE ${qExcl} AS
        SELECT * FROM ${qStaged} WHERE "__excluded_reason" IS NOT NULL
      `);
      await runner.exec(`
        CREATE OR REPLACE TABLE ${qt} AS
        SELECT * EXCLUDE ("__excluded_reason") FROM ${qStaged} WHERE "__excluded_reason" IS NULL
      `);

      excludedTables[exclName] = {
        source_table: tname,
        rows: totalExcluded,
        reasons,
      };

      const nonDupCount =
        (reasons.total_row ?? 0) +
        (reasons.footer_note ?? 0) +
        (reasons.repeated_header ?? 0) +
        (reasons.shape_outlier ?? 0);
      if (nonDupCount > 0) {
        const sampleRes = await runner.queryRows(
          `SELECT * FROM ${qExcl} WHERE "__excluded_reason" <> 'duplicate_export_row' LIMIT 5`,
        );
        const sampleRows = sampleRes.rows.map((r) => {
          const obj: Record<string, unknown> = {
            __source_file: srcFileLiteral,
          };
          sampleRes.columns.forEach((col, i) => {
            if (r[i] !== null && r[i] !== undefined && r[i] !== "") {
              obj[col] = r[i];
            } else if (col.startsWith("__")) {
              obj[col] = r[i] ?? "";
            }
          });
          return obj;
        });
        traps.push({
          code: "EXCLUDED_SUMMARY_ROWS",
          severity: "warning",
          scope: "workspace",
          table: tname,
          column: null,
          title: `Separated ${nonDupCount} non-transaction rows`,
          detail: `Isolated ${nonDupCount} summary/footer rows into ${exclName}.`,
          affected_rows: nonDupCount,
          sample_rows: sampleRows,
        });
      }

      const dupCount = reasons.duplicate_export_row ?? 0;
      if (dupCount > 0) {
        const sampleRes = await runner.queryRows(
          `SELECT * FROM ${qExcl} WHERE "__excluded_reason" = 'duplicate_export_row' LIMIT 5`,
        );
        const sampleRows = sampleRes.rows.map((r) => {
          const obj: Record<string, unknown> = {};
          sampleRes.columns.forEach((col, i) => {
            if (r[i] !== null && r[i] !== undefined && r[i] !== "") {
              obj[col] = r[i];
            } else if (col.startsWith("__")) {
              obj[col] = r[i] ?? "";
            }
          });
          return obj;
        });
        traps.push({
          code: "DUPLICATE_EXPORT_ROWS",
          severity: "warning",
          scope: "workspace",
          table: tname,
          column: null,
          title: `Isolated ${dupCount} duplicate export rows`,
          detail: `Exact duplicate rows were isolated into ${exclName}.`,
          affected_rows: dupCount,
          sample_rows: sampleRows,
        });
      }
    }
    await runner.exec(`DROP TABLE IF EXISTS ${qStaged}`);

    // 2. Profile clean table
    const countRes = await runner.queryRows(`SELECT COUNT(*) FROM ${qt}`);
    const rowCount = Number(countRes.rows[0]?.[0] ?? 0);
    const colProfiles: ColumnProfileTuple[] = [];
    for (const c of colsInfo) {
      const qc = quoteIdent(c.name);
      const distRes = await runner.queryRows(
        `SELECT COUNT(DISTINCT ${qc}) FROM ${qt}`,
      );
      const distinctCount = Number(distRes.rows[0]?.[0] ?? 0);
      const sampRes = await runner.queryRows(
        `SELECT DISTINCT CAST(${qc} AS VARCHAR) FROM ${qt} WHERE ${qc} IS NOT NULL LIMIT 4`,
      );
      const samples = sampRes.rows
        .map((r) => String(r[0] ?? ""))
        .filter((s) => s.length > 0);
      colProfiles.push([c.name, c.dtype, distinctCount, samples]);
    }
    tables.push({
      name: tname,
      source: sourceFileMap[tname] ?? tname,
      rows: rowCount,
      columns: colProfiles,
    });

    if (rowCount === 0) continue;

    // 3. STATUS_FINGERPRINTS
    if (statusCol) {
      const stRes = await runner.queryRows(
        buildStatusFingerprintSql(tname, statusCol, oidCol, amountCol, dateCol),
      );
      if (stRes.rows.length > 0) {
        const sampleRows = stRes.rows.map((r) => {
          const label = String(r[0] ?? "");
          const rows = Number(r[1] ?? 0);
          const orders = Number(r[2] ?? 0);
          const negShare = Number(r[3] ?? 0);
          const span = String(r[4] ?? "");
          return {
            label,
            rows,
            orders,
            negative_amount_share: negShare,
            date_span: span,
            classification: classifyStatusLabel(label, negShare),
          };
        });
        const ambigLabels = sampleRows
          .filter((r) => r.classification === "ambiguous")
          .map((r) => r.label);
        if (ambigLabels.length > 0) {
          traps.push({
            code: "STATUS_FINGERPRINTS",
            severity: "warning",
            scope: "workspace",
            table: tname,
            column: statusCol,
            title: `Inconsistent status labels (${ambigLabels.length} need review)`,
            detail: `Status labels requiring verification in ${tname}.${statusCol}: ${ambigLabels.map((l) => `'${l}'`).join(", ")}.`,
            affected_rows: sampleRows
              .filter((r) => r.classification === "ambiguous")
              .reduce((s, r) => s + r.rows, 0),
            sample_rows: sampleRows,
          });
        }
      }
    }

    // 4. MIXED_UNIT_PRICE_SPREAD
    if (prodCol && qtyCol && amountCol) {
      const spreadRes = await runner.queryRows(
        buildPriceSpreadSql(tname, prodCol, qtyCol, amountCol),
      );
      if (spreadRes.rows.length > 0) {
        const sampleRows = spreadRes.rows.map((r) => ({
          product: String(r[0] ?? ""),
          lines: Number(r[1] ?? 0),
          p05: Number(r[2] ?? 0),
          p95: Number(r[3] ?? 0),
          p95_p05_ratio: Number(r[4] ?? 0),
        }));
        traps.push({
          code: "MIXED_UNIT_PRICE_SPREAD",
          severity: "high",
          scope: "workspace",
          table: tname,
          column: qtyCol,
          title: `Unit price spread >3x on ${sampleRows.length} items`,
          detail: `Detected >3x unit price spread across ${sampleRows.length} items in ${tname}.`,
          affected_rows: sampleRows.reduce((s, r) => s + r.lines, 0),
          sample_rows: sampleRows,
        });
      }
    }
  }

  return { tables, excludedTables, traps };
}
