/** The import rules of docs/architecture/patterns.md that need more than one file to check; eslint.config.mjs holds the others. */
const API = "^apps/api/src"
const WEB = "^apps/web/src"
const ROUTES = `${WEB}/routes`
const ROUTE_FOLDERS = "(components|hooks|lib)"
const ENTRY_POINTS = `(${WEB}/(main\\.tsx|service-worker\\.ts)|${API}/(index|e2e)\\.ts)$`

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    {
      name: "no-cycles",
      comment: "Move what both modules need into a third one.",
      severity: "error",
      from: { path: "^(apps|infra)/" },
      to: { circular: true },
    },
    {
      // A contract is built from domain values, and the domain reads the contract's types back.
      name: "no-cycles-in-shared-code",
      comment: "Move what both modules need into a third one.",
      severity: "error",
      from: { path: "^(contracts|domain)/" },
      to: { circular: true, viaOnly: { dependencyTypesNot: ["type-only"] } },
    },
    {
      name: "no-unused-modules",
      comment:
        "No entry point reaches this file: delete it, or import it where it is needed.",
      severity: "error",
      from: { path: ENTRY_POINTS },
      to: {
        path: "^(apps|contracts|domain|infra)/",
        pathNot: ENTRY_POINTS,
        reachable: false,
      },
    },
    {
      name: "no-import-between-routes",
      comment:
        "Code two routes use moves to the shared components/, hooks/ or lib/.",
      severity: "error",
      from: { path: `${ROUTES}/([^/]+)/` },
      to: { path: `${ROUTES}/`, pathNot: `${ROUTES}/$1/` },
    },
    {
      name: "no-import-between-nested-routes",
      comment:
        "Code two nested routes use moves to their parent's components/, hooks/ or lib/.",
      severity: "error",
      from: { path: `${ROUTES}/([^/]+)/([^/]+)/` },
      to: {
        path: `${ROUTES}/$1/[^/]+/`,
        pathNot: `${ROUTES}/$1/($2|components|hooks|lib)/`,
      },
    },
    {
      name: "no-import-from-a-nested-route",
      comment:
        "Code a route and its nested route use moves to the parent's components/, hooks/ or lib/.",
      severity: "error",
      from: { path: `${ROUTES}/([^/]+)/index\\.tsx$` },
      to: {
        path: `${ROUTES}/$1/[^/]+/`,
        pathNot: `${ROUTES}/$1/${ROUTE_FOLDERS}/`,
      },
    },
    {
      name: "shared-web-code-knows-no-route",
      comment:
        "Pass in what the route knows, or move this file into the route.",
      severity: "error",
      from: {
        path: `${WEB}/(api|components|hooks|lib)/`,
        // It shows a whole screen in place of the route the user can't open.
        pathNot: `${WEB}/components/shell/auth-gate\\.tsx$`,
      },
      to: { path: `${ROUTES}/` },
    },
    {
      name: "lib-and-api-use-no-hook-or-component",
      comment: "The caller passes in what a hook or component holds.",
      severity: "error",
      from: { path: [`${WEB}/.*lib/`, `${WEB}/api/`] },
      to: { path: `${WEB}/.*(components|hooks)/` },
    },
    {
      name: "hooks-use-no-component",
      comment:
        "A hook returns data or handlers, and the component renders them.",
      severity: "error",
      from: { path: `${WEB}/.*hooks/` },
      to: { path: `${WEB}/.*components/` },
    },
    {
      name: "no-import-of-another-feature-s-routes",
      comment: "Import the function behind the route.",
      severity: "error",
      from: { path: `${API}/features/([^/]+)/` },
      to: {
        path: `${API}/features/[^/]+/routes\\.ts$`,
        pathNot: `${API}/features/$1/`,
      },
    },
    {
      name: "no-features-that-import-each-other",
      comment:
        "Move what both features need into one of them, or into domain/.",
      severity: "error",
      scope: "folder",
      from: { path: `${API}/features/` },
      to: { circular: true, path: `${API}/features/` },
    },
    {
      name: "http-uses-no-feature",
      comment: "http/ holds what every request shares, whatever the feature.",
      severity: "error",
      from: {
        path: `${API}/http/`,
        // The auth feature owns the session cookie.
        pathNot: `${API}/http/require-session\\.ts$`,
      },
      to: { path: `${API}/features/` },
    },
    {
      name: "db-uses-no-other-api-code",
      comment: "Declare the type beside the repository that takes it.",
      severity: "error",
      from: { path: `${API}/db/` },
      to: { path: `${API}/`, pathNot: `${API}/db/` },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    // Type imports count too.
    tsPreCompilationDeps: true,
    // The one config that knows every alias.
    tsConfig: { fileName: "tests/tsconfig.json" },
  },
}
