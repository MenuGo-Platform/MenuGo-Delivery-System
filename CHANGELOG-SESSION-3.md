# MenuGo — Session 3 changelog

## Implemented
- Added a GitHub Actions CI workflow pinned to pnpm 9.15.0 and Node 22.16.0. It explicitly blocks when the real `pnpm-lock.yaml` is absent, installs with frozen lockfile mode, and runs `pnpm verify`.
- Added a manual GitHub Actions workflow to generate a real pnpm lockfile from the workspace manifests, validate it in frozen mode, perform a frozen install, and upload the generated lockfile as an artifact. No lockfile was fabricated or committed.
- Hardened GitHub Pages deployment: it now watches the restaurant portal, requires the committed lockfile, installs with `--frozen-lockfile`, builds customer, admin, and restaurant portals, and combines all three outputs under their intended paths.
- Completed the customer service worker Push display and click handlers, including same-origin/in-scope URL validation, and explicitly bypassed Supabase REST/Auth/Functions API requests from the asset cache logic.

## Verification / limitations
- Full Node test suite: 62 passed, 2 blocked/failing because the workspace `typescript` dependency is not installed in this environment.
- Security source audit: 7/7 passed.
- Notification source audit: 18/18 passed.
- Advertising source audit: 29/29 passed after service-worker handlers were added.
- `node --check` for customer service worker: passed.
- Full source lint and production builds were not run successfully because pnpm/workspace dependencies are unavailable and the real pnpm lockfile is absent.
- Existing source audits still include two legacy expectations that do not match the current project: the PWA audit expects root scope `/` although the customer app is hosted under a GitHub Pages subpath; the Session 40 audit expects its migration to be the latest although later migrations are present. These were not “fixed” by weakening security or reordering database migrations.
- No Supabase migration was applied and no live database, customer, driver, restaurant, or administrator data was changed.
