import path from "node:path"
import { fileURLToPath } from "node:url"
import js from "@eslint/js"
import { FlatCompat } from "@eslint/eslintrc"
import betterTailwindcss from "eslint-plugin-better-tailwindcss"

import prettierConfig from "./prettier.config.mjs"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
})

// A Tailwind arbitrary value at a class-token boundary: `p-[13px]`, `bg-primary/[0.5]`, `[mask-type:luminance]`.
// Bracketed variants (`data-[state=open]:`) are followed by `:`, so the lookahead lets them through. `\x2f` is a slash, which esquery's regex syntax can't hold.
const ARBITRARY_VALUE =
  "(^|[\\s:])(-?[a-z][\\w-]*-\\[[^\\]\\s]*\\]|-?[a-z][\\w-]*\\x2f\\[[^\\]\\s]*\\]|\\[[a-z-]+:[^\\]\\s]+\\])(\\x2f[\\w.]+)?(?=\\s|$)"
const ARBITRARY_VALUE_MESSAGE =
  "Arbitrary Tailwind values bypass the ADR 0051 scale: use a scale utility, or name the value in src/styles/tokens.css."

// Besides the plugin's defaults (`className`, `cn`, `cva`): props and constants whose name ends in "Class", tables of classes, and react-day-picker's `classNames`.
const CLASS_SELECTORS = {
  extends: [
    {
      kind: "attribute",
      name: "^(classNames|.*Class)$",
      match: [{ type: "strings" }, { type: "objectValues" }],
    },
    {
      kind: "variable",
      name: "^(.*Class|GRID_COLUMNS)$",
      match: [{ type: "strings" }, { type: "objectValues" }],
    },
  ],
}

const ASCII_ELLIPSIS = [
  {
    selector: "Literal[value=/\\.\\.\\.$/]",
    message: 'User-visible text ends in "…", never "...".',
  },
  {
    selector: "TemplateElement[value.raw=/\\.\\.\\.$/]",
    message: 'User-visible text ends in "…", never "...".',
  },
]

const NO_LOCALE_METHODS = {
  selector:
    "MemberExpression[property.name=/^toLocale(String|DateString|TimeString)$/]",
  message:
    "Numbers and dates follow the account's language: use lib/number-format.ts and lib/date-format.ts in the web, which take the language first.",
}
// `Intl.DateTimeFormat()` with no argument only reads the device's time zone.
const NO_OWN_FORMATTER = {
  selector:
    ":matches(NewExpression, CallExpression)[callee.object.name='Intl'][arguments.length>0]",
  message: NO_LOCALE_METHODS.message,
}
const NO_TO_FIXED = {
  selector: "MemberExpression[property.name='toFixed']",
  message: NO_LOCALE_METHODS.message,
}

const TEXT_MESSAGE =
  "Text a user reads goes through t() from useLanguage(); a literal shows up untranslated in the other languages."
const TEXT_PROPS =
  "/^(alt|aria-(description|label|placeholder|roledescription|valuetext)|description|hint|label|message|placeholder|title)$/"
// The brand and the unit symbols read the same in every language.
const LETTERS =
  "[value=/\\p{L}/u]:not([value=/^\\s*(Weekilo|cm|ft|in|kg|lb|ml)\\s*$/])"
/** Selects the literal text `parent` renders: directly, or through a template, a condition or a fallback. */
const literalTextIn = (parent) =>
  [
    `${parent} > Literal${LETTERS}`,
    `${parent} > TemplateLiteral > TemplateElement[value.raw=/\\p{L}/u]`,
    `${parent} > :matches(ConditionalExpression, LogicalExpression) > Literal${LETTERS}`,
  ].join(", ")
const NO_LITERAL_TEXT = [
  `:not(JSXElement[openingElement.name.name='code']) > JSXText${LETTERS}`,
  literalTextIn(":matches(JSXElement, JSXFragment) > JSXExpressionContainer"),
  `JSXAttribute[name.name=${TEXT_PROPS}] > Literal${LETTERS}`,
  literalTextIn(
    `JSXAttribute[name.name=${TEXT_PROPS}] > JSXExpressionContainer`,
  ),
].map((selector) => ({ selector, message: TEXT_MESSAGE }))

