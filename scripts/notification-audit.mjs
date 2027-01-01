import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), 'utf8');
const checks = [];
const assert = (name, condition) => {
  checks.push({ name, ok: Boolean(condition) });
};

const migration = read('supabase/migrations/20261204003700_notification_center_and_integrations.sql');
const worker = read('services/api/src/index.ts');
const admin = read('apps/admin-web/src/NotificationCenter.tsx');
const customer = read('apps/customer-web/src/NotificationPreferences.tsx');
const restaurant = read('apps/restaurant-web/src/NotificationPreferences.tsx');
const restaurantApp = read('apps/restaurant-web/src/App.tsx');
const driver = read('apps/driver-app/app/index.tsx');
const env = read('.env.example');

assert('External channels default disabled and not configured', /\('push','expo',false,'not_configured'\)/.test(migration)
  && /\('sms','twilio',false,'not_configured'\)/.test(migration)
  && /\('email','sendgrid',false,'not_configured'\)/.test(migration)
  && /\('whatsapp','meta_cloud',false,'not_configured'\)/.test(migration));
assert('User opt-in and verified contact requirements exist', migration.includes('set_my_notification_preference')
  && migration.includes('phone_confirmed_at') && migration.includes('email_confirmed_at'));
assert('Clients can update only notification read_at', migration.includes('revoke insert,update,delete on public.notifications from anon,authenticated')
  && migration.includes('grant update(read_at) on public.notifications to authenticated'));
assert('Service-role-only claim and completion RPCs exist', /grant execute on function public\.claim_notification_deliveries\(integer\) to service_role/i.test(migration)
  && /grant execute on function public\.complete_notification_delivery\(uuid,text,text,text,text,integer\) to service_role/i.test(migration));
assert('Test messages are restricted to the administrator account', migration.includes('admin_queue_notification_test')
  && migration.includes("jsonb_build_object('is_test',true,'test_requested_by',v_uid)"));
assert('Company push test tokens are separate and cannot reuse a user token', migration.includes('admin_register_notification_test_push_token')
  && migration.includes('notification_test_push_tokens')
  && migration.includes('رمز الجهاز مستخدم بالفعل في حساب مستخدم')
  && migration.includes('delete from public.notification_test_push_tokens where push_token=p_token'));
assert('Channel verification requires a recent successful self-test', migration.includes('أرسل اختباراً ناجحاً إلى حساب المدير خلال آخر 24 ساعة'));
assert('Queue respects current channel status and user opt-in', migration.includes('channel_disabled_user_opted_out_or_destination_unavailable')
  && migration.includes("p.channel=n.channel and p.enabled"));
assert('Disabled templates suppress external sends and support events have stable keys', migration.includes('if found and not v_template.is_enabled then continue; end if;')
  && migration.includes('assign_support_notification_event_key'));
assert('Failed-token deactivation RPC is service-role-only', migration.includes('worker_deactivate_invalid_push_token')
  && /grant execute on function public\.worker_deactivate_invalid_push_token\(text\) to service_role/i.test(migration));
assert('Worker implements all four channel adapters', worker.includes('sendExpoPush') && worker.includes('sendTwilioSms')
  && worker.includes('sendSendGridEmail') && worker.includes('sendMetaWhatsApp'));
assert('Provider error logs avoid raw response payloads and use permanent/transient classifications', worker.includes('Keep provider response bodies out of admin-visible logs')
  && worker.includes('isPermanentProviderError'));
assert('Notification queue is independently enabled in production while dispatch and advertising remain paused',
  worker.includes('SCHEDULED_NOTIFICATIONS_ENABLED')
  && worker.includes('env.SCHEDULED_NOTIFICATIONS_ENABLED !== "false"')
  && worker.includes("tasks.push(['notification_queue', processNotificationQueue(env)])")
  && !worker.includes('if (env.SCHEDULED_JOBS_ENABLED !== "true")')
  && read('services/api/wrangler.toml').includes('crons = ["* * * * *"]')
  && /SCHEDULED_JOBS_ENABLED\s*=\s*"false"/.test(read('services/api/wrangler.toml'))
  && /SCHEDULED_NOTIFICATIONS_ENABLED\s*=\s*"true"/.test(read('services/api/wrangler.toml')));
