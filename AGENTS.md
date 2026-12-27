# Project Guidance

Weekilo is a personal, mobile-first tracker for daily bioimpedance records and weekly progress.

- Everything in the repo is English; user-visible app text is English with pt-BR and es translations (ADR 0056).
- Run `nvm use` before any `npm` command; don't start dev servers unless asked.
- `.env.local` and `.env.production` hold real values that exist nowhere else: never delete, move or overwrite them.
- A worktree created with `git worktree add` skips Orca's setup script, so `npm run dev` fails with `no such table: sessions` while tests that mock the API still pass. Run `npm ci` and `CI=1 npm run db:setup` in it before handing it over.
- Before adding a module, a shared helper or a dependency between modules, read `docs/architecture/patterns.md`.
- Every behavior change ships with tests under root `tests/`.
- CI runs every suite on the pull request, so check locally only what the change can break: typecheck, lint, `npm run test:unit` and the E2E specs of the screens it touches. The cases that need the whole E2E suite are in [Run the checks](docs/guides/run-the-checks.md); run it once, after the last review fix, and after a failure rerun only what failed. This replaces the "full test suite" step of any skill.
- Filter E2E by path: `npm run test:e2e -- tests/e2e/<name>.spec.ts`. Playwright matches a bare word such as `water` against the absolute path, so in a worktree with that word in its name the whole suite runs and passes as if filtered. Adding `--list` shows how many tests a filter selects.
- Run E2E on a port of your own, `E2E_PORT=<free port> npm run test:e2e`, after `ss -ltn` shows it free. Playwright reuses whatever already listens on the default 5174, which may be another worktree's build: tests then run against the wrong code, or fail with `ERR_CONNECTION_REFUSED` when that run ends. It passes unnoticed while no other session is testing.
- After opening or updating a pull request, reply with its link right away and watch its checks in a background command: `sleep 20; gh pr checks <number> --watch --interval 30`, with nothing after it, so the completion notice carries its exit code (the `sleep` gives GitHub time to register the checks). On exit 0, report that the checks passed from the notice alone; on any other code, read that command's output and report what failed.
- A user-visible change adds its entry, written as a user outcome, under `Unreleased` in `CHANGELOG.md` in the same pull request.

## Documentation

Human docs are the README, `docs/`, `CHANGELOG.md` and `GLOSSARY.md`. Before creating or updating one, read its neighbors under `docs/` and match their structure and tone. After any change, update every doc that describes the changed behavior, architecture, operation or decision in the same pull request.
