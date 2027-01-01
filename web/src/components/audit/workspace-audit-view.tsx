"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useMemo, useState } from "react";
import { useExecutionAdapter } from "@/adapters/context";
import { RulebookViewer } from "@/components/audit/rulebook-viewer";
import { SchemaTablesPanel } from "@/components/audit/schema-tables-panel";
import { TrapAuditPanel } from "@/components/audit/trap-audit-panel";
import { useWorkspaceShell } from "@/components/layout/workspace-shell";
import { WorkspaceTopbar } from "@/components/layout/workspace-topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError } from "@/lib/api";
import { formatDurationMs, formatNumber } from "@/lib/format";
import { EDITORIAL_SPRING } from "@/lib/motion";
import { queryKeys, useWorkspaceDetailQuery } from "@/lib/queries";
import { savePlaygroundSqlHandoff } from "@/lib/sql-handoff";

export function WorkspaceAuditView({ workspaceId }: { workspaceId: string }) {
  const adapter = useExecutionAdapter();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { requestDelete, health, refreshAll } = useWorkspaceShell();
  const wsQuery = useWorkspaceDetailQuery(workspaceId);
  const ws = wsQuery.data ?? null;
  const loading = wsQuery.isPending;
  const error = wsQuery.error
    ? wsQuery.error instanceof ApiError
      ? wsQuery.error.detail
      : `Unable to load workspace ${workspaceId}.`
    : null;
  const [activeTab, setActiveTab] = useState("traps");

  const [semanticOpen, setSemanticOpen] = useState(false);
  const [optViews, setOptViews] = useState(true);
  const [optDebts, setOptDebts] = useState(false);
  const [buildingSemantic, setBuildingSemantic] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    await wsQuery.refetch();
  }, [wsQuery]);

  const stats = useMemo(() => {
    if (!ws) return null;
    const totalRows = (ws.meta.tables ?? []).reduce(
      (sum, t) => sum + (t.rows ?? 0),
      0,
    );
    const highCount = ws.traps.filter((t) => t.severity === "high").length;
    const warningCount = ws.traps.filter(
      (t) => t.severity === "warning",
    ).length;
    const excludedCount = Object.values(ws.meta.excluded_tables ?? {}).reduce(
      (sum, item) => sum + (item.rows ?? 0),
      0,
    );
    const docCount =
      (ws.rulebook?.trim() ? 1 : 0) + (ws.meta.readme?.trim() ? 1 : 0);
    return {
      tableCount: (ws.meta.tables ?? []).length,
      totalRows,
      highCount,
      warningCount,
      excludedCount,
      docCount,
    };
  }, [ws]);

  async function handleBuildSemantic() {
    if (!optViews && !optDebts) {
      setSemanticError("Select at least one layer (Views or Debt ledger).");
      return;
    }
    setBuildingSemantic(true);
    setSemanticError(null);
    try {
      const updated = await adapter.buildSemantic(workspaceId, {
        build_views: optViews,
        build_debts: optDebts,
      });
      queryClient.setQueryData(
        queryKeys.workspace(workspaceId, adapter.mode),
        updated,
      );
      setSemanticOpen(false);
      await refreshAll();
    } catch (err) {
      setSemanticError(
        err instanceof ApiError
          ? err.detail
          : "Unable to optimize semantic layer for this workspace.",
      );
    } finally {
      setBuildingSemantic(false);
    }
  }

  const handleInspectSql = useCallback(
    (sql: string) => {
      savePlaygroundSqlHandoff(workspaceId, sql);
      void navigate({
        to: "/workspaces/$workspaceId/sql",
        params: { workspaceId },
      });
    },
    [navigate, workspaceId],
  );

  const actionsMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Workspace actions"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <MoreHorizontal
          className="size-4"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          disabled={loading}
          onClick={() => void loadWorkspace()}
          className="cursor-pointer gap-2"
        >
          <RefreshCw
            className={`size-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Refresh audit
        </DropdownMenuItem>
        {adapter.capabilities.semanticBuild && (
          <DropdownMenuItem
            onClick={() => {
              setSemanticError(null);
              setOptViews(!ws?.semantic_layer?.has_views);
              setOptDebts(false);
              setSemanticOpen(true);
            }}
            className="cursor-pointer gap-2"
          >
            <Sparkles className="size-3.5 text-verified" aria-hidden="true" />
            Optimize queries / debt
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => requestDelete(workspaceId)}
          className="cursor-pointer gap-2 text-danger focus:text-danger"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          Delete workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <WorkspaceTopbar
        workspaceId={workspaceId}
        activeView="data"
        subtitle={
          stats
            ? `${formatNumber(stats.tableCount)} ${stats.tableCount === 1 ? "table" : "tables"} · ${formatNumber(stats.totalRows)} rows`
            : null
        }
        semantic={ws?.semantic_layer}
        rightSlot={actionsMenu}
      />

      <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        <output aria-live="polite" className="sr-only">
          {loading
            ? `Loading audit report for ${workspaceId}.`
            : error
              ? `Error: ${error}`
              : ws
                ? `Loaded ${workspaceId} with ${ws.traps.length} warnings.`
                : ""}
        </output>

        {loading && !ws ? (
          <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface px-5 py-10 text-sm text-ink-muted">
            <Loader2
              className="size-4 animate-spin"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Loading audit report for{" "}
            <code className="font-mono">{workspaceId}</code>…
          </div>
        ) : error || !ws || !stats ? (
          <Alert className="border-danger-border bg-danger-bg text-danger">
            <AlertTriangle
              className="size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <AlertTitle>
              Unable to open{" "}
              <code className="font-mono text-sm">{workspaceId}</code>
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-danger/90">
              <span>{error ?? "No workspace data returned."}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadWorkspace()}
                className="cursor-pointer rounded-full border-danger-border bg-surface text-ink"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {/* Editorial Stat Strip — unboxed border-y with thin vertical dividers */}
            <dl className="grid grid-cols-2 gap-y-3 border-y border-hairline py-4 sm:grid-cols-5 sm:divide-x sm:divide-hairline">
              <div className="pr-4">
                <dd className="font-sans text-xl font-semibold tracking-tight text-ink tabular-nums">
                  {formatNumber(stats.tableCount)}
                </dd>
                <dt className="mt-0.5 text-[11px] text-ink-muted">
                  {stats.tableCount === 1 ? "Main table" : "Main tables"}
                </dt>
              </div>
              <div className="sm:px-4">
                <dd className="font-sans text-xl font-semibold tracking-tight text-ink tabular-nums">
                  {formatNumber(stats.totalRows)}
                </dd>
                <dt className="mt-0.5 text-[11px] text-ink-muted">Rows</dt>
              </div>
              <div className="pr-4 sm:px-4">
                <dd className="font-sans text-xl font-semibold tracking-tight text-ink tabular-nums">
                  {formatNumber(stats.excludedCount)}
                </dd>
                <dt className="mt-0.5 text-[11px] text-ink-muted">
                  Excluded{" "}
                  <code className="font-mono text-[10px] text-ink-subtle">
                    (__excluded)
                  </code>
                </dt>
              </div>
              <div className="sm:px-4">
                <dd className="flex flex-wrap items-baseline gap-x-1.5 font-sans text-xl font-semibold tracking-tight text-ink tabular-nums">
                  <span>{formatNumber(ws.traps.length)}</span>
                  {stats.highCount > 0 && (
                    <span className="rounded-full bg-danger-bg px-2 py-0.5 font-sans text-[11px] font-medium text-danger">
                      {formatNumber(stats.highCount)} high
                    </span>
                  )}
                </dd>
                <dt className="mt-0.5 text-[11px] text-ink-muted">
                  {ws.traps.length === 1 ? "Warning" : "Warnings"}
                </dt>
              </div>
              <div className="col-span-2 sm:col-span-1 sm:pl-4">
                <dd className="font-sans text-xl font-semibold tracking-tight text-ink tabular-nums">
                  {formatDurationMs(ws.opened_ms)}
                </dd>
                <dt className="mt-0.5 text-[11px] text-ink-muted">Load time</dt>
              </div>
            </dl>

            {/* Shared layoutId underline tabs */}
            <Tabs
              value={activeTab}
              onValueChange={(next) => {
                if (typeof next === "string") setActiveTab(next);
              }}
              className="space-y-4"
            >
              <TabsList
                variant="line"
                className="h-auto w-full max-w-full justify-start gap-6 rounded-none border-b border-hairline bg-transparent p-0"
              >
                <TabsTrigger
                  value="traps"
                  className="relative flex-none cursor-pointer rounded-none px-0 pt-1 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:hidden"
                >
                  <span>Data Traps</span>
                  <span className="ml-1 font-mono text-xs text-ink-muted tabular-nums">
                    {formatNumber(ws.traps.length)}
                  </span>
                  {activeTab === "traps" && (
                    <motion.span
                      layoutId="audit-tab-underline"
                      transition={EDITORIAL_SPRING}
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-accent"
                    />
                  )}
                </TabsTrigger>

                <TabsTrigger
                  value="rulebook"
                  className="relative flex-none cursor-pointer rounded-none px-0 pt-1 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:hidden"
                >
                  <span>Documents</span>
                  {stats.docCount > 0 && (
                    <span className="ml-1 font-mono text-xs text-ink-muted tabular-nums">
                      {formatNumber(stats.docCount)}
                    </span>
                  )}
                  {activeTab === "rulebook" && (
                    <motion.span
                      layoutId="audit-tab-underline"
                      transition={EDITORIAL_SPRING}
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-accent"
                    />
                  )}
                </TabsTrigger>

                <TabsTrigger
                  value="schema"
                  className="relative flex-none cursor-pointer rounded-none px-0 pt-1 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:hidden"
                >
                  <span>Schema</span>
                  <span className="ml-1 font-mono text-xs text-ink-muted tabular-nums">
                    {formatNumber(stats.tableCount)}
                  </span>
                  {activeTab === "schema" && (
                    <motion.span
                      layoutId="audit-tab-underline"
                      transition={EDITORIAL_SPRING}
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-accent"
                    />
                  )}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="traps">
                <TrapAuditPanel
                  traps={ws.traps}
                  onInspectSql={handleInspectSql}
                />
              </TabsContent>

              <TabsContent value="rulebook">
                <RulebookViewer
                  rulebook={ws.rulebook}
                  rulebookSha256={ws.meta.rulebook_sha256}
                  readme={ws.meta.readme}
                />
              </TabsContent>

              <TabsContent value="schema">
                <SchemaTablesPanel
                  meta={ws.meta}
                  onInspectSql={handleInspectSql}
                />
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>

      <Dialog
        open={semanticOpen}
        onOpenChange={(next) => {
          if (!buildingSemantic) setSemanticOpen(next);
        }}
      >
        <DialogContent className="gap-0 overflow-hidden border-hairline p-0 sm:max-w-md">
          <DialogHeader className="border-b border-subtle-border px-5 py-3.5">
            <DialogTitle className="font-serif text-lg font-medium tracking-[-0.015em] text-ink">
              Optimize semantic layer
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-muted">
              Build canonical sales views or debt ledger tables using your LLM
              to improve multi-table accuracy.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 px-5 py-4 text-xs">
            {!health?.llm_configured && (
              <Alert className="border-warning-border bg-warning-bg text-warning">
                <AlertDescription className="text-xs text-ink">
                  LLM provider is not configured. Add credentials to{" "}
                  <code className="font-mono">.env</code> before running
                  semantic optimization.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-ink">
                  Canonical sales views ({"v_sales"})
                </p>
                <p className="text-ink-muted">
                  Normalize status labels, line items, and unit prices.
                </p>
              </div>
              <Switch
                checked={optViews}
                disabled={buildingSemantic}
                onCheckedChange={(checked) => setOptViews(Boolean(checked))}
                aria-label="Build canonical sales views"
              />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-subtle-border pt-3">
              <div>
                <p className="font-medium text-ink">
                  Debt ledger views ({"v_debt"})
                </p>
                <p className="text-ink-muted">
                  Enable only for workspaces tracking receivables and payments.
                </p>
              </div>
              <Switch
                checked={optDebts}
                disabled={buildingSemantic}
                onCheckedChange={(checked) => setOptDebts(Boolean(checked))}
                aria-label="Build debt ledger views"
              />
            </div>

            {semanticError && (
              <Alert className="border-danger-border bg-danger-bg text-danger">
                <AlertDescription className="text-xs text-danger">
                  {semanticError}
                </AlertDescription>
              </Alert>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle-border bg-surface-subtle px-5 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={buildingSemantic}
              onClick={() => setSemanticOpen(false)}
              className="cursor-pointer rounded-full bg-surface text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                buildingSemantic ||
                (!optViews && !optDebts) ||
                !health?.llm_configured
              }
              onClick={() => void handleBuildSemantic()}
              className="cursor-pointer rounded-full bg-cta text-xs text-cta-fg hover:bg-cta/90"
            >
              {buildingSemantic ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Building…
                </>
              ) : (
                "Optimize"
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
