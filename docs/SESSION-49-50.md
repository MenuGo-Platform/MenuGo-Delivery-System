# MenuGo — Sessions 49–50

## Scope
- Standardize web-portal Arabic typography on Tajawal.
- Force Latin numerals in Arabic locale number/date/time formatters.
- Normalize Arabic-Indic and Eastern Arabic-Indic digits at key phone and numeric input boundaries.
- Preserve Supabase schema, existing accounts, roles, routes, and business workflows.

## Implementation
- Added `normalizeDigits` to `@delivery/shared`.
- Updated `formatSyp` to use the `latn` numbering system.
- Updated Arabic locale formatters to use `ar-SY-u-nu-latn` (and the driver clock to `ar-u-nu-latn`).
- Applied Tajawal to customer, admin, and restaurant web portals and the customer offline page.
- Added regression tests for numeral normalization, currency display, locale formatting, and fonts.

## Validation
- Source-level checks and regression tests are included in `scripts/tests/session-49-50-formatting.test.mjs`.
- A full TypeScript build and app export require installing the repository dependencies and a generated pnpm lockfile; they are not claimed as completed in this environment.
- Native driver app typography remains on its existing native font fallback; the web portals use Tajawal. A bundled Tajawal font asset is needed to apply the exact font consistently inside native iOS/Android builds.