// Vite's dev optimizer pre-bundles a whole barrel (MBs over the LAN); the build tree-shakes it.
const WEB_BARREL_IMPORTS = [
  {
    name: "@phosphor-icons/react",
    message: 'Import each icon from "@phosphor-icons/react/dist/csr/<Icon>".',
  },
  {
    name: "react-day-picker/locale",
    message:
      'Import each locale from its own path: "react-day-picker/locale/en-US", "react-day-picker/locale/es" or "react-day-picker/locale/pt-BR".',
  },
]
const WEB_SYNTAX_BASE = [
  {
    selector: `Literal[value=/${ARBITRARY_VALUE}/]`,
    message: ARBITRARY_VALUE_MESSAGE,
  },
  {
    selector: `TemplateElement[value.raw=/${ARBITRARY_VALUE}/]`,
    message: ARBITRARY_VALUE_MESSAGE,
  },
  ...ASCII_ELLIPSIS,
  ...NO_LITERAL_TEXT,
  NO_LOCALE_METHODS,
  NO_TO_FIXED,
  {
    selector: "MemberExpression[property.name='randomUUID']",
    message:
      "crypto.randomUUID is undefined over plain HTTP (dev:lan on a phone): use newUuid() from @/lib/uuid.",
  },
]
const WEB_SYNTAX = [...WEB_SYNTAX_BASE, NO_OWN_FORMATTER]
const NO_RAW_BUTTON_IN_ROUTES = {
  selector: "JSXOpeningElement[name.name='button']",
  message:
    "Routes use a shared button (SettingsRow, Button, IconButton, OptionRow); docs/product/design-system.md says which. An exception is disabled in place with its reason.",
}
const LOG_CALL =
  "CallExpression:matches([callee.object.name='console'], [callee.property.name='log'], [callee.name='log'])"
const CAUGHT_ERROR = "Identifier[name=/^(cause|e|err|error)$/]"
const NO_RAW_ERROR_IN_LOGS = {
  selector: [
    `${LOG_CALL} > ${CAUGHT_ERROR}`,
    `${LOG_CALL} Property > ${CAUGHT_ERROR}.value`,
    `${LOG_CALL} TemplateLiteral > ${CAUGHT_ERROR}`,
    `${LOG_CALL} CallExpression:matches([callee.name='String'], [callee.property.name='stringify']) > ${CAUGHT_ERROR}`,
  ].join(", "),
  message:
    "A failed query carries its bound parameters (measurements, emails, token hashes): log describeError(error) from db/describe-error.ts.",
}
// Selectors every api file gets.
const API_SYNTAX = [
  ...ASCII_ELLIPSIS,
  NO_RAW_ERROR_IN_LOGS,
  {
    selector:
      "CallExpression[callee.property.name='json'][arguments.1.value>=400]",
    message:
      "Throw an AppError subclass from infra/errors.ts; handleAppError builds the failure body.",
  },
]
// Only code with no request user (or no request) builds repositories; the rest reads c.get("repositories").
const NO_REPOSITORY_CONSTRUCTION = {
  selector: "NewExpression[callee.name=/Repository$/]",
  message:
    'Read repositories from c.get("repositories"); only http/request-repositories.ts and code with no request user construct them.',
}
const REPOSITORY_CONSTRUCTION_ALLOWED = [
  "apps/api/src/db/**",
  "apps/api/src/e2e.ts",
  "apps/api/src/http/request-repositories.ts",
  "apps/api/src/features/auth/{oauth-flow,routes,session}.ts",
  "apps/api/src/features/reminders/{daily,water}-reminder.ts",
  "apps/api/src/features/reminders/weekly-summary.ts",
]
const SHARED_CODE_MESSAGE =
  "Each app imports only its own src/ plus root domain/ and contracts/."
