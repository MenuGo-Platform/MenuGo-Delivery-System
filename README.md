# Delivery Management System

منصة طلب طعام وتوصيل لشركة واحدة، تضم موقع العملاء ولوحات المطاعم والإدارة وتطبيقاً مستقلاً للسائقين.

## التطبيقات
- `apps/customer-web`: موقع العملاء.
- `apps/restaurant-web`: لوحة المطاعم.
- `apps/admin-web`: لوحة إدارة الشركة.
- `apps/driver-app`: تطبيق السائقين (Expo / React Native).
- `services/api`: واجهة API تعمل على Cloudflare Workers.
- `packages/shared`: أنواع وثوابت مشتركة.
- `packages/ui`: مكونات واجهة موحدة للتنبيهات ونوافذ التأكيد والتحقق.
- `supabase`: إعدادات Supabase وملفات migrations واختبارات قاعدة البيانات.

## متطلبات التطوير
- Node.js 22.13.0 أو أحدث (وفق `engines` في `package.json`).
- pnpm 9.15.0 (الإصدار المثبّت في `packageManager`).
- حساب GitHub.
- حساب Cloudflare.
- مشروع Supabase مستقل للاختبار، ثم مشروع إنتاج منفصل لاحقاً.

## التثبيت
```bash
corepack enable
pnpm install
npx supabase start
npx supabase db reset
```

## تشغيل الواجهات
```bash
pnpm dev:customer
pnpm dev:restaurant
pnpm dev:admin
pnpm dev:driver
pnpm dev:api
```

## ملاحظات أمنية
- لا تضع مفاتيح سرية في GitHub.
- لا تستخدم `SUPABASE_SERVICE_ROLE_KEY` في تطبيقات المتصفح أو الهاتف؛ مكانه الوحيد خدمات الخادم الموثوقة.
- مفاتيح `VITE_*` و`EXPO_PUBLIC_*` عامة بطبيعتها؛ يجب أن تعتمد الحماية على RLS ودوال RPC وليس على إخفاء الواجهة.
- يجب ضبط `CORS_ORIGIN` في Cloudflare Worker على قائمة أصول دقيقة مفصولة بفواصل؛ لا يوجد سماح افتراضي بـ `*`.
- راجع `supabase/operations/BACKUP-RESTORE.md` قبل أي ترقية أو نشر على قاعدة الإنتاج.
- شغّل `pnpm audit:security` لفحوصات المصدر الثابتة قبل التسليم.
- لا تعتبر إخفاء الصفحات بديلاً عن صلاحيات قاعدة البيانات.
- أضيفت في الجلسة الثانية بنية قاعدة البيانات وسياسات RLS التأسيسية؛ يجب اختبارها محلياً ومراجعتها قبل الإنتاج.
- هذا المشروع يتقدم تدريجياً؛ لم يُفعّل الدفع الإلكتروني بعد، كما أن كل تكامل خارجي يحتاج إعداداً واختباراً في بيئة فعلية.

## مراحل البناء
يتم تطوير كل جزء في جلسة مستقلة مع مراجعة التغييرات واختبارها قبل دمجها.


## Latest progress

- Sessions 01–09 establish the platform foundation, authentication, restaurant onboarding/catalogue, customer checkout, restaurant order workflow, driver app, and automatic driver dispatch. The original feature-development handoff is Session 39. Session 40 adds a corrective database migration for the Session 39 Push completion bug, validates worker batch parameters, and hardens append-only financial/rating/Push history. Session 41 separates restaurant and direct-delivery API base URLs, fixes the direct Worker's Wrangler config location, tightens direct quote validation/CORS, and improves Cron failure visibility. Configure `VITE_RESTAURANT_DELIVERY_API_URL` and `VITE_DIRECT_DELIVERY_API_URL` separately; see `docs/SESSION-41.md`. Session 38 adds customer PWA install support, MenuGo branding and shared professional feedback UI; Session 39 adds manager-only advertising campaigns, public website announcements and opt-in Push delivery.

## Session 04
Restaurant onboarding and controlled approval, restaurant membership, stable per-restaurant QR codes, QR lookup/scan RPCs, and the first restaurant portal application form are documented in [`docs/SESSION-04.md`](docs/SESSION-04.md). Apply the new Session 04 migration after Sessions 01–03.

