# MenuGo — Sessions 51–52

## Session 51: unified GitHub Pages deployment

- Kept the customer base path at `/MenuGo-Delivery-System/`.
- Kept the admin base path at `/MenuGo-Delivery-System/admin-login/`.
- Set the restaurant base path to `/MenuGo-Delivery-System/restaurant/`.
- Updated the restaurant header logo and admin/restaurant favicons to use Vite's `BASE_URL`, so assets resolve below GitHub Pages subpaths.
- Added `apps/customer-web/public/.nojekyll`.
- Updated the Pages workflow to install with `pnpm install --frozen-lockfile`, build customer/admin/restaurant portals, assemble all three into one artifact, verify expected entrypoints and brand assets, and deploy only after the build job succeeds.
- Added restaurant files to workflow path triggers.
- Passed optional customer public build configuration through GitHub Actions repository variables; required Supabase URL and anon key remain GitHub Actions secrets. No service-role key is referenced or published.

## Session 52: regression checks and release records

- Added `scripts/tests/session-51-52-release.test.mjs` to check the three base paths, subpath-aware branding, combined deployment workflow, `.nojekyll`, and absence of service-role key references.
- Added cumulative session change records and a final validation report.

## Validation status

- Source-level release regression tests: run in the delivery environment and record their actual result in `FINAL-TEST-REPORT.md`.
- YAML syntax: checked successfully with the available Ruby YAML parser; GitHub Actions execution remains the authoritative validation.
- Full install/build: blocked until a real `pnpm-lock.yaml` is generated and committed. This archive does not contain that lockfile. No fabricated lockfile was added.
- Production GitHub Pages deployment, Google OAuth, Supabase connectivity, and the existing owner's live role were not tested from this source archive.
- No Supabase schema, user record, manager account, or role was changed.

## Required repository setup before deployment

1. Run the repository's `Generate pnpm lockfile` GitHub Actions workflow.
2. Download the verified `menugo-pnpm-lockfile` artifact and commit its `pnpm-lock.yaml` at the repository root.
3. Configure GitHub Actions secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. If used in production, configure repository variables `VITE_RESTAURANT_DELIVERY_API_URL`, `VITE_DIRECT_DELIVERY_API_URL`, and `VITE_WEB_PUSH_PUBLIC_KEY`.
5. Enable GitHub Pages with GitHub Actions as the deployment source and run the deploy workflow.
6. Verify the customer, admin, and restaurant URLs in a browser after deployment.
