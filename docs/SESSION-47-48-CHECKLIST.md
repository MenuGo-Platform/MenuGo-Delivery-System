# MenuGo Sessions 47–48 — Acceptance Checklist

- [x] Preserve existing Supabase migrations and account/role data.
- [x] Keep Google, phone/password, and email/password sign-in methods.
- [x] Remove hard-coded administrator email from the browser application.
- [x] Verify roles after authentication using the existing `has_role` RPC.
- [x] Deny accounts with no recognized portal role.
- [x] Fail closed when role verification returns an error.
- [x] Gate portal rendering and protected data-loading effects on role authorization.
- [x] Remove visible development session labels throughout the admin portal.
- [x] Keep login fields initially empty and remove administrator contact hints.
- [x] Add CI and manual lockfile-generation workflows.
- [x] Require frozen lockfile installation for CI and Pages deployment.
- [ ] Generate and commit the real `pnpm-lock.yaml` using GitHub Actions (blocked by registry access in the current environment).
- [ ] Pass full `pnpm verify` in GitHub Actions after lockfile commit.
- [ ] Verify Google OAuth and phone/email sign-in against the live Supabase project.