const NO_API_SRC_IMPORT = {
  group: ["**/api/src/**"],
  message: SHARED_CODE_MESSAGE,
}
// zod stays out of the web bundle: web erases its contracts imports, so only type imports pass.
const WEB_CONTRACTS_TYPE_ONLY = {
  group: ["**/contracts/**", "@contracts/*"],
  message:
    "apps/web imports contracts type-only, so zod stays out of the bundle.",
  allowTypeImports: true,
}
const NO_RELATIVE_WEB_IMPORT = {
  group: [".", "..", "./*", "../*"],
  message:
    "Import web source through @/, @domain/*, @contracts/* or @errors, not relative paths.",
}
const NO_WEB_IMPORT = {
  group: ["**/web/src/**"],
  message: SHARED_CODE_MESSAGE,
}
const NO_RELATIVE_SHARED_IMPORT = {
  group: ["../**/domain/**", "../**/contracts/**", "../**/infra/**"],
  message:
    "Import root shared code through @domain/*, @contracts/* or @errors, not relative paths.",
}
const NO_DRIZZLE_OUTSIDE_DB = {
  // Queries stay behind repositories so the planned move to Postgres touches only them.
  group: ["drizzle-orm", "drizzle-orm/**"],
  message: "Queries go in src/db/ (repositories), never in a route or service.",
}
const NO_REACT_IN_LIB = {
  group: [
    "react",
    "react/*",
    "react-dom",
    "react-dom/*",
    "react-router",
    "react-router/*",
    "react-day-picker",
    "react-day-picker/*",
    "@tanstack/react-query",
    "@phosphor-icons/react",
    "@phosphor-icons/react/*",
  ],
  message: "lib/ holds pure logic without React (ADR 0061).",
}
const NO_API_VALUE_IMPORT_IN_LIB = {
  group: ["@/api/*"],
  message:
    "lib/ holds logic a unit test calls directly: the caller passes in what comes from api/ (ADR 0061).",
  allowTypeImports: true,
}
const SCREENS_USE_HOOKS_MESSAGE =
  "Routes and components read and write server data through the per-resource hooks in @/hooks (ADR 0059)."
const NO_QUERY_CLIENT_IN_SCREENS = {
  name: "@tanstack/react-query",
  importNames: ["useQueryClient"],
  message: SCREENS_USE_HOOKS_MESSAGE,
}
const NO_API_VALUE_IMPORT_IN_SCREENS = {
  group: ["@/api/*"],
  message: SCREENS_USE_HOOKS_MESSAGE,
  allowTypeImports: true,
}

// Flat config replaces rule options, so every entry for apps/web/src builds on the same restrictions.
const webImports = ({ paths = [], patterns = [] } = {}) => [
  "error",
  {
    paths: [...WEB_BARREL_IMPORTS, ...paths],
    patterns: [
      NO_API_SRC_IMPORT,
      WEB_CONTRACTS_TYPE_ONLY,
      NO_RELATIVE_WEB_IMPORT,
      ...patterns,
    ],
  },
]
const DOMAIN_IS_PURE_MESSAGE =
  "domain/ is pure: it imports only itself and, as types, contracts/ (docs/architecture/patterns.md)."
const NO_PACKAGE_IMPORT_IN_DOMAIN = {
  selector:
    ":matches(ImportDeclaration, ImportExpression, ExportNamedDeclaration, ExportAllDeclaration)[source.value=/^[^.]/]",
  message: DOMAIN_IS_PURE_MESSAGE,
}
const NO_CLOCK_MESSAGE =
  "domain/ and contracts/ are functions of their arguments: take the instant or the local date as a parameter (docs/architecture/patterns.md)."
const NO_CLOCK = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: NO_CLOCK_MESSAGE,
  },
  {
    selector: "CallExpression[callee.name='Date']",
    message: NO_CLOCK_MESSAGE,
  },
  {
    selector:
      "MemberExpression:matches([object.name='Date'][property.name='now'], [object.name='performance'], [object.name='Math'][property.name='random'])",
    message: NO_CLOCK_MESSAGE,
  },
]
const NO_IO_GLOBALS = [
  "console",
  "crypto",
  "document",
  "fetch",
  "localStorage",
  "navigator",
  "process",
  "setInterval",
  "setTimeout",
  "window",
].map((name) => ({ name, message: "domain/ and contracts/ do no I/O." }))
const DOMAIN_CONTRACTS_TYPE_ONLY = {
  group: ["**/contracts/**"],
  message: DOMAIN_IS_PURE_MESSAGE,
  allowTypeImports: true,
}

// A promise nobody awaits loses its error, and in a test it lets a failing assertion pass.
const promisesAwaited = (files, project) => ({
  files,
  languageOptions: {
    parserOptions: { project, tsconfigRootDir: __dirname },
  },
  rules: {
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/no-misused-promises": "error",
  },
})