## Session 05
Session 05 adds restaurant menu management (categories, products, SYP whole-pound prices, product photos, availability, option groups and option values), customer-facing restaurant/menu browsing, and a preview cart. The storage bucket and catalogue integrity migration is `supabase/migrations/20261201000500_menu_catalog_and_storage.sql`. The cart is not an order checkout; order creation remains reserved for a trusted backend flow in a later session. See [`docs/SESSION-05.md`](docs/SESSION-05.md) and [`supabase/tests/SESSION-05-CHECKLIST.md`](supabase/tests/SESSION-05-CHECKLIST.md).

## Session 06 update
Customer checkout now includes saved delivery addresses, coordinate validation, a server-calculated delivery quote at order creation, and an atomic database checkout function. See `docs/SESSION-06.md` and `supabase/tests/SESSION-06-CHECKLIST.md`. Checkout requires active delivery-zone geometry and an active SYP pricing rule; only cash on delivery is enabled in this stage.


## Session 08
The driver app now supports OTP sign-in, approval-gated availability, delivery offer details, accept/reject with a response deadline, and sequential delivery status updates. Apply `supabase/migrations/20261201000800_driver_app_and_delivery_acceptance.sql` after migrations 001–007. See `docs/SESSION-08.md` and `supabase/tests/SESSION-08-CHECKLIST.md`. Automatic driver selection and offer retries remain in Session 09.

## Session 09
Automatic driver dispatch now queues orders when they become ready, checks driver approval/availability/service zone/recent foreground GPS, ranks eligible drivers by road ETA from a configurable OSRM-compatible routing provider, and offers each order to one driver at a time. Rejections and expired offers are retried by the Cloudflare Worker cron. The admin portal includes a dispatch queue view. Apply `supabase/migrations/20261201000900_automatic_driver_dispatch.sql` after migrations 001–008. Configure the Worker secrets and routing provider as described in [`docs/SESSION-09.md`](docs/SESSION-09.md). See [`supabase/tests/SESSION-09-CHECKLIST.md`](supabase/tests/SESSION-09-CHECKLIST.md).


## Session 10
The admin portal now includes driver records, onboarding application review, document decisions, employment lifecycle controls (suspension, termination and controlled rehire), service-zone assignment, driver history, ratings/support-ticket history, and manual order assignment/reassignment. Apply `supabase/migrations/20261202001000_driver_administration.sql` after migrations 001–009. Review [`docs/SESSION-10.md`](docs/SESSION-10.md) and run [`supabase/tests/SESSION-10-CHECKLIST.md`](supabase/tests/SESSION-10-CHECKLIST.md) against a disposable Supabase project before production use.

## Session 12
Road-distance delivery quotes now use an OSRM-compatible route service through the Cloudflare Worker. Quotes are short-lived and tied to the authenticated customer, restaurant, address, and active pricing rule. Checkout requires a recent trusted quote and stores route distance, estimated duration, provider, and an immutable pricing snapshot on the order. The admin portal can create and activate/deactivate per-zone pricing rules. See [`docs/SESSION-12.md`](docs/SESSION-12.md) and [`supabase/tests/SESSION-12-CHECKLIST.md`](supabase/tests/SESSION-12-CHECKLIST.md). Apply the Session 12 migration after Sessions 01–11 and configure the Worker and customer-web environment variables before testing.

## Session 13
Live driver tracking adds a protected latest-location row per accepted delivery assignment, driver-side foreground/background location updates, a customer live map, and an admin live-driver map. Customer/staff reads are scoped to active delivery orders and locations older than 90 seconds are not presented as live. Apply `supabase/migrations/20261202001300_live_driver_tracking.sql` after Sessions 01–12. Background tracking requires a fresh native driver-app build and real-device permission testing. See `docs/SESSION-13.md` and `supabase/tests/SESSION-13-CHECKLIST.md`.


## الجلسة 20
- الدليفري المباشر من أي موقع استلام إلى أي موقع تسليم: `docs/SESSION-20.md`.
- طبّق Migration `supabase/migrations/20261202002000_direct_delivery.sql` بعد جميع migrations السابقة.
- راجع `supabase/tests/SESSION-20-CHECKLIST.md` قبل النشر.

