import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { WorkspaceHome } from "@/components/home/workspace-home";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import type { InferenceMode } from "@/lib/types";

const WorkspaceAuditView = lazy(() =>
  import("@/components/audit/workspace-audit-view").then((m) => ({
    default: m.WorkspaceAuditView,
  })),
);

const QaWorkbench = lazy(() =>
  import("@/components/ask/qa-workbench").then((m) => ({
    default: m.QaWorkbench,
  })),
);

const WorkspaceSqlView = lazy(() =>
  import("@/components/sql/workspace-sql-view").then((m) => ({
    default: m.WorkspaceSqlView,
  })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex h-full min-h-[50dvh] w-full items-center justify-center bg-canvas text-ink-muted">
      <Loader2
        className="size-5 animate-spin"
        strokeWidth={1.7}
        aria-label="Loading view"
      />
    </div>
  );
}

function RootLayout() {
  const { activeWorkspaceId, viewportLocked, pageTitle } = useRouterState({
    select: (state) => {
      const leaf = state.matches[state.matches.length - 1];
      const rawId =
        (leaf?.params as { workspaceId?: string } | undefined)?.workspaceId ??
        undefined;
      const decodedId = rawId ? decodeURIComponent(rawId) : undefined;
      const routeId = leaf?.routeId;
      const isAudit = routeId === "/workspaces/$workspaceId";
      const pageTitle = !decodedId
        ? "SheetProof — Verifiable Spreadsheet Intelligence"
        : routeId === "/workspaces/$workspaceId/ask"
          ? `${decodedId} · Ask — SheetProof`
          : routeId === "/workspaces/$workspaceId/sql"
            ? `${decodedId} · SQL — SheetProof`
            : `${decodedId} · Data — SheetProof`;
      return {
        activeWorkspaceId: decodedId,
        viewportLocked: !isAudit,
        pageTitle,
      };
    },
  });

  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  return (
    <WorkspaceShell
      activeWorkspaceId={activeWorkspaceId}
      fullBleed
      viewportLocked={viewportLocked}
    >
      <Outlet />
    </WorkspaceShell>
  );
}

function NotFoundView() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-serif text-3xl font-normal text-ink">
        Page not found
      </h1>
      <p className="max-w-md text-sm text-ink-muted">
        The requested workspace or view does not exist.
      </p>
      <Link
        to="/"
        className="inline-flex h-9 items-center rounded-full bg-cta px-5 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Back to Home
      </Link>
    </div>
  );
}

const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFoundView,
});

export interface HomeSearchParams {
  intro?: string;
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  validateSearch: (search: Record<string, unknown>): HomeSearchParams => {
    const out: HomeSearchParams = {};
    if (search.intro === "1") out.intro = "1";
    return out;
  },
  component: WorkspaceHome,
});

const workspaceAuditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/workspaces/$workspaceId",
  component: function WorkspaceAuditRoute() {
    const { workspaceId } = workspaceAuditRoute.useParams();
    const decoded = decodeURIComponent(workspaceId);
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <WorkspaceAuditView key={decoded} workspaceId={decoded} />
      </Suspense>
    );
  },
});

export interface AskSearchParams {
  q?: string;
  mode?: InferenceMode;
  from?: string;
  c?: string;
  new?: string;
}

const workspaceAskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/workspaces/$workspaceId/ask",
  validateSearch: (search: Record<string, unknown>): AskSearchParams => {
    const out: AskSearchParams = {};
    if (typeof search.q === "string" && search.q) out.q = search.q;
    if (search.mode === "fast" || search.mode === "thorough") {
      out.mode = search.mode;
    }
    if (typeof search.from === "string" && search.from) out.from = search.from;
    if (typeof search.c === "string" && search.c) out.c = search.c;
    if (typeof search.new === "string" && search.new) out.new = search.new;
    return out;
  },
  component: function WorkspaceAskRoute() {
    const { workspaceId } = workspaceAskRoute.useParams();
    const decoded = decodeURIComponent(workspaceId);
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <QaWorkbench key={decoded} workspaceId={decoded} />
      </Suspense>
    );
  },
});

export interface SqlSearchParams {
  sql?: string;
}

const workspaceSqlRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/workspaces/$workspaceId/sql",
  validateSearch: (search: Record<string, unknown>): SqlSearchParams => {
    const out: SqlSearchParams = {};
    if (typeof search.sql === "string" && search.sql) out.sql = search.sql;
    return out;
  },
  component: function WorkspaceSqlRoute() {
    const { workspaceId } = workspaceSqlRoute.useParams();
    const decoded = decodeURIComponent(workspaceId);
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <WorkspaceSqlView key={decoded} workspaceId={decoded} />
      </Suspense>
    );
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  workspaceAuditRoute,
  workspaceAskRoute,
  workspaceSqlRoute,
]);

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultNotFoundComponent: NotFoundView,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
