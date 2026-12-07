# CHANGELOG MenuGo — Sessions 47–52

## Session 47 — Build, dependencies and initial automation
- Added CI workflow and lockfile-generation workflow.
- Updated the initial Pages deployment workflow to require frozen dependency installation.
- Outstanding inherited requirement: generate and commit the real root `pnpm-lock.yaml`; it is not included in the v49–50 source archive.

## Session 48 — Admin access protection
- Hardened the admin login flow and owner-role validation without creating or modifying manager accounts.
- Cleaned admin-facing development labels and added regression tests.
- No Supabase data or account roles were changed as part of this handoff.

## Session 49 — Latin digit normalization
- Added shared `normalizeDigits` support and updated currency formatting to request Latin digits.
- Applied normalization to selected phone and numeric input handlers in customer, admin, restaurant and driver apps.
- Added formatting regression coverage.

## Session 50 — Arabic typography and interface cleanup
- Adopted Tajawal in customer, admin and restaurant web styles and the customer offline page.
- Recorded that a local Tajawal font asset is still needed to guarantee the same font in the native driver app.
- Continued admin interface cleanup.

## Session 51 — Unified GitHub Pages deployment
- Added the restaurant portal base path `/MenuGo-Delivery-System/restaurant/`.
- Fixed restaurant logo and admin/restaurant favicon URLs to respect Vite `BASE_URL`.
- Added `.nojekyll` to customer public assets.
- Reworked the Pages workflow to build all three web portals, assemble them under the customer root, check expected output files, and deploy only after all builds pass.

## Session 52 — Release checks and handoff records
- Added release regression tests for paths, asset URLs, workflow assembly and absence of service-role key references.
- Added session documentation and updated README deployment guidance.
- Added `MODIFIED-FILES-47-52.csv`, with separate rows for each session in which a file is recorded as changed.

## Evidence and limitations
- The cumulative session 47–50 entries are transcribed from the prior session records supplied with this project handoff; the archive has no `.git` history, so historical commit-level provenance cannot be independently reconstructed.
- The v49–50 archive did not contain `pnpm-lock.yaml`. No synthetic lockfile has been added.
- Full dependency installation, TypeScript builds, all dependency-backed tests, and a live Pages deployment remain blocked/unverified until the real lockfile is generated and committed and GitHub Actions runs.
- No live Supabase login, Google OAuth, database role, manager account, or production data was changed or claimed as tested.


## Session 53 — Crystal-glass customer interface and top-level sign-in
- Added a new MenuGo visual layer inspired by the supplied Saree Syria theme reference, using a distinct plum/violet and warm copper palette while retaining Tajawal.
- Moved customer sign-in and registration into an on-demand dialog opened from the top header.
- Removed the persistent analytics privacy-preferences button while retaining the initial optional analytics consent prompt.
- Supabase schema, project settings, and authentication configuration were not modified.
- Dependency-backed build and live deployment were not verified because workspace dependencies are not installed in this environment.

## الجلسة 54
- إضافة تحقق جلسة قبل جميع مسارات إنشاء الطلب، وفتح نافذة تسجيل الدخول عند عدم وجود جلسة.
- تنظيم خيارات الدليفري المباشر الاختيارية داخل قسم قابل للطي مع الحفاظ على بيانات التشغيل الأساسية.
- إضافة التنقل «الموقع» و«لوحة التحكم» في بوابة المدير فقط.

## الجلسة 54 — تفاصيل التسليم
- توحيد طلب جلسة Supabase قبل التسعير وإنشاء طلب المطعم وواتساب والهاتف والدليفري المباشر.
- فتح نافذة تسجيل الدخول عند محاولة متابعة التسعير/الطلب دون جلسة.
- جمع شراء الغرض والملاحظات الاختيارية في قسم قابل للطي بالدليفري المباشر، مع الحفاظ على بيانات الاستلام والتسليم اللازمة.
- إضافة رابطَي «الموقع» و«لوحة التحكم» في رأس بوابة المدير فقط.
- اختبارات المصدر للجلسة 54: 3/3 ناجحة. البناء الحي والنشر لم يُختبرا في هذه البيئة.