## Session 21
Admin-managed independent service switches and an SMS phone-verification policy setting are documented in [`docs/SESSION-21.md`](docs/SESSION-21.md). Apply `supabase/migrations/20261203002100_system_service_controls_and_sms_policy.sql` after Sessions 01–20 and run [`supabase/tests/SESSION-21-CHECKLIST.md`](supabase/tests/SESSION-21-CHECKLIST.md). Supabase Auth SMS provider configuration and live OTP tests are still required; the policy toggle is not yet wired to change Supabase Auth's provider behavior.


## Session 22

See `docs/SESSION-22.md` and `supabase/tests/SESSION-22-CHECKLIST.md`.

## Session 23

Session 23 adds a separate general order note while preserving restaurant-preparation and driver-delivery notes. New order wrappers save the three note types and append-only note history for platform, WhatsApp, phone, and direct-delivery orders. Customer, restaurant, driver, and admin interfaces display the appropriate notes. Apply `supabase/migrations/20261203002300_order_notes_and_history.sql` after Session 22 and run `supabase/tests/SESSION-23-CHECKLIST.md`. See [`docs/SESSION-23.md`](docs/SESSION-23.md). Supabase migrations and live RLS behavior still require testing in a disposable project.


## Session 24

Session 24 standardizes all platform money on whole Syrian pounds (SYP), retains legacy `*_minor` database identifiers for compatibility, reinforces SYP-only currency checks, and bounds monetary `BIGINT` values to JavaScript-safe integers. Shared parsing/formatting helpers reject fractions rather than rounding. Apply `supabase/migrations/20261203002400_syp_whole_amounts_only.sql` after Session 23. Run `pnpm --filter @delivery/shared test` and review `supabase/tests/SESSION-24-CHECKLIST.md`. The migration has not been applied to a live Supabase project.

## الجلسة 25
راجع `docs/SESSION-25.md` لتنفيذ إعدادات العمولات ومصادر دخل الشركة، و`supabase/tests/SESSION-25-CHECKLIST.md` لقائمة الاختبار.

## الجلسة 26

أضيفت حسابات السائقين والمطاعم وقيود مالية غير قابلة للتعديل أو الحذف، مع ترحيل الطلبات المسلّمة، وتسجيل النقد المقبوض والمدفوع والتسويات وكشوف الحساب. تُفصل مستحقات المطعم عن عمولات الاستلام الذاتي المستحقة للشركة. طبّق `supabase/migrations/20261203002700_driver_restaurant_financial_accounts.sql` بعد جميع migrations حتى 026. راجع `docs/SESSION-26.md` وقائمة `supabase/tests/SESSION-26-CHECKLIST.md`. لم تُطبق Migration على قاعدة Supabase فعلية بعد؛ يجب إكمال اختبارات Supabase والبناء قبل الإنتاج.

## Session 27

Cash collection now has an append-only payment transaction history, per-order amount paid and remaining due, and an admin collection screen. Cash on delivery remains the only enabled checkout method; the provider registry and transaction schema are ready for a future verified electronic-payment integration, but no provider is configured. See [`docs/SESSION-27.md`](docs/SESSION-27.md), [`supabase/tests/SESSION-27-CHECKLIST.md`](supabase/tests/SESSION-27-CHECKLIST.md), and [`supabase/tests/SESSION-27-DIAGNOSTICS.sql`](supabase/tests/SESSION-27-DIAGNOSTICS.sql). Apply migration `20261203002800_payment_methods_and_cash_collection.sql` after Session 26.

## Session 28

The admin portal now includes a main management dashboard with daily orders, active and delayed preparation orders, cancellations, available/busy drivers, active restaurants, realized delivery fees and commissions, company revenue, current receivables/payables, and a service-type breakdown. Daily reporting follows `Asia/Damascus`; revenue is recognized only for orders delivered today. Apply `supabase/migrations/20261203002900_admin_dashboard_summary.sql` after Session 27 and review `docs/SESSION-28.md`, `supabase/tests/SESSION-28-CHECKLIST.md`, and `supabase/tests/SESSION-28-DIAGNOSTICS.sql`. Preparation-delay alerts use restaurant prep estimate + 10 minutes; road delays need a future ETA/SLA model.

## Session 29

