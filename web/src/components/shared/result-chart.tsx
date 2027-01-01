"use client";

import { BarChart3, TrendingUp } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartKind, DetectedChartConfig } from "@/lib/chart-detect";
import { formatNumber } from "@/lib/format";

const SERIES_COLORS = [
  "var(--status-verified)",
  "var(--status-info)",
  "var(--status-warning)",
];

function formatCompactAxis(value: unknown): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value ?? "");
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n);
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number | string | null;
  color?: string;
  payload?: Record<string, string | number | null>;
}

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const fullLabel = String(
    payload[0]?.payload?.__fullLabel ?? payload[0]?.payload?.__label ?? "",
  );
  return (
    <div className="min-w-36 rounded-lg border border-hairline bg-surface-elevated px-3 py-2 text-xs shadow-(--shadow-popover)">
      <p className="mb-1.5 max-w-56 truncate font-medium text-ink">
        {fullLabel}
      </p>
      <div className="space-y-1">
        {payload.map((entry) => {
          const val =
            typeof entry.value === "number"
              ? formatNumber(entry.value)
              : String(entry.value ?? "—");
          return (
            <div
              key={`${entry.name ?? "metric"}-${String(entry.color ?? "")}`}
              className="flex items-center justify-between gap-4"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-muted">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: entry.color ?? SERIES_COLORS[0],
                  }}
                  aria-hidden="true"
                />
                <span className="truncate font-mono text-[11px]">
                  {entry.name}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[11px] font-medium text-ink tabular-nums">
                {val}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Shared lazy-loaded Recharts v3 visualizer for SQL Playground & Proof Inspector. */
export function ResultChart({
  config,
  height = 240,
  compact = false,
}: {
  config: DetectedChartConfig;
  height?: number;
  compact?: boolean;
}) {
  const reduced = useReducedMotion();
  const [kind, setKind] = useState<ChartKind>(config.defaultKind);
  const [metricIdx, setMetricIdx] = useState<"all" | number>("all");

  const activeMetrics =
    metricIdx === "all"
      ? config.yKeys
      : config.yKeys.filter((m) => m.index === metricIdx);
  const effectiveMetrics =
    activeMetrics.length > 0 ? activeMetrics : [config.yKeys[0]];

  return (
    <div className={compact ? "space-y-2.5 p-3" : "space-y-3 p-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-ink-muted">
          <span className="truncate font-mono text-ink">{config.xKey}</span>
          <span>·</span>
          <span className="tabular-nums">{config.data.length} points</span>
          {config.yKeys.length > 1 && (
            <div className="ml-1 inline-flex items-center gap-1">
              <button
                type="button"
                aria-pressed={metricIdx === "all"}
                onClick={() => setMetricIdx("all")}
                className={`cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
                  metricIdx === "all"
                    ? "bg-recessed font-medium text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                All
              </button>
              {config.yKeys.map((m, i) => (
                <button
                  key={m.name}
                  type="button"
                  aria-pressed={metricIdx === m.index}
                  onClick={() => setMetricIdx(m.index)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] transition-colors ${
                    metricIdx === m.index
                      ? "bg-recessed font-medium text-ink"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{
                      backgroundColor: SERIES_COLORS[i % SERIES_COLORS.length],
                    }}
                    aria-hidden="true"
                  />
                  {m.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <fieldset className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-subtle-border bg-recessed/75 p-0.5 text-[11px]">
          <legend className="sr-only">Chart type</legend>
          <button
            type="button"
            aria-pressed={kind === "bar"}
            onClick={() => setKind("bar")}
            className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 transition-colors ${
              kind === "bar"
                ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <BarChart3 className="size-3" aria-hidden="true" />
            Bar
          </button>
          <button
            type="button"
            aria-pressed={kind === "line"}
            onClick={() => setKind("line")}
            className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 transition-colors ${
              kind === "line"
                ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <TrendingUp className="size-3" aria-hidden="true" />
            Line
          </button>
        </fieldset>
      </div>

      <div style={{ width: "100%", height }} className="min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          {kind === "bar" ? (
            <BarChart
              data={config.data}
              margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
              />
              <XAxis
                dataKey="__label"
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: "var(--border-hairline)" }}
                interval="preserveStartEnd"
              />
              <YAxis
                tickFormatter={formatCompactAxis}
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={52}
              />
              <Tooltip
                cursor={{ fill: "var(--bg-recessed)", opacity: 0.45 }}
                content={<ChartTooltip />}
              />
              {effectiveMetrics.map((metric) => {
                const colorIdx = config.yKeys.findIndex(
                  (y) => y.index === metric.index,
                );
                return (
                  <Bar
                    key={metric.name}
                    dataKey={`m_${metric.index}`}
                    name={metric.name}
                    fill={SERIES_COLORS[colorIdx % SERIES_COLORS.length]}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive={!reduced}
                    animationDuration={280}
                  />
                );
              })}
            </BarChart>
          ) : (
            <LineChart
              data={config.data}
              margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
              />
              <XAxis
                dataKey="__label"
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: "var(--border-hairline)" }}
                interval="preserveStartEnd"
              />
              <YAxis
                tickFormatter={formatCompactAxis}
                tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={52}
              />
              <Tooltip
                cursor={{ stroke: "var(--border-hairline)" }}
                content={<ChartTooltip />}
              />
              {effectiveMetrics.map((metric) => {
                const colorIdx = config.yKeys.findIndex(
                  (y) => y.index === metric.index,
                );
                const stroke = SERIES_COLORS[colorIdx % SERIES_COLORS.length];
                return (
                  <Line
                    key={metric.name}
                    type="monotone"
                    dataKey={`m_${metric.index}`}
                    name={metric.name}
                    stroke={stroke}
                    strokeWidth={2}
                    dot={{ r: 3, fill: stroke, strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: stroke, strokeWidth: 0 }}
                    connectNulls
                    isAnimationActive={!reduced}
                    animationDuration={280}
                  />
                );
              })}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
