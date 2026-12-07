# FINAL TEST REPORT — MenuGo Sessions 47–52

Date: 2026-12-07
Base archive: `MenuGo-Delivery-System-v49-50.zip`

## Source archive
- ZIP integrity: PASS (archive test returned no corrupt member).
- Source tree extracted and reviewed: PASS.
- Root `pnpm-lock.yaml`: NOT PRESENT (release blocker; deliberately not fabricated).

## Executed tests
Command:

```bash
node --test scripts/tests/session-51-52-release.test.mjs scripts/tests/session-47-48-admin-access.test.mjs scripts/tests/session-49-50-formatting.test.mjs
```

Results:
- Session 47–48 admin-access regression tests: 5/5 PASS.
- Session 51–52 release regression tests: 5/5 PASS.
- Session 49–50 formatting test file: BLOCKED at module loading because the `typescript` package is not installed in this environment.
- Combined command summary: 10 passed, 1 test-file failure caused by missing dependency, not a failed assertion.

## Dependency acquisition attempt
- Runtime: Node.js v22.16.0.
- Requested package manager: pnpm 9.15.0 (as pinned by root `package.json`).
- `corepack pnpm@9.15.0 --version`: BLOCKED because registry.npmjs.org could not be resolved (`EAI_AGAIN`).
- Consequently `pnpm install --frozen-lockfile`, TypeScript checks, web builds and full project test suite were not run.

## Static release checks
- Three Vite base paths: PASS by regression test.
- Admin/restaurant logo and favicon subpath references: PASS by regression test.
- Workflow includes all three web builds and only deploys after the build job: PASS by regression test.
- `.nojekyll` presence: PASS by regression test.
- No service-role key reference in Pages workflow: PASS by regression test.
- GitHub Actions YAML syntax: PASS (Ruby YAML parser loaded the deployment, CI and lockfile workflows). This is a syntax check, not an actual GitHub Actions run.
- `node scripts/source-lint.mjs`: BLOCKED because the `typescript` package is not installed.

## Not tested / not claimed
- Actual GitHub Pages deployment and browser verification of the live URLs.
- Supabase connectivity, Google OAuth, email/phone login, and the existing owner's live `owner` role.
- Production secret/variable configuration in the GitHub repository.
- Native iOS/Android driver build and Tajawal font integration in the native app.

## Data safety
No Supabase schema, database records, existing manager account, user account, or role was changed. No service-role key was added to the workflow or client build configuration.

## Release blockers / next actions
1. Run GitHub Actions workflow `Generate pnpm lockfile` in the repository.
2. Download and review its `menugo-pnpm-lockfile` artifact; commit the verified `pnpm-lock.yaml` to the repository root.
3. Configure GitHub Actions secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. Configure optional repository variables for the customer API and Web Push public key if those features are enabled.
5. Run CI and the Pages deployment workflow; require all three app builds to pass.
6. Verify the three live URLs and perform the real authentication/Supabase checks on the existing accounts without changing their records or roles.