The admin portal now includes a unified live operations center for active orders across platform, WhatsApp, phone and direct-delivery channels. It shows current assignments, customer/restaurant/driver contact details for authorized operations staff, recent driver locations, unassigned work, preparation/dispatch/location attention flags, offered-driver counts, manual assignment and reassignment, and an append-only intervention/assignment timeline. The center polls every 15 seconds and subscribes to the relevant Supabase Realtime tables when available. Manual assignment checks driver employment and availability and rejects drivers with another offered or accepted task. Apply `supabase/migrations/20261203003000_operations_center.sql` after Session 28. Review `docs/SESSION-29.md`, `supabase/tests/SESSION-29-CHECKLIST.md`, and `supabase/tests/SESSION-29-DIAGNOSTICS.sql`. Only locations fresher than 90 seconds are presented as live; reassignment is limited to ready/assigned orders and is not enabled after pickup or en-route.


## الجلسة 30

أضيفت إدارة المطاعم في لوحة الإدارة: مراجعة طلبات الانضمام، إدارة ملفات المطاعم والموقع والهاتف والحالة وساعات العمل، عمولة المطعم، حسابات المالك والمدير والموظفين، مفاتيح مستقلة لقنوات الطلب وبوابة المطعم، وإضافة مطاعم تديرها الشركة عبر واتساب/الهاتف دون حساب بوابة. تم استكمال QR الثابت الموجود مسبقاً مع تنزيل PNG والطباعة وإحصاءات المسح. أضيفت ضوابط خادمية تمنع الطلب عبر قناة معطلة أو لمطعم غير نشط، كما تفصل الملاحظات الإدارية الخاصة عن ملف المطعم العام. طبّق `supabase/migrations/20261203003100_restaurant_admin_management.sql` بعد Session 29. راجع `docs/SESSION-30.md` و`supabase/tests/SESSION-30-CHECKLIST.md` و`supabase/tests/SESSION-30-DIAGNOSTICS.sql`. يلزم إعداد `VITE_CUSTOMER_APP_URL` وتجربة جميع الصلاحيات وQR على Supabase تجريبي قبل الإنتاج.

## الجلسة 31

أضيفت إدارة حسابات العملاء للمالك والمدير، مع البحث وعرض الهاتف من ملف Auth المتزامن بعد التحقق وعرض البريد وحالة تأكيده، وتعديل الاسم وحالة الحساب مع سجل تدقيق. أضيفت إدارة عناوين متعددة مع إحداثيات وروابط خرائط وتعيين الافتراضي والأرشفة دون حذف الارتباطات التاريخية، وسجل آخر 50 طلباً وتفاصيل العناصر والحالات. في واجهة العميل أضيف سجل آخر 30 طلباً وإعادة تعبئة السلة من المنتجات والخيارات الحالية فقط بعد التحقق من التوفر؛ لا يُرسل طلب تلقائياً. طبّق `supabase/migrations/20261203003200_customer_management_and_history.sql` بعد Migration الجلسة 30، وراجع `docs/SESSION-31.md` و`supabase/tests/SESSION-31-CHECKLIST.md` و`supabase/tests/SESSION-31-DIAGNOSTICS.sql`. لم تُطبق Migration على قاعدة فعلية ولم يُنفذ بناء Vite في بيئة العمل.


## Session 32 — Support, complaints and ratings

Session 32 completes the customer support and ratings workflow. Customers can separately rate a restaurant, assigned driver, and delivery experience after an order is delivered; submit complaints linked to their own order or as a general inquiry; follow status and public replies; and add follow-up messages. The server derives restaurant/driver links from the selected order and assignment rather than trusting client-supplied IDs. The admin portal adds a support desk with queue search/filtering, staff assignment, priority, status processing, public replies, internal notes, management interventions, rating averages and recent ratings. A dedicated `support` role is separate from accounting and restaurant access; support-only accounts land on the support desk after role verification. Support event history is append-only. Apply `supabase/migrations/20261203003300_support_complaints_and_ratings.sql` after Session 31. Review `docs/SESSION-32.md`, `supabase/tests/SESSION-32-CHECKLIST.md`, and `supabase/tests/SESSION-32-DIAGNOSTICS.sql`. The migration, RLS and live notifications have not been deployed or tested against a real Supabase project; complete the checklist on staging before production.


## Session 33 — Management reports and company expenses

