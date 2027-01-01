export type ChartKind = "bar" | "line";
export type ColumnValueKind = "number" | "date" | "text";

export interface DetectedChartMetric {
  name: string;
  index: number;
}

export interface DetectedChartConfig {
  xKey: string;
  xIndex: number;
  yKeys: DetectedChartMetric[];
  defaultKind: ChartKind;
  data: Array<Record<string, string | number | null>>;
}

export interface ColumnQuickStat {
  name: string;
  kind: ColumnValueKind;
  nonNullCount: number;
  nullCount: number;
  nullPct: number;
  distinctCount: number;
  min: string | null;
  max: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}(?:-\d{2})?(?:[T\s].*)?$/;
const TIME_COL_NAME_RE =
  /(?:^|[_\s])(?:date|ngay|ngày|thang|tháng|month|week|tuan|tuần|year|nam|năm|period|ky|kỳ|quarter|quy|quý)(?:$|[_\s])/i;

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || value === "";
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.trim().replaceAll(",", "");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function classifyColumn(rows: unknown[][], colIndex: number): ColumnValueKind {
  let hasNum = false;
  let allNum = true;
  let hasDate = false;
  let allDate = true;

  for (const row of rows) {
    const val = row[colIndex];
    if (isBlank(val)) continue;
    const num = toFiniteNumber(val);
    if (typeof val === "number" && Number.isFinite(val)) {
      hasNum = true;
      allDate = false;
    } else if (typeof val === "string" && ISO_DATE_RE.test(val.trim())) {
      hasDate = true;
      allNum = false;
    } else if (num !== null && typeof val === "string") {
      hasNum = true;
      allDate = false;
    } else {
      allNum = false;
      allDate = false;
      break;
    }
  }

  if (hasNum && allNum) return "number";
  if (hasDate && allDate) return "date";
  return "text";
}

function truncateAxisLabel(label: string, max = 22): string {
  if (label.length <= max) return label;
  return `${label.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Pure heuristic detecting whether a SQL/Proof result table can be plotted
 * cleanly as a bar or line chart (2–60 rows, >= 1 label/date + >= 1 numeric col).
 */
export function detectResultChart(
  columns: string[],
  rows: unknown[][],
): DetectedChartConfig | null {
  if (columns.length < 2 || rows.length < 2 || rows.length > 60) {
    return null;
  }

  const kinds = columns.map((_, idx) => classifyColumn(rows, idx));

  let xIndex = kinds.indexOf("date");
  if (xIndex === -1) {
    xIndex = kinds.indexOf("text");
  }
  if (xIndex === -1) {
    // Fallback for numeric period columns like year/month when >= 2 numeric cols exist.
    xIndex = TIME_COL_NAME_RE.test(columns[0] ?? "") ? 0 : -1;
  }
  if (xIndex === -1) return null;

  const yKeys: DetectedChartMetric[] = [];
  for (let i = 0; i < columns.length && yKeys.length < 3; i += 1) {
    if (i === xIndex) continue;
    if (kinds[i] === "number") {
      yKeys.push({ name: columns[i] ?? `metric_${i}`, index: i });
    }
  }
  if (yKeys.length === 0) return null;

  const xColName = columns[xIndex] ?? "label";
  const defaultKind: ChartKind =
    kinds[xIndex] === "date" || TIME_COL_NAME_RE.test(xColName)
      ? "line"
      : "bar";

  const data = rows.map((row) => {
    const rawX = row[xIndex];
    const fullLabel = isBlank(rawX) ? "NULL" : String(rawX).trim();
    const record: Record<string, string | number | null> = {
      __label: truncateAxisLabel(fullLabel),
      __fullLabel: fullLabel,
    };
    for (const metric of yKeys) {
      record[`m_${metric.index}`] = isBlank(row[metric.index])
        ? null
        : toFiniteNumber(row[metric.index]);
    }
    return record;
  });

  return {
    xKey: xColName,
    xIndex,
    yKeys,
    defaultKind,
    data,
  };
}

function formatStatNumber(n: number): string {
  if (Number.isInteger(n)) {
    return new Intl.NumberFormat("en-US").format(n);
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
  }).format(n);
}

/**
 * Pure single-pass column profiler (MotherDuck-style quick stats) over
 * in-memory query result rows — zero extra DuckDB queries required.
 */
export function computeColumnQuickStats(
  columns: string[],
  rows: unknown[][],
): ColumnQuickStat[] {
  const totalRows = rows.length;
  return columns.map((name, colIdx) => {
    const kind = classifyColumn(rows, colIdx);
    const distinct = new Set<string>();
    let nonNullCount = 0;
    let nullCount = 0;
    let numMin = Number.POSITIVE_INFINITY;
    let numMax = Number.NEGATIVE_INFINITY;
    let strMin: string | null = null;
    let strMax: string | null = null;

    for (const row of rows) {
      const val = row[colIdx];
      if (isBlank(val)) {
        nullCount += 1;
        continue;
      }
      nonNullCount += 1;
      const str = String(val).trim();
      distinct.add(str);
      if (kind === "number") {
        const n = toFiniteNumber(val);
        if (n !== null) {
          if (n < numMin) numMin = n;
          if (n > numMax) numMax = n;
        }
      } else if (kind === "date") {
        if (strMin === null || str < strMin) strMin = str;
        if (strMax === null || str > strMax) strMax = str;
      }
    }

    const nullPct = totalRows > 0 ? (nullCount / totalRows) * 100 : 0;
    let min: string | null = null;
    let max: string | null = null;
    if (kind === "number" && Number.isFinite(numMin)) {
      min = formatStatNumber(numMin);
      max = formatStatNumber(numMax);
    } else if (kind === "date" && strMin !== null && strMax !== null) {
      min = strMin.slice(0, 10);
      max = strMax.slice(0, 10);
    }

    return {
      name,
      kind,
      nonNullCount,
      nullCount,
      nullPct,
      distinctCount: distinct.size,
      min,
      max,
    };
  });
}
