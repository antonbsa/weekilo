# Web Guidance

The React app in `apps/web/src`. Text and formatting follow ADR 0056. Before UI work, read `docs/product/design-system.md`: which component to use for each case and which gap goes between blocks.

## Rules no check enforces

- All user-visible text goes through `t()` from `useLanguage()`, including `aria-label`, `placeholder`, `title` and toasts. Lint refuses a literal in JSX; one in a toast, a returned string or a prop lint doesn't list passes every check and tests that run in the same language, then shows up untranslated for another account.
- A new string is born in `en.json` and gets the same key in `pt-BR.json` and `es.json` in the same change, with the same `{param}` names. Plurals are `<key>_one` and `<key>_other`, asked for as `<key>` with a numeric `count`.
- Numbers and dates come from `apps/web/src/lib/number-format.ts` and `apps/web/src/lib/date-format.ts`, which take the language first. Lint refuses `toFixed`, `toLocaleString` and a formatter built elsewhere; hand-written month or weekday names pass it and format for one locale only.
- An API error is shown through `formatApiErrorMessage(language, error)`, never by its `message`. A new `ErrorCode` needs `error.<CODE>.message` and `error.<CODE>.action` in all three catalogs.
- A container whose children use `h-full` gets a fixed height (`h-tap`), not only `min-h-*`. Symptom: the children render off-center or with broken styling on the iPhone PWA. Safari gives them no definite height inside a `min-h` parent, while Chrome and its device emulation do, so typecheck, lint, build and desktop screenshots all pass. Verify on a real iPhone or in WebKit.

## Verify

- `npm run check-i18n` fails on a key a catalog lacks or has extra, an empty value or different `{param}` sets.
- `npm run typecheck:web` fails on a key `t()` doesn't know and on an error code without catalog text.
- To see the app in another language, set the account language in Settings (or the `language` of the mocked session in E2E).
- Keyboard, focus and sheet motion on the iPhone can't be confirmed in Playwright: Chromium has no iOS keyboard, so a fix passes there and still jumps on the device. Report it as unconfirmed and ask the user to try it on the iPhone through `npm run dev:lan`.