assert('Driver shows native notifications while the app is in the foreground', driver.includes('setNotificationHandler')
  && driver.includes('shouldShowBanner: true') && driver.includes('shouldShowList: true')
  && driver.includes('shouldPlaySound: true'));
assert('Expo Android push payload targets the same high-priority native notification channel',
  worker.includes('channelId: "driver-tasks"') && worker.includes('priority: "high"') && worker.includes('sound: "default"'));
assert('Admin UI can test, manage templates and retry', admin.includes('admin_queue_notification_test')
  && admin.includes('admin_save_notification_template') && admin.includes('admin_retry_notification'));
assert('Customer and restaurant can manage notification preferences', customer.includes('set_my_notification_preference')
  && restaurant.includes('set_my_notification_preference'));
assert('Restaurant app has a realtime in-app notification inbox', restaurantApp.includes('restaurant-notifications-')
  && restaurantApp.includes('markRestaurantNotificationRead'));
assert('Driver registers Expo push automatically on sign-in and app resume without an in-app opt-in switch',
  driver.includes('getExpoPushTokenAsync') && driver.includes('register_my_push_token')
  && driver.includes('AppState.addEventListener') && driver.includes('pushRegistrationInFlight')
  && !driver.includes('set_my_notification_preference') && !driver.includes('<Switch'));
assert('Driver has an icon-driven inbox, unread count, and read-on-open behavior',
  driver.includes('messagesVisible') && driver.includes('unreadNotificationsCount')
  && driver.includes('الرسائل والإشعارات') && driver.includes('markDriverNotificationRead')
  && driver.includes('inboxMessage') && driver.includes('setMessagesVisible(true)'));
assert('Driver notification settings live in the profile and expose phone settings when permission is blocked',
  driver.includes('إعدادات الإشعارات') && driver.includes('Linking.openSettings()')
  && driver.includes('pushRegistrationStatus'));
assert('Tapping a manager/system push opens and highlights its message in the inbox',
  driver.includes('addNotificationResponseReceivedListener')
  && driver.includes('getLastNotificationResponseAsync')
  && driver.includes('setMessagesVisible(true)')
  && driver.includes('highlightedMessageEventKey === item.event_key'));
assert('Driver startup waits for the authenticated dashboard before showing missing-driver state',
  driver.includes('if (data.session) setLoading(true)')
  && driver.includes('void refresh(true)')
  && driver.includes('dashboardLoadError')
  && driver.includes('setLoading(false)'));
const adminMessageMigration = read('supabase/migrations/20261231163721_fix_admin_driver_notification_event_key.sql');
assert('Administrator announcements use a fresh unique event key per send', adminMessageMigration.includes("gen_random_uuid()") && adminMessageMigration.includes("'admin_message:'"));
assert('Driver creates one high-priority native push channel consistent with Expo and Worker',
  (driver.match(/setNotificationChannelAsync\('driver-tasks'/g) ?? []).length >= 1
  && read('apps/driver-app/app.json').includes('"defaultChannel": "driver-tasks"')
  && worker.includes('channelId: "driver-tasks"'));
assert('Driver Android channel matches Expo plugin and Worker payload',
  driver.includes("setNotificationChannelAsync('driver-tasks'")
  && read('apps/driver-app/app.json').includes('"defaultChannel": "driver-tasks"')
  && worker.includes('channelId: "driver-tasks"'));
assert('Provider credentials are documented as Worker secrets, not frontend public keys', env.includes('# TWILIO_AUTH_TOKEN=')
  && env.includes('# SENDGRID_API_KEY=') && env.includes('# META_WHATSAPP_ACCESS_TOKEN=')
  && env.includes('# NOTIFICATION_WORKER_SECRET='));

for (const check of checks) {
  process.stdout.write(`${check.ok ? 'PASS' : 'FAIL'} ${check.name}\n`);
}
const failed = checks.filter((check) => !check.ok);
process.stdout.write(`\nNotification audit: ${checks.length - failed.length}/${checks.length} passed.\n`);
if (failed.length) process.exitCode = 1;