The admin portal adds daily, weekly and monthly order reports; per-restaurant and per-driver reports; service-channel breakdowns; delivery-fee, area-fee, commission and company-revenue reports; cancellation reports; settlement movement reports; driver assignment performance; restaurant preparation-time analysis; and company expense reports. A new append-only SYP company expense ledger supports signed, reasoned corrections without editing or deleting history. The Reports Center exports the report set as an Excel-compatible SpreadsheetML `.xls` workbook (one worksheet per report) and as a print-ready document that can be saved to PDF from the browser print dialog. Report day boundaries use `Asia/Damascus`; realized revenue includes delivered orders only and counts the area surcharge once. Apply `supabase/migrations/20261203003400_management_reports_and_expenses.sql` after Session 32. Review `docs/SESSION-33.md`, `supabase/tests/SESSION-33-CHECKLIST.md`, and `supabase/tests/SESSION-33-DIAGNOSTICS.sql`. The migration and Supabase role/RLS behavior have not been executed on a live database; complete the staging checklist before production.


## Session 34 — Security hardening and recovery readiness

Session 34 adds a deny-by-default RLS safety net for public-schema tables, database-level immutability guards for audit/order/driver/operations/QR history, and explicit removal of client-side write/truncate privileges on those append-only records. The Cloudflare API now requires an exact comma-separated `CORS_ORIGIN` allow-list for browser requests instead of falling back to `*`. Run `pnpm audit:security`, review `docs/SESSION-34.md` and `supabase/tests/SESSION-34-CHECKLIST.md`, and execute `supabase/tests/SESSION-34-DIAGNOSTICS.sql` against staging. Backup and restore steps are in `supabase/operations/BACKUP-RESTORE.md`. The migration, RLS behavior, backup restore and Worker deployment have not been tested against a live Supabase/Cloudflare environment; complete the staging checklist before production.

## Session 36 — nearby restaurants, platform QR, and website analytics

Session 36 reuses existing PostGIS restaurant/customer locations, delivery zones, pricing rules, and restaurant QR records. Customers can request nearby active restaurants using browser geolocation; the location is not saved to the customer profile, and discovery distance is straight-line only. Delivery eligibility follows the same first-matching-zone selection as checkout, while the final delivery fee still uses the existing road-routing quote service. The admin portal now includes a separate stable platform-homepage QR, aggregated website and QR analytics, an owner/admin restaurant-location map, and a configurable 30/90/180/365/730-day retention policy with an audited manual purge. Website analytics are optional and consent-gated; no raw IP, names, phone numbers, or full referrer URLs are stored. Apply `supabase/migrations/20261204003600_platform_location_and_analytics.sql` after Session 34, configure `VITE_CUSTOMER_APP_URL`, and run `supabase/tests/SESSION-36-CHECKLIST.md` and `supabase/tests/SESSION-36-DIAGNOSTICS.sql` on staging. The migration and external map/route services have not been verified against a live Supabase/production deployment.

## Session 37 — Notifications and Integrations

The centralized notification hub supports in-app, Expo Push, Twilio SMS, SendGrid email, and Meta WhatsApp Business templates. External channels start disabled and require a successful administrator self-test before verification. Provider secrets must be stored only as Cloudflare Worker secrets. See `docs/SESSION-37.md`, `services/api/NOTIFICATIONS-SETUP.md`, and `supabase/tests/SESSION-37-CHECKLIST.md`.



## Session 38 — PWA, branding and polished feedback

The customer site now includes a PWA manifest, service worker, offline fallback page, install button and Android/iOS installation guidance. A MenuGo brand mark is used across customer, restaurant and admin web headers; restaurant logos can be uploaded from the restaurant portal or admin management view using the existing `restaurant-menu-images` bucket and `restaurants.logo_path` field. The driver app Expo config now uses MenuGo icon/splash assets. The new workspace package `@delivery/ui` provides consistent toasts, custom confirmation/input dialogs, custom required-field messages and online/offline notices; web code no longer uses native browser `alert`, `confirm`, or `prompt` dialogs. Run `pnpm audit:session-38` for source-level checks. Actual PWA installation requires HTTPS and browser/device testing; full builds and real Supabase Storage upload tests were not performed in this environment. See `docs/SESSION-38.md` and `supabase/tests/SESSION-38-CHECKLIST.md`.


## Session 39 — manager-only advertising campaigns and final handoff

