import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

const supportSql = read('supabase/migrations/20261203003300_support_complaints_and_ratings.sql');
const reportsSql = read('supabase/migrations/20261203003400_management_reports_and_expenses.sql');
const supportUi = read('apps/admin-web/src/SupportDesk.tsx');
const reportsUi = read('apps/admin-web/src/ReportsCenter.tsx');
const customerUi = read('apps/customer-web/src/App.tsx');
const adminApp = read('apps/admin-web/src/App.tsx');

for (const name of ['support_tickets','support_ticket_events','driver_ratings','restaurant_ratings','delivery_experience_ratings']) {
  check(`support schema: ${name}`, supportSql.includes(`public.${name}`));
}
for (const name of ['customer_create_support_ticket','customer_reply_support_ticket','customer_submit_order_ratings','support_get_ticket_queue','support_get_agents','support_get_rating_overview','support_update_ticket']) {
  check(`support RPC: ${name}`, supportSql.includes(`function public.${name}`));
}
for (const action of ['reply','internal_note','manager_intervention','status','assign','priority']) {
  check(`support action: ${action}`, supportSql.includes(`'${action}'`) && supportUi.includes(`'${action}'`));
}
check('support event history is immutable', /before update or delete on public\.support_ticket_events/i.test(supportSql));
check('support customer ownership validated', /o\.customer_id=v_uid/i.test(supportSql));
check('support internal notes hidden from customers', /not is_internal/i.test(supportSql));
check('support UI sends the action-based RPC contract', /rpc\('support_update_ticket',\s*\{[\s\S]*?p_action:\s*action/.test(supportUi) && !/p_is_internal|p_resolution_summary/.test(supportUi));
check('support migration grants the action RPC only to authenticated users', /revoke all on function public\.support_update_ticket\(uuid,text,text,text,uuid,text\) from public, anon/i.test(supportSql) && /grant execute on function public\.support_update_ticket\(uuid,text,text,text,uuid,text\) to authenticated/i.test(supportSql));
check('support UI refreshes queue periodically', /setInterval\(\(\) => \{ void load\(\); \}, 30000\)/.test(supportUi));
check('customer can create support tickets', customerUi.includes("rpc('customer_create_support_ticket'"));
check('customer can reply to support tickets', customerUi.includes("rpc('customer_reply_support_ticket'"));
check('customer can submit order ratings', customerUi.includes("rpc('customer_submit_order_ratings'"));

check('reports RPC exists in migration and UI', reportsSql.includes('function public.admin_get_management_reports') && reportsUi.includes("rpc('admin_get_management_reports'"));
check('reports role-gated to finance/admin roles', /has_role\('owner'\).*has_role\('admin'\).*has_role\('accountant'/s.test(reportsSql));
check('reports cap date range to 731 days', reportsSql.includes('(p_to - p_from) > 730'));
check('reports use Damascus timezone', reportsSql.includes("'Asia/Damascus'"));
check('reports revenue counts delivered orders only', /o\.status='delivered'/i.test(reportsSql));
check('reports prevent double-counting area fees', reportsSql.includes('delivery_fee_minor-coalesce(o.area_fee_minor,0)') && reportsSql.includes("'area_fees_syp'"));
check('expense ledger is append-only', /prevent_company_expense_mutation|before update or delete on public\.company_expense_ledger/i.test(reportsSql));
check('expense adjustments require a reason', /p_correction_reason/i.test(reportsSql));
check('reports UI supports Excel and print/PDF', reportsUi.includes('exportExcel') && reportsUi.includes('exportPdf'));
check('reports tab is integrated into admin app', adminApp.includes('ReportsCenter'));

let failed = 0;
for (const item of checks) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'} ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
  if (!item.ok) failed++;
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
if (failed) process.exitCode = 1;
