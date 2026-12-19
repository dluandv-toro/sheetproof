"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApiError, getHealth } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import type { HealthResponse } from "@/lib/types";

export function HealthBanner() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getHealth();
      setHealth(data);
    } catch (err) {
      setHealth(null);
      setError(
        err instanceof ApiError
          ? err.detail
          : "Không thể kết nối tới backend API.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <Card className="border-hairline bg-surface shadow-none">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b border-hairline pb-4">
        <div className="space-y-1">
          <CardTitle className="text-base font-semibold text-ink">
            Trạng thái kết nối qua proxy Next.js (
            <code className="font-mono text-sm">/api/health</code>)
          </CardTitle>
          <CardDescription className="text-ink-muted">
            Mọi request từ trình duyệt đi qua rewrite proxy tới FastAPI để tránh
            CORS ở môi trường nội bộ.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadHealth()}
          disabled={loading}
          className="cursor-pointer whitespace-nowrap"
        >
          <RefreshCw
            className={`size-4 ${loading ? "animate-spin" : ""}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          Kiểm tra lại
        </Button>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        <output aria-live="polite" className="sr-only">
          {loading
            ? "Đang kiểm tra kết nối backend SheetProof."
            : error
              ? `Lỗi kết nối: ${error}`
              : health
                ? `Đã kết nối backend, có ${health.workspaces_count} sổ dữ liệu.`
                : ""}
        </output>

        {loading && !health && !error && (
          <div className="flex items-center gap-2 text-sm text-ink-muted">
            <Loader2
              className="size-4 animate-spin"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Đang kiểm tra kết nối tới FastAPI…
          </div>
        )}

        {error && (
          <Alert className="border-danger-border bg-danger-bg text-danger">
            <AlertTriangle
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <AlertTitle>Chưa kết nối được Backend API</AlertTitle>
            <AlertDescription className="text-danger/90">
              {error}
            </AlertDescription>
          </Alert>
        )}

        {health && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-verified-border bg-verified-bg px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-verified">
                <CheckCircle2
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">Backend FastAPI</span>
              </div>
              <p className="mt-1 font-mono text-sm font-semibold text-ink tabular-nums">
                {health.status.toUpperCase()}
              </p>
            </div>

            <div className="rounded-md border border-hairline bg-recessed/50 px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                <ShieldCheck
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">Mô hình LLM</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <Badge
                  variant="outline"
                  className={
                    health.llm_configured
                      ? "border-verified-border bg-verified-bg text-verified whitespace-nowrap"
                      : "border-warning-border bg-warning-bg text-warning whitespace-nowrap"
                  }
                >
                  {health.llm_configured ? "Sẵn sàng" : "Chưa cấu hình"}
                </Badge>
                {health.model_name && (
                  <span className="min-w-0 truncate font-mono text-xs text-ink-muted">
                    {health.model_name}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-md border border-hairline bg-recessed/50 px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                <Database
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">Sổ dữ liệu</span>
              </div>
              <p className="mt-1 font-mono text-sm font-semibold text-ink tabular-nums">
                {formatNumber(health.workspaces_count)} sổ
              </p>
            </div>

            <div className="rounded-md border border-hairline bg-recessed/50 px-3.5 py-3">
              <div className="text-xs font-medium text-ink-muted whitespace-nowrap">
                Giới hạn chế độ Nhanh
              </div>
              <p className="mt-1 font-mono text-sm font-semibold text-ink tabular-nums">
                {health.fast_budget.wave1_samples}+
                {health.fast_budget.wave2_samples} • max{" "}
                {health.fast_budget.max_llm_calls} calls •{" "}
                {health.fast_budget.total_timeout_s}s
              </p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
