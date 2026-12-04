import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const migration = readFileSync(resolve(root, 'supabase/migrations/20261204003900_advertising_campaigns_and_web_push.sql'), 'utf8');
const worker = readFileSync(resolve(root, 'services/api/src/index.ts'), 'utf8');
const webPush = readFileSync(resolve(root, 'services/api/src/web-push.ts'), 'utf8');
const admin = readFileSync(resolve(root, 'apps/admin-web/src/AdvertisingCampaigns.tsx'), 'utf8');
const notificationCenter = readFileSync(resolve(root, 'apps/admin-web/src/NotificationCenter.tsx'), 'utf8');
const customer = readFileSync(resolve(root, 'apps/customer-web/src/App.tsx'), 'utf8');
const preferences = readFileSync(resolve(root, 'apps/customer-web/src/NotificationPreferences.tsx'), 'utf8');
const serviceWorker = readFileSync(resolve(root, 'apps/customer-web/public/service-worker.js'), 'utf8');
const checks = [
  ['campaign table exists', /create table if not exists public\.advertising_campaigns/.test(migration)],
  ['one recipient per customer/campaign', /unique\(campaign_id,user_id\)/.test(migration)],
  ['public site campaign RPC exposes only active broad campaigns', /get_active_public_advertising_campaigns/.test(migration) && /show_on_website and audience='all_customers'/.test(migration) && /status in \('sending','sent'\)/.test(migration) && /grant execute on function public\.get_active_public_advertising_campaigns\(\) to anon,authenticated/.test(migration)],
  ['site campaign visibility is limited to all-customer audience', /advertising_campaign_public_site_audience/.test(migration) && /p_show_on_website and p_audience<>'all_customers'/.test(migration)],
  ['campaign audit events record public-site visibility choice', /show_on_website',p_show_on_website/.test(migration)],
  ['private campaign tables use RLS', (migration.match(/alter table public\.advertising_(?:campaigns|campaign_recipients|push_deliveries|push_attempts) enable row level security/g) ?? []).length === 4],
  ['all campaign admin RPCs enforce owner/admin', (migration.match(/public\.has_role\('owner'\) or public\.has_role\('admin'\)/g) ?? []).length >= 6],
  ['direct access to campaign storage is revoked', /revoke all on public\.advertising_campaigns,public\.advertising_campaign_recipients,\s*public\.advertising_push_deliveries,public\.advertising_push_attempts from anon,authenticated/s.test(migration)],
  ['marketing notifications bypass operational fan-out', /notification_type','marketing_campaign'/.test(migration) && /coalesce\(new\.data->>'notification_type',''\)<>'marketing_campaign'/.test(migration)],
  ['supported customer audiences are constrained', /all_customers.*customers_with_orders.*customers_without_orders/s.test(migration)],
  ['Push requires saved consent', /user_notification_preferences pref on pref\.user_id=v_user\.user_id and pref\.channel='push'/.test(migration)],
  ['Push frequency cap uses distinct campaigns', /count\(distinct d\.campaign_id\).*24 hours/s.test(migration)],
  ['scheduled campaign distribution is batched', /p_batch_size integer default 200/.test(migration) && /limit p_batch_size/.test(migration)],
  ['paused campaigns preserve queued Push jobs for resume', /where c\.id=d\.campaign_id and c\.status='cancelled' and d\.status in \('queued','failed'\)/.test(migration) && !/c\.status in \('paused','cancelled'\)/.test(migration)],
  ['audience segments use a campaign-start snapshot for prior orders', (migration.match(/o\.created_at<=v_campaign\.started_at/g) ?? []).length >= 4],
  ['campaign open/click attribution is recipient-bound', /r\.campaign_id=p_campaign_id and r\.user_id=v_uid/.test(migration)],
  ['browser subscriptions are registered through RPC', /register_my_web_push_subscription/.test(migration) && /remove_my_web_push_subscription/.test(migration)],
  ['Web Push VAPID secrets stay in Worker environment', /WEB_PUSH_VAPID_PRIVATE_KEY/.test(worker) && !/WEB_PUSH_VAPID_PRIVATE_KEY\s*=\s*['"][^'"]+/.test(worker)],
  ['Web Push encryption uses ECDH and AES-GCM', /ECDH/.test(webPush) && /AES-GCM/.test(webPush) && /aes128gcm/.test(webPush)],
  ['Web Push endpoints are restricted to trusted provider hosts', /assertTrustedPushEndpoint/.test(webPush) && /endpoint_host_not_allowed/.test(webPush) && migration.includes('fcm\\.googleapis\\.com')],
  ['Worker claims and completes campaign Push jobs', /worker_claim_advertising_push_deliveries/.test(worker) && /worker_complete_advertising_push_delivery/.test(worker)],
  ['campaigns are integrated in manager notification center', /AdvertisingCampaigns/.test(notificationCenter)],
  ['campaign authoring UI supports draft/send/schedule/pause', /save\('draft'\)/.test(admin) && /save\('send'\)/.test(admin) && /save\('schedule'\)/.test(admin) && /admin_pause_advertising_campaign/.test(admin)],
  ['customer subscribes only after explicit permission action', /Notification\.requestPermission\(\)/.test(preferences) && /register_my_web_push_subscription/.test(preferences)],
  ['service worker displays Push and handles clicks', /addEventListener\('push'/.test(serviceWorker) && /addEventListener\('notificationclick'/.test(serviceWorker)],
  ['customer UI renders campaign image/action', /notification_type === 'marketing_campaign'/.test(customer) && /notification-campaign-action/.test(customer)],
  ['anonymous visitors can see and dismiss public site campaigns', /get_active_public_advertising_campaigns/.test(customer) && /site-advertising-banner/.test(customer) && /setDismissedSiteCampaigns/.test(customer)],
  ['customer Push click is attributed through RPC', /record_advertising_campaign_click/.test(customer)],
  ['new deliverability audit checklist exists', existsSync(resolve(root, 'supabase/tests/SESSION-39-CHECKLIST.md'))],
];

let failed = 0;
for (const [label, ok] of checks) {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${label}\n`);
  if (!ok) failed += 1;
}
process.stdout.write(`\n${checks.length - failed}/${checks.length} advertising checks passed\n`);
if (failed) process.exitCode = 1;