The manager notification center adds advertising campaigns restricted by database RPCs to the owner/admin roles. Managers can draft, publish immediately, schedule, pause and resume campaigns, choose all customers or customer segments, and add optional image/action links. A campaign aimed at all customers can also be shown as a dismissible public banner to anonymous site visitors; segment-targeted campaigns remain private to customer accounts. Customer accounts receive an in-app notification, and browser/Expo Push is queued only when the customer has explicitly opted in and has an active device subscription. Push is capped at three campaigns per customer per rolling 24 hours. Marketing campaigns do not fan out into SMS, email or WhatsApp. VAPID keys remain Cloudflare Worker secrets, and Web Push endpoints are restricted to known push-provider hosts. See `docs/SESSION-39.md`, `supabase/tests/SESSION-39-CHECKLIST.md`, and `supabase/tests/SESSION-39-DIAGNOSTICS.sql`.

Session 39 is the final planned development session. The delivery is a complete source archive and local validation record; it does not claim a production deployment, a live Supabase migration, real provider delivery or device acceptance tests.


## Session 40 — database integrity and security corrections

Session 40 adds `supabase/migrations/20261204004000_database_integrity_and_security_hardening.sql`. It corrects the Session 39 advertising Push completion path so terminal outcomes never write `NULL` to the non-null `next_attempt_at` column, explicitly rejects `NULL` worker batch limits and completion values, and strengthens append-only protection for the legacy financial ledger, ratings, financial history, payment history, notification/Push attempts and support history. It adds `supabase/tests/SESSION-40-DIAGNOSTICS.sql`, `supabase/tests/SESSION-40-CHECKLIST.md`, and `docs/SESSION-40.md`. Run `pnpm audit:session-40` and `pnpm audit:security`. The migration has not been executed against a live or local PostgreSQL/Supabase instance in this environment; run it on a disposable Supabase database and complete the SQL diagnostics and role tests before production.


## Session 41 — API and Worker integration corrections

Session 41 separates the restaurant quote API (`services/api`, `POST /delivery/quote`) from the direct-delivery quote/dispatch Worker (`workers/delivery-api`, `POST /delivery/direct-quote`). The customer app now uses `VITE_RESTAURANT_DELIVERY_API_URL` and `VITE_DIRECT_DELIVERY_API_URL` independently. The direct Worker Wrangler config is at its project root, and the Worker validates coordinate ranges, uses exact CORS origin checks, exposes a non-secret health endpoint, applies network timeouts, and logs per-cycle dispatch results. The API Worker's scheduled task failures are now logged by task name. Review `docs/SESSION-41.md`, `services/api/README.md`, `workers/delivery-api/README.md`, and `supabase/tests/SESSION-41-CHECKLIST.md`. Source and mocked local route/CORS smoke tests passed; no Cloudflare deployment, live Supabase/RPC, external routing provider or production Cron run was performed.


## Session 44 — production release preparation

Session 44 adds a GitHub Actions verification workflow, Expo EAS preview/production build profiles, per-app environment examples, local-only Worker secret templates, and a production environment preflight checker. Run `pnpm audit:session-44` for the release-structure audit. Before release, generate and commit `pnpm-lock.yaml`, run `pnpm install --frozen-lockfile` and `pnpm verify`, then follow `supabase/operations/PRODUCTION-DEPLOYMENT.md` and complete `docs/SESSION-44-CHECKLIST.md`. The current Wrangler origin/routing URLs are example placeholders. No Supabase/Cloudflare/EAS deployment, live migration, real provider delivery, backup restore or device acceptance test is claimed by this source archive.

Production environment preflight examples (these inspect variable names and values without printing secrets):

```bash
node scripts/production-preflight.mjs --target customer-web --file apps/customer-web/.env.production
node scripts/production-preflight.mjs --target restaurant-web --file apps/restaurant-web/.env.production
node scripts/production-preflight.mjs --target admin-web --file apps/admin-web/.env.production
node scripts/production-preflight.mjs --target driver-app --file apps/driver-app/.env.production
node scripts/production-preflight.mjs --target api-worker --file services/api/.dev.vars
node scripts/production-preflight.mjs --target direct-worker --file workers/delivery-api/.dev.vars
```


## Sessions 51–52 — unified GitHub Pages release

The customer, admin and restaurant web portals are built independently and assembled into one GitHub Pages artifact. Their stable paths are `/MenuGo-Delivery-System/`, `/MenuGo-Delivery-System/admin-login/`, and `/MenuGo-Delivery-System/restaurant/`. The deploy workflow requires a committed `pnpm-lock.yaml`, uses `pnpm install --frozen-lockfile`, and deploys only after all three portal builds and artifact checks succeed. See [`docs/SESSION-51-52.md`](docs/SESSION-51-52.md). The lockfile must be generated and committed before deployment; no lockfile is fabricated in this archive.

