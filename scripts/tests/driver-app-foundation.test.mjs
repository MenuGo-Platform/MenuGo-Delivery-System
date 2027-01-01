import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const driver = read('../../apps/driver-app/app/index.tsx');
const edge = read('../../supabase/functions/driver-whatsapp-otp/index.ts');
const migration = read('../../supabase/migrations/20270101161000_driver_vehicle_model_color_required.sql');
const worker = read('../../services/api/src/index.ts');
const statistics = read('../../apps/driver-app/components/DriverStatistics.tsx');
const appConfig = read('../../apps/driver-app/app.json');
const admin = read('../../apps/admin-web/src/App.tsx');
const profileReview = read('../../apps/admin-web/src/DriverProfileChangeRequests.tsx');

test('driver push registration is automatic and independent of shift activation', () => {
  assert.match(driver, /AppState\.addEventListener\('change'/);
  assert.match(driver, /Notifications\.requestPermissionsAsync\(\)/);
  assert.match(driver, /getExpoPushTokenAsync\(\{ projectId \}\)/);
  assert.match(driver, /register_my_push_token/);
  assert.match(driver, /pushRegistrationInFlight/);
  assert.doesNotMatch(driver, /set_my_notification_preference|<Switch/);
  assert.match(driver, /Linking\.openSettings\(\)/);
});

test('driver inbox has an unread badge and marks an item read when opened', () => {
  assert.match(driver, /messagesVisible && session/);
  assert.match(driver, /unreadNotificationsCount = systemAdminMessages\.filter/);
  assert.match(driver, /setMessagesVisible\(true\)/);
  assert.match(driver, /markDriverNotificationRead\(item\.id\)/);
  assert.match(driver, /styles\.unreadBadge/);
  assert.match(driver, /الرسائل والإشعارات/);
  assert.doesNotMatch(driver, /رسائل النظام والمدير/);
});

test('push notification taps navigate to the inbox instead of an inline home section', () => {
  assert.match(driver, /addNotificationResponseReceivedListener/);
  assert.match(driver, /getLastNotificationResponseAsync/);
  assert.match(driver, /setMessagesVisible\(true\)/);
  assert.match(driver, /highlightedMessageEventKey/);
  assert.doesNotMatch(driver, /messagesSectionY|notificationScrollRequest/);
});

test('driver startup waits for authenticated dashboard resolution and separates loading errors', () => {
  assert.match(driver, /if \(data\.session\) setLoading\(true\)/);
  assert.match(driver, /void refresh\(true\)/);
  assert.match(driver, /dashboardLoadError/);
  assert.match(driver, /تعذر تحميل حالة الحساب/);
  assert.match(driver, /إعادة المحاولة/);
});

test('vehicle model and color are required in driver registration UI and request payload', () => {
  assert.match(driver, /طراز المركبة \*/);
  assert.match(driver, /لون المركبة \*/);
  assert.match(driver, /vehicle_model: vehicleModel\.trim\(\)/);
  assert.match(driver, /vehicle_color: vehicleColor\.trim\(\)/);
  assert.doesNotMatch(driver, /الشركة المصنعة|vehicleMake|profilePassword/);
});

test('Edge Function rejects missing vehicle model or color and stores both values', () => {
  assert.match(edge, /vehicleModel\.length < 1/);
  assert.match(edge, /vehicleColor\.length < 1/);
  assert.match(edge, /vehicle_model: vehicleModel/);
  assert.match(edge, /vehicle_color: vehicleColor/);
});

test('database migration validates new registration and carries model/color through approval', () => {
  assert.match(migration, /add column if not exists vehicle_model text/);
  assert.match(migration, /add column if not exists vehicle_color text/);
  assert.match(migration, /create or replace function public\.submit_driver_application_secure\(/);
  assert.match(migration, /p_vehicle_model text/);
  assert.match(migration, /p_vehicle_color text/);
  assert.match(migration, /v_app\.vehicle_model, v_app\.vehicle_color/);
  assert.match(migration, /vehicle_model = case when v_changes \? 'model'/);
  assert.match(migration, /vehicle_color = case when v_changes \? 'color'/);
});

test('governorates are collapsed behind a selector in registration and profile', () => {
  assert.match(driver, /setGovernoratePickerVisible/);
  assert.match(driver, /setProfileGovernoratePickerVisible/);
  assert.match(driver, /styles\.selectButton/);
});

test('daily history uses a 30-day range and follows the live task/offer content', () => {
  assert.match(statistics, /dateOffset\(29\)/);
  assert.match(driver, /<DriverStatistics \/>/);
  assert.match(statistics, /سجل طلباتي اليومي/);
});

test('Android push channel name is consistent across app config and driver code', () => {
  assert.match(driver, /setNotificationChannelAsync\('driver-tasks'/);
  assert.match(appConfig, /"defaultChannel": "driver-tasks"/);
});

test('production Worker processes notification queues unless explicitly paused, without enabling dispatch', () => {
  assert.match(worker, /env\.SCHEDULED_NOTIFICATIONS_ENABLED === "true"/);
  assert.match(worker, /env\.APP_ENV === "production" && env\.SCHEDULED_NOTIFICATIONS_ENABLED !== "false"/);
  assert.match(worker, /env\.SCHEDULED_JOBS_ENABLED === "true"/);
  assert.match(worker, /notification_queue/);
});

test('profile removes password and manufacturer editing state while keeping account recovery', () => {
  assert.doesNotMatch(driver, /profilePassword|vehicleMake|الشركة المصنعة/);
  assert.match(driver, /if \(profileVisible && session\)/);
  assert.match(driver, /إعدادات الإشعارات/);
  assert.match(driver, /reset_password/);
});

test('admin application review shows required driver vehicle details', () => {
  assert.match(admin, /vehicle_model,vehicle_color/);
  assert.match(admin, /item\.vehicle_model/);
  assert.match(admin, /item\.vehicle_color/);
  assert.match(admin, /item\.vehicle_plate_number/);
  assert.doesNotMatch(profileReview, /make: 'الشركة المصنعة'/);
});
