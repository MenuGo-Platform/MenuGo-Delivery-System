import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');

test('admin portal checks Supabase roles before enabling protected portal content', () => {
  const app = read('apps/admin-web/src/App.tsx');
  assert.match(app, /const \[hasPortalAccess, setHasPortalAccess\] = useState\(false\)/);
  assert.match(app, /const hasRecognizedRole = isOwnerOrAdmin \|\| accountant\.data === true \|\| operations\.data === true \|\| support\.data === true/);
  assert.match(app, /if \(\[owner, admin, accountant, operations, support\]\.some\(result => result\.error\)\)/);
  assert.match(app, /if \(!hasRecognizedRole\)\s*\{\s*await denyAccess\(\)/);
  assert.match(app, /if \(hasPortalAccess && accessReady && !supportOnly\) void loadAll\(\)/);
  assert.match(app, /\{!hasPortalAccess \? <section className="hero">/);
});

test('admin login does not expose a hard-coded administrator email or development session labels', () => {
  const app = read('apps/admin-web/src/App.tsx');
  assert.doesNotMatch(app, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  assert.equal(app.includes('الجلسة 37'), false);
  assert.equal(app.includes('الجلسة 38'), false);
  for (const file of ['PlatformAnalytics.tsx', 'NotificationCenter.tsx', 'ReportsCenter.tsx', 'CustomerManagement.tsx', 'AdvertisingCampaigns.tsx']) {
    const source = read(`apps/admin-web/src/${file}`);
    assert.doesNotMatch(source, /الجلسة \d+/);
  }
  assert.match(app, /type="email" value=\{email\}/);
  assert.ok(app.includes('autoComplete="off"'));
});

test('CI installs only from a committed frozen lockfile before verification', () => {
  const workflow = read('.github/workflows/verify-project.yml');
  assert.match(workflow, /pnpm install --frozen-lockfile/);
  assert.match(workflow, /pnpm verify/);
  assert.match(workflow, /version: 9\.15\.0/);
  assert.match(workflow, /node-version: [\"']?22\.13\.0/);
});

test('lockfile workflow creates and validates a real lockfile without fabricating it in source', () => {
  const workflow = read('.github/workflows/verify-project.yml');
  assert.match(workflow, /pnpm lockfile:generate/);
  assert.match(workflow, /git add pnpm-lock\.yaml/);
  assert.match(workflow, /git push/);
  assert.equal(existsSync(path.join(root, 'pnpm-lock.yaml')), true);
});

test('Pages deployment requires the frozen lockfile', () => {
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(workflow, /pnpm install --frozen-lockfile/);
  assert.doesNotMatch(workflow, /pnpm install --no-frozen-lockfile/);
});


test('admin navigation and data loading follow the actual Supabase role boundaries', () => {
  const app = read('apps/admin-web/src/App.tsx');
  assert.match(app, /operationsAccess && <button className=\{tab === 'drivers'/);
  assert.match(app, /operationsAccess && <button className=\{tab === 'applications'/);
  assert.match(app, /operationsAccess && <button className=\{tab === 'assignment'/);
  assert.match(app, /operationsAccess && <button className=\{tab === 'delivery_proofs'/);
  assert.match(app, /financeAccess && <button className=\{tab === 'revenue'/);
  assert.match(app, /restaurantAccess && <button className=\{tab === 'settings'/);
  assert.match(app, /\{tab === 'drivers' && operationsAccess &&/);
  assert.match(app, /\{tab === 'applications' && operationsAccess &&/);
  assert.match(app, /\{tab === 'delivery_proofs' && operationsAccess &&/);
  assert.match(app, /\{tab === 'revenue' && financeAccess &&/);
  assert.match(app, /\{tab === 'settings' && restaurantAccess &&/);
  assert.match(app, /if \(operationsAccess\) \{\s*tasks\.push\(loadDrivers\(\), loadApplications\(\), loadOrders\(\), loadWhatsAppOrders\(\), loadPhoneOrders\(\), loadDirectOrders\(\)\)/);
  assert.match(app, /if \(financeAccess \|\| operationsAccess\) tasks\.push\(loadZones\(\), loadPricingRules\(\)\)/);
  assert.match(app, /if \(!restaurantAccess\).*تغيير إعدادات النظام متاح للمالك والمدير فقط/);
  assert.match(app, /if \(!restaurantAccess\).*تعديل أسعار التوصيل متاح للمالك والمدير فقط/);
  assert.match(app, /disabled=\{!restaurantAccess \|\| !zones\.length\}/);
  assert.doesNotMatch(app, /driver_payouts|DriverPayoutRequests/);
});


test('direct delivery worker cron is paused by default and cannot dispatch before explicit enablement', () => {
  const worker = read('workers/delivery-api/src/index.ts');
  const config = read('workers/delivery-api/wrangler.toml');
  assert.match(worker, /SCHEDULED_JOBS_ENABLED\?: string/);
  assert.match(worker, /if \(env\.SCHEDULED_JOBS_ENABLED !== 'true'\) \{\s*console\.log\('scheduled_jobs_paused'\);\s*return;/);
  assert.match(config, /SCHEDULED_JOBS_ENABLED = "false"/);
  assert.match(config, /CORS_ORIGIN = "https:\/\/menugo-platform\.github\.io"/);
});

test('direct delivery quote action stays disabled until its dedicated Worker URL is configured', () => {
  const app = read('apps/customer-web/src/App.tsx');
  assert.match(app, /const directDeliveryApiUrl = import\.meta\.env\.VITE_DIRECT_DELIVERY_API_URL as string \| undefined/);
  assert.match(app, /disabled=\{busy \|\| !directDeliveryApiUrl \|\| !backgroundJobsEnabled\} onClick=\{\(\)=>void calculateDirectDeliveryQuote\(\)\}/);
  assert.match(app, /لم يتم نشر عامل الخدمة أو ضبط عنوانه/);
});

test('notification test button stays disabled unless the background queue worker is enabled', () => {
  const component = read('apps/admin-web/src/NotificationCenter.tsx');
  assert.match(component, /VITE_BACKGROUND_JOBS_ENABLED === 'true'/);
  assert.match(component, /!backgroundJobsEnabled \|\| setting\?\.integration_status === 'disabled' \|\| setting\?\.integration_status === 'not_configured'/);
  assert.match(component, /disabled=\{saving \|\| !backgroundJobsEnabled\} onClick=\{\(\) => void retry\(row\)\}/);
  assert.match(component, /العامل المجدول لمعالجة طوابير الإشعارات غير مفعّل/);
});

test('advertising campaign send, schedule and resume actions stay disabled while background jobs are paused', () => {
  const component = read('apps/admin-web/src/AdvertisingCampaigns.tsx');
  assert.match(component, /VITE_BACKGROUND_JOBS_ENABLED === 'true'/);
  assert.match(component, /action !== 'draft' && !backgroundJobsEnabled/);
  assert.match(component, /disabled=\{saving \|\| !backgroundJobsEnabled\} onClick=\{\(\) => void save\('send'\)\}/);
  assert.match(component, /disabled=\{saving \|\| !backgroundJobsEnabled\} onClick=\{\(\) => void save\('schedule'\)\}/);
  assert.match(component, /استئناف الحملة متوقف حتى تفعيل العامل المجدول/);
});

test('driver messaging is separated from external notification integrations and restricted to operations staff', () => {
  const app = read('apps/admin-web/src/App.tsx');
  const notifications = read('apps/admin-web/src/NotificationCenter.tsx');
  const component = read('apps/admin-web/src/DriverAnnouncements.tsx');
  assert.match(app, /operationsAccess && <button className=\{tab === 'driver_announcements'/);
  assert.match(app, /tab === 'driver_announcements' && operationsAccess && <DriverAnnouncements \/>/);
  assert.doesNotMatch(notifications, /DriverAnnouncements/);
  assert.match(component, /supabase\.rpc\('admin_send_driver_notification'/);
});

test('admin cannot enable direct delivery before its dedicated Worker URL is configured', () => {
  const app = read('apps/admin-web/src/App.tsx');
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(app, /key === 'direct_delivery' && !setting\.enabled && \(!directDeliveryApiUrl \|\| !zones\.some\(zone => zone\.is_active && pricingRules\.some\(rule => rule\.zone_id === zone\.id && rule\.is_active\)\)\)/);
  assert.match(app, /لا يمكن تفعيل الدليفري المباشر قبل نشر عامل الخدمة وإضافة منطقة خدمة فعالة وقاعدة تسعير فعالة مرتبطة بها/);
  assert.match(app, /لا يمكن إيقاف آخر قاعدة تسعير فعالة لمنطقة نشطة/);
  assert.match(workflow, /VITE_DIRECT_DELIVERY_API_URL: \$\{\{ vars\.VITE_DIRECT_DELIVERY_API_URL \}\}/);
});

test('admin cannot enable SMS phone verification before Auth provider readiness is explicitly configured', () => {
  const app = read('apps/admin-web/src/App.tsx');
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(app, /key === 'sms_phone_verification' && !setting\.enabled && import\.meta\.env\.VITE_AUTH_SMS_CONFIGURED !== 'true'/);
  assert.match(app, /تفعيل التحقق عبر SMS محجوب حتى يتم إعداد مزود الرسائل واختباره في Supabase Auth/);
  assert.match(workflow, /VITE_AUTH_SMS_CONFIGURED: \$\{\{ vars\.VITE_AUTH_SMS_CONFIGURED \}\}/);
});

test('restaurant phone OTP login stays disabled until Supabase Auth SMS readiness is confirmed', () => {
  const app = read('apps/restaurant-web/src/App.tsx');
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(app, /VITE_AUTH_SMS_CONFIGURED === 'true'/);
  assert.match(app, /disabled=\{busy \|\| !authSmsConfigured\} onClick=\{sent \? verifyCode : sendCode\}/);
  assert.match(app, /تسجيل الدخول برمز SMS غير متاح حتى تأكيد إعداد مزود الرسائل/);
  assert.match(workflow, /VITE_AUTH_SMS_CONFIGURED: \$\{\{ vars\.VITE_AUTH_SMS_CONFIGURED \}\}/);
});

test('admin QR generation receives the deployed customer website URL in Pages builds', () => {
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  const restaurants = read('apps/admin-web/src/RestaurantManagement.tsx');
  const analytics = read('apps/admin-web/src/PlatformAnalytics.tsx');
  assert.match(workflow, /VITE_CUSTOMER_APP_URL: https:\/\/menugo-platform\.github\.io\/MenuGo-Delivery-System/);
  assert.match(restaurants, /VITE_CUSTOMER_APP_URL/);
  assert.match(analytics, /VITE_CUSTOMER_APP_URL/);
});

test('customer Web Push stays unavailable without a public VAPID key and the build accepts the optional key', () => {
  const component = read('apps/customer-web/src/NotificationPreferences.tsx');
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(component, /VITE_WEB_PUSH_ENABLED === 'true' && Boolean\(publicVapidKey\)/);
  assert.match(component, /disabled=\{saving !== null \|\| !webPushSupported \|\| \(!preferences\.push && !webPushReady\)\}/);
  assert.match(component, /خدمة إشعارات المتصفح غير مهيأة/);
  assert.match(workflow, /VITE_WEB_PUSH_PUBLIC_KEY: \$\{\{ vars\.VITE_WEB_PUSH_PUBLIC_KEY \}\}/);
  assert.match(workflow, /VITE_WEB_PUSH_ENABLED: \$\{\{ vars\.VITE_WEB_PUSH_ENABLED \}\}/);
});

test('customer SMS, email and WhatsApp preferences cannot be enabled before provider and worker readiness', () => {
  const component = read('apps/customer-web/src/NotificationPreferences.tsx');
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(component, /backgroundJobsEnabled && import\.meta\.env\.VITE_SMS_NOTIFICATIONS_READY === 'true'/);
  assert.match(component, /backgroundJobsEnabled && import\.meta\.env\.VITE_EMAIL_NOTIFICATIONS_READY === 'true'/);
  assert.match(component, /backgroundJobsEnabled && import\.meta\.env\.VITE_WHATSAPP_NOTIFICATIONS_READY === 'true'/);
  assert.match(component, /enabled && !externalChannelReady\[channel\]/);
  assert.match(component, /!preferences\[option\.channel\] && !externalChannelReady\[option\.channel\]/);
  assert.match(workflow, /VITE_SMS_NOTIFICATIONS_READY: \$\{\{ vars\.VITE_SMS_NOTIFICATIONS_READY \}\}/);
  assert.match(workflow, /VITE_EMAIL_NOTIFICATIONS_READY: \$\{\{ vars\.VITE_EMAIL_NOTIFICATIONS_READY \}\}/);
  assert.match(workflow, /VITE_WHATSAPP_NOTIFICATIONS_READY: \$\{\{ vars\.VITE_WHATSAPP_NOTIFICATIONS_READY \}\}/);
});

test('owner setup Edge Function keeps personal contact data in environment variables only', () => {
  const worker = read('supabase/functions/super-worker/index.ts');
  assert.match(worker, /Deno\.env\.get\("OWNER_SETUP_SECRET"\)/);
  assert.match(worker, /Deno\.env\.get\("OWNER_PHONE"\)/);
  assert.match(worker, /Deno\.env\.get\("OWNER_EMAIL"\)/);
  assert.doesNotMatch(worker, /\+?\d[\d\s()-]{8,}\d/);
  assert.doesNotMatch(worker, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
});

test('admin Google OAuth button remains disabled until provider readiness is confirmed', () => {
  const app = read('apps/admin-web/src/App.tsx');
  const workflow = read('.github/workflows/deploy-customer-pages.yml');
  assert.match(app, /VITE_GOOGLE_OAUTH_CONFIGURED === 'true'/);
  assert.match(app, /disabled=\{busy \|\| !googleOAuthConfigured\} onClick=\{\(\) => void signInAdminWithGoogle\(\)\}/);
  assert.match(app, /تسجيل الدخول باستخدام Google غير متاح حتى تهيئة مزود Google في Supabase Auth/);
  assert.match(workflow, /VITE_GOOGLE_OAUTH_CONFIGURED: \$\{\{ vars\.VITE_GOOGLE_OAUTH_CONFIGURED \}\}/);
});

test('admin can create inactive delivery zones and activate them after pricing is configured', () => {
  const app = read('apps/admin-web/src/App.tsx');
  const component = read('apps/admin-web/src/DeliveryZoneManagement.tsx');
  assert.match(app, /restaurantAccess && <DeliveryZoneManagement onChanged=\{\(\) => void loadZones\(\)\} refreshToken=\{pricingRules\.map\(rule => `\$\{rule\.id\}:\$\{rule\.is_active\}`\)\.join\('\|'\)\} \/>/);
  assert.match(app, /refreshToken=\{pricingRules\.map\(rule => `\$\{rule\.id\}:\$\{rule\.is_active\}`\)\.join\('\|'\)\}/);
  assert.match(component, /\[loadZones, refreshToken\]/);
  assert.match(component, /onChanged\?\.\(\)/);
  assert.match(app, /select\('id,name,is_active'\)\.order\('name'\)/);
  assert.match(app, /z\.is_active \? '' : ' \(غير فعالة\)'/);
  assert.match(component, /function polygonFromCoordinateLines/);
  assert.match(component, /parts\.some\(part => part === ''\)/);
  assert.match(component, /حدود المنطقة تتقاطع مع نفسها/);
  assert.match(component, /حدود المنطقة لا تشكل مساحة صالحة/);
  assert.match(component, /return \{ type: 'Polygon' as const, coordinates: \[ring\] \}/);
  assert.match(component, /boundary,/);
  assert.match(component, /is_active: false/);
  assert.match(component, /update\(\{ is_active: !zone\.is_active \}\)/);
  assert.match(component, /أضف قاعدة تسعير فعالة لهذه المنطقة قبل تفعيلها/);
  assert.match(component, /!zone\.is_active && !activePricingZoneIds\.has\(zone\.id\)/);
});

test('restaurant delivery stays available with manual assignment notice while direct delivery remains blocked', () => {
  const customer = read('apps/customer-web/src/App.tsx');
  const admin = read('apps/admin-web/src/App.tsx');
  assert.match(customer, /VITE_BACKGROUND_JOBS_ENABLED === 'true'/);
  assert.match(customer, /الإسناد التلقائي متوقف حالياً. يمكن تسجيل طلب التوصيل، لكن ستتولى الإدارة إسناد السائق يدوياً/);
  assert.doesNotMatch(customer, /fulfillmentType === 'delivery' && !backgroundJobsEnabled/);
  assert.match(customer, /disabled=\{busy \|\| \(fulfillmentType === 'delivery' && \(!selectedAddressId \|\| !deliveryQuote\)\)\}/);
  assert.match(customer, /disabled=\{busy \|\| !directDeliveryApiUrl \|\| !backgroundJobsEnabled\}/);
  assert.match(admin, /admin_assign_driver_to_order/);
});