## Session 4 — Support, reports and final verification

The customer support ticket flow, staff support desk, rating overview, management reports and append-only company expense ledger are consolidated and statically audited. Run `pnpm audit:session-support-reports` as part of `pnpm verify`. Review `docs/SESSION-4-SUPPORT-REPORTS-FINAL-TEST.md` for the exact scope, test evidence and the live Supabase support RPC contract drift found during read-only inspection. Production readiness is not implied until the live RPC is reconciled, staging role tests pass, and all workspace builds and end-to-end tests complete.

## Driver statistics — live Supabase alignment

The connected Supabase project already contains `driver_daily_order_stats`, the driver/staff statistics RPCs, and a daily cleanup job at `15 3 * * *` UTC. The generated live database types are checked into `packages/shared/src/database.types.ts` and are used by all four app clients. Local migration history is not yet aligned with the live project; do not apply the historical local statistics migration blindly.

## Driver Session 6 — verification handoff

The project now has a pinned pnpm/Supabase CLI toolchain, automatic lockfile generation, live-schema TypeScript types, and source audits that compare RPC calls with the generated database contract. See `docs/SUPABASE-AUDIT.md` for the production findings and remaining blockers.

**Release remains blocked:** the repository has 42 local migration files while the connected project reports 18 applied remote migrations. Only four migration names overlap, and their version timestamps differ. This requires a deliberate migration-history reconciliation; `supabase db push` is not safe yet. The remote Edge Functions also still need controlled redeployment after secrets and owner identity are verified. No production database migrations or Edge Function deployments have been performed.

## التحقق البرمجي قبل التسليم

من جذر المستودع، نفّذ بالترتيب:

```bash
pnpm install --frozen-lockfile
pnpm verify
pnpm test:shared
pnpm audit:session-5-driver-statistics
```

يتضمن `pnpm verify` فحص ملف القفل، وفحص المصدر والأنواع، وتوافق اعتماديات Expo، وبناء تطبيقات الويب والسائق والخدمات، والاختبارات والتدقيقات المضمّنة. كما يتحقق CI من إعداد Supabase ويعيد بناء قاعدة محلية مع جميع الترحيلات على PostgreSQL 17 ثم يشغّل فحص SQL. نجاح هذه الفحوص لا يغني عن مطابقة سجل الترحيلات المستضاف، أو اختبار سياسات RLS والأدوار على بيئة مرحلية، أو بناء APK واختبار التطبيق على أجهزة فعلية.

ملاحظة: `pnpm audit:supabase-migrations` يتحقق من توافق استدعاءات RPC في التطبيقات والخدمات مع أنواع قاعدة Supabase الحية؛ لا يقوم بإصلاح سجل الترحيلات ولا يجيز `db push`. راجع `docs/SUPABASE-AUDIT.md` قبل أي تغيير على المشروع المستضاف.


## أدوات Supabase المحلية

إصدار Supabase CLI مثبت في المشروع على `3.8.0` لتوحيد أوامر الفريق. للتحقق من الإعداد المحلي:

```bash
pnpm supabase:version
pnpm supabase:config:validate
pnpm supabase:start
pnpm supabase:db:reset
pnpm supabase:db:lint
pnpm supabase:stop
```

أوامر `start` و`db:reset` و`db:lint` و`stop` تعمل على قاعدة Supabase المحلية فقط؛ لا تضف `--remote` إليها. إعادة الضبط تحذف بيانات قاعدة التطوير المحلية وتعيد تطبيق ملفات الترحيل المحلية.

الأوامر التالية تقرأ من المشروع المستضاف بعد ربط مجلد العمل به عبر `supabase link`، وهي تستخدم `--remote` صراحةً:

```bash
pnpm supabase:migrations:list
pnpm supabase:types
```

مهم: CLI v3 يستهدف البيئة المحلية افتراضياً؛ يجب استخدام `--remote` صراحةً للأوامر التي تقرأ المشروع المستضاف. لا تستخدم `db push` أو `config push` أو `functions deploy` قبل اكتمال مطابقة الترحيلات والإعدادات ومراجعة التغييرات المقترحة.
