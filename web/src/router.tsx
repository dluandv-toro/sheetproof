import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import { QaWorkbench } from "@/components/ask/qa-workbench";
import { WorkspaceAuditView } from "@/components/audit/workspace-audit-view";
import { WorkspaceHome } from "@/components/home/workspace-home";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { WorkspaceSqlView } from "@/components/sql/workspace-sql-view";
import type { InferenceMode } from "@/lib/types";

function RootLayout() {
  const { activeWorkspaceId, viewportLocked } = useRouterState({
    select: (state) => {
      const leaf = state.matches[state.matches.length - 1];
      const rawId =
        (leaf?.params as { workspaceId?: string } | undefined)?.workspaceId ??
        undefined;
      const decodedId = rawId ? decodeURIComponent(rawId) : undefined;
      const routeId = leaf?.routeId;
      const isAudit = routeId === "/workspaces/$workspaceId";
      return {
        activeWorkspaceId: decodedId,
        viewportLocked: !isAudit,
      };
    },
  });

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
        className="inline-flex h-9 items-center rounded-full bg-primary px-5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: WorkspaceHome,
});

const workspaceAuditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/workspaces/$workspaceId",
  component: function WorkspaceAuditRoute() {
    const { workspaceId } = workspaceAuditRoute.useParams();
    const decoded = decodeURIComponent(workspaceId);
    return <WorkspaceAuditView key={decoded} workspaceId={decoded} />;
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
    return <QaWorkbench key={decoded} workspaceId={decoded} />;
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
    return <WorkspaceSqlView key={decoded} workspaceId={decoded} />;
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