export default [
  {
    ignores: [
      ".agents/**",
      ".e2e-state/**",
      "**/dist/**",
      "coverage/**",
      "reports/**",
      ".stryker-tmp/**",
      "node_modules/**",
      "**/playwright-report/**",
      "**/test-results/**",
      ".wrangler/**",
      "apps/api/.wrangler/**",
    ],
  },
  ...compat.extends("@rocketseat/eslint-config/react"),
  {
    rules: {
      "prettier/prettier": ["error", prettierConfig],
    },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    plugins: { "better-tailwindcss": betterTailwindcss },
    settings: {
      "better-tailwindcss": {
        cwd: __dirname,
        entryPoint: "apps/web/src/styles/tokens.css",
      },
    },
    rules: {
      // tokens.css resets the spacing scale, so a utility outside it, such as `h-5`, silently generates no CSS.
      "better-tailwindcss/no-unknown-classes": [
        "error",
        { selectors: CLASS_SELECTORS },
      ],
    },
  },
  {
    files: ["apps/web/src/**"],
    rules: {
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": webImports(),
      "no-restricted-syntax": ["error", ...WEB_SYNTAX],
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "HTTP calls live in src/api/<resource>.ts on top of api() from api/client.ts.",
        },
      ],
    },
  },
  {
    files: ["apps/web/src/routes/**"],
    rules: {
      "no-restricted-syntax": ["error", ...WEB_SYNTAX, NO_RAW_BUTTON_IN_ROUTES],
      "@typescript-eslint/no-restricted-imports": webImports({
        paths: [NO_QUERY_CLIENT_IN_SCREENS],
        patterns: [NO_API_VALUE_IMPORT_IN_SCREENS],
      }),
    },
  },
  {
    files: ["apps/web/src/components/**"],
    // It reports a render failure and drops the stored cache, when no hook can be trusted to run.
    ignores: ["apps/web/src/components/shell/crash-screen.tsx"],
    rules: {
      "@typescript-eslint/no-restricted-imports": webImports({
        paths: [NO_QUERY_CLIENT_IN_SCREENS],
        patterns: [NO_API_VALUE_IMPORT_IN_SCREENS],
      }),
    },
  },
  {
    // Shared and route lib/ alike; must follow the routes entry.
    files: ["apps/web/src/**/lib/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": webImports({
        patterns: [NO_API_VALUE_IMPORT_IN_LIB, NO_REACT_IN_LIB],
      }),
    },
  },
  {
    // Turning push off deletes this device's subscription on the server.
    files: ["apps/web/src/lib/push-device.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": webImports({
        patterns: [NO_REACT_IN_LIB],
      }),
    },
  },
  {
    files: ["apps/web/src/api/**"],
    rules: { "no-restricted-globals": "off" },
  },
  {
    // The two modules every number and date goes through.
    files: ["apps/web/src/lib/{date,number}-format.ts"],
    rules: { "no-restricted-syntax": ["error", ...WEB_SYNTAX_BASE] },
  },
  {
    files: ["{contracts,domain}/**/*.ts"],
    rules: {
      "no-restricted-globals": ["error", ...NO_IO_GLOBALS],
      "no-restricted-syntax": ["error", ...NO_CLOCK, NO_LOCALE_METHODS],
    },
  },
  {
    files: ["domain/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...NO_CLOCK,
        NO_LOCALE_METHODS,
        NO_PACKAGE_IMPORT_IN_DOMAIN,
      ],
      "@typescript-eslint/no-restricted-imports": [
        "error",
        { patterns: [DOMAIN_CONTRACTS_TYPE_ONLY] },
      ],
    },
  },
  {
    files: ["apps/api/src/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            NO_WEB_IMPORT,
            NO_RELATIVE_SHARED_IMPORT,
            NO_DRIZZLE_OUTSIDE_DB,
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        ...API_SYNTAX,
        NO_REPOSITORY_CONSTRUCTION,
      ],
    },
  },
  {
    files: REPOSITORY_CONSTRUCTION_ALLOWED,
    rules: { "no-restricted-syntax": ["error", ...API_SYNTAX] },
  },
  {
    files: ["apps/api/src/db/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [NO_WEB_IMPORT, NO_RELATIVE_SHARED_IMPORT] },
      ],
    },
  },
  {
    files: ["tests/e2e/**/*.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              message:
                "Import from tests/e2e/fixtures, which answers unmocked /api calls.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["tests/{e2e,e2e-api}/**/*.ts"],
    // The one place that names each reason to let time pass.
    ignores: ["tests/e2e/waits.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name='waitForTimeout']",
          message:
            "A fixed wait passes here and fails on a slower runner: wait for what the test needs with expect or expect.poll, or use a named wait from tests/e2e/waits.ts.",
        },
      ],
    },
  },
  promisesAwaited(["apps/api/src/**/*.ts"], "apps/api/tsconfig.json"),
  promisesAwaited(["{contracts,domain}/**/*.ts"], "tsconfig.json"),
  promisesAwaited(["tests/{api,infra,web}/**/*.ts"], "tests/tsconfig.json"),
  promisesAwaited(["tests/{e2e,e2e-api}/**/*.ts"], "tests/e2e/tsconfig.json"),
]
