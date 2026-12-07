# MenuGo — Sessions 47 and 48

## Scope

This release is based on the supplied `MenuGo-Delivery-System-main (6).zip` archive. It preserves the existing Supabase project, migrations, accounts, roles, and application features.

## Session 47 — Build and CI foundation

- Added `.github/workflows/ci.yml` to install dependencies using the committed lockfile and run the repository verification pipeline.
- Added `.github/workflows/generate-lockfile.yml` to generate a pnpm 9.15.0 lockfile from the workspace manifests, validate it, and upload it as a workflow artifact.
- Changed the GitHub Pages deployment workflow to require `pnpm install --frozen-lockfile`; it can no longer silently resolve a different dependency graph during deployment.
- The actual `pnpm-lock.yaml` is intentionally not fabricated. This environment could not reach `registry.npmjs.org`, so Corepack could not download pnpm 9.15.0 and a valid dependency resolution could not be produced here. Run the manual **Generate pnpm lockfile** workflow in GitHub Actions, download the `menugo-pnpm-lockfile` artifact, add the generated file at the repository root, and commit it. CI and Pages deployment will correctly remain blocked until that real lockfile is committed.

## Session 48 — Admin authentication and authorization

- Removed the hard-coded administrator email from the admin login screen and client-side sign-in check. The email login still uses Supabase Auth; access is decided by Supabase role checks after authentication.
- Kept phone/password and Google sign-in flows.
- Added a fail-closed authorization gate. The portal checks `owner`, `admin`, `accountant`, `operations`, and `support` via the existing `has_role` RPC. Any role-check RPC error or a signed-in account with none of these roles causes sign-out and denial.
- Protected data-loading effects and portal rendering behind successful role authorization, not merely the presence of an authenticated session.
- Preserved the existing role-specific capabilities. The existing `owner` role continues to receive owner-level access; no role or user is created or modified.
- Removed visible development session labels from the dashboard, notifications, analytics, reports, customer management, and advertising sections. Removed the administrator email hint from the login page; login fields remain initially empty.

## Files changed

- `.github/workflows/ci.yml` — new CI workflow.
- `.github/workflows/generate-lockfile.yml` — new manual lockfile-generation workflow.
- `.github/workflows/deploy-customer-pages.yml` — frozen-lockfile installation requirement.
- `apps/admin-web/src/App.tsx` — post-auth role gate, fail-closed denial, protected data effects, removal of hard-coded email and session labels, blank login fields.
- `apps/admin-web/src/PlatformAnalytics.tsx` — remove visible development session label.
- `apps/admin-web/src/NotificationCenter.tsx` — remove visible development session label.
- `apps/admin-web/src/ReportsCenter.tsx` — remove visible development session label while retaining the section title.
- `apps/admin-web/src/CustomerManagement.tsx` — remove visible development session label while retaining the section title.
- `apps/admin-web/src/AdvertisingCampaigns.tsx` — remove visible development session label while retaining the section title.
- `scripts/tests/session-47-48-admin-access.test.mjs` — new regression tests for admin access and workflow configuration.
- `docs/SESSION-47-48.md` — this release record.

## Verification status

- Static regression tests: run in this release environment.
- Full dependency installation, TypeScript checks, web builds, and end-to-end Supabase OAuth verification: blocked until the generated pnpm lockfile is committed and the repository secrets / Supabase redirect configuration are available in GitHub.
- No Supabase migrations, user records, roles, or production secrets were changed.

## Required deployment follow-up

1. Run the manual **Generate pnpm lockfile** workflow.
2. Commit its verified `pnpm-lock.yaml` artifact to the repository root.
3. Run **MenuGo CI** and confirm `pnpm verify` succeeds.
4. Run the Pages deployment workflow and verify the admin Google OAuth callback URL is registered in Supabase Auth.
