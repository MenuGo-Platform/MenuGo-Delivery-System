import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';
import AdvertisingCampaigns from './AdvertisingCampaigns';

type Channel = 'push' | 'sms' | 'email' | 'whatsapp';
type ChannelSetting = {
  channel: Channel;
  provider: string;
  is_enabled: boolean;
  integration_status: 'not_configured' | 'sandbox' | 'verified' | 'disabled';
  last_verified_at: string | null;
  updated_at: string;
};
type Template = {
  id: string;
  event_key: string;
  channel: Channel;
  title_template: string;
  body_template: string;
  is_enabled: boolean;
};
type Delivery = {
  id: string;
  user_id: string;
  channel: Channel;
  title: string;
  body: string;
  delivery_status: 'queued' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  last_error: string | null;
  provider: string | null;
  created_at: string;
  sent_at: string | null;
  attempt_history?: { attempt_number: number; outcome: string; provider: string | null; error_code: string | null; attempted_at: string }[];
};
type CenterPayload = { channels: ChannelSetting[]; templates: Template[]; deliveries: Delivery[] };
type TemplateDraft = Pick<Template, 'title_template' | 'body_template' | 'is_enabled'>;

const channelLabels: Record<Channel, string> = {
  push: 'إشعارات الأجهزة (Push)', sms: 'الرسائل النصية SMS',
  email: 'البريد الإلكتروني', whatsapp: 'واتساب Business',
};
const providerLabels: Record<string, string> = { expo: 'Expo Push', twilio: 'Twilio', sendgrid: 'SendGrid', meta_cloud: 'Meta WhatsApp Cloud API' };
const statusLabels: Record<string, string> = { not_configured: 'غير مضبوط', sandbox: 'بيئة تجريبية', verified: 'تم التحقق', disabled: 'معطّل' };
const deliveryLabels: Record<string, string> = { queued: 'بانتظار الإرسال', sent: 'قبله مزود الخدمة', failed: 'فشل نهائياً', skipped: 'تم التجاوز' };

export default function NotificationCenter() {
  const backgroundJobsEnabled = import.meta.env.VITE_BACKGROUND_JOBS_ENABLED === 'true';
  const [payload, setPayload] = useState<CenterPayload>({ channels: [], templates: [], deliveries: [] });
  const [drafts, setDrafts] = useState<Record<Channel, { is_enabled: boolean; integration_status: ChannelSetting['integration_status'] }>>({
    push: { is_enabled: false, integration_status: 'not_configured' },
    sms: { is_enabled: false, integration_status: 'not_configured' },
    email: { is_enabled: false, integration_status: 'not_configured' },
    whatsapp: { is_enabled: false, integration_status: 'not_configured' },
  });
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, TemplateDraft>>({});
  const [templateFilter, setTemplateFilter] = useState<Channel | 'all'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<Channel | null>(null);
  const [pushTestToken, setPushTestToken] = useState('');
  const [registeringPushToken, setRegisteringPushToken] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_get_notification_center');
    setLoading(false);
    if (error) { setMessage(`تعذر تحميل مركز الإشعارات: ${error.message}`); return; }
    const result = (data ?? {}) as CenterPayload;
    setPayload({ channels: result.channels ?? [], templates: result.templates ?? [], deliveries: result.deliveries ?? [] });
    setDrafts(current => {
      const next = { ...current };
      for (const row of result.channels ?? []) next[row.channel] = { is_enabled: row.is_enabled, integration_status: row.integration_status };
      return next;
    });
    setTemplateDrafts(Object.fromEntries((result.templates ?? []).map(row => [row.id, {
      title_template: row.title_template, body_template: row.body_template, is_enabled: row.is_enabled,
    }])));
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function saveChannel(channel: Channel) {
    if (!supabase) return;
    const draft = drafts[channel];
    setSaving(true);
    const { error } = await supabase.rpc('admin_update_notification_channel', {
      p_channel: channel, p_enabled: draft.is_enabled, p_integration_status: draft.integration_status,
    });
    setSaving(false);
    if (error) { setMessage(error.message); return; }
    setMessage(`تم حفظ إعداد قناة ${channelLabels[channel]}. لم يتم تخزين أي مفتاح سري في قاعدة البيانات.`);
    await load();
  }

  async function registerPushTestToken() {
    if (!supabase) return;
    const token = pushTestToken.trim();
    if (!/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token)) {
      setMessage('أدخل رمز Expo Push Token صحيحاً من جهاز اختبار تملكه الشركة.'); return;
    }
    setRegisteringPushToken(true); setMessage('');
    const { error } = await supabase.rpc('admin_register_notification_test_push_token', { p_token: token, p_platform: 'other' });
    setRegisteringPushToken(false);
    if (error) { setMessage(`تعذر تسجيل جهاز الاختبار: ${error.message}`); return; }
    setPushTestToken('');
    setMessage('تم ربط جهاز الاختبار بحساب المدير فقط. يمكنك الآن إرسال اختبار Push إلى هذا الجهاز.');
    await load();
  }

  async function testChannel(channel: Channel) {
    if (!backgroundJobsEnabled) { setMessage('اختبار الإرسال متوقف حالياً لأن العامل المجدول لمعالجة الإشعارات متوقف.'); return; }
    if (!supabase) return;
    setTesting(channel); setMessage('');
    const { error } = await supabase.rpc('admin_queue_notification_test', { p_channel: channel });
    setTesting(null);
    if (error) { setMessage(`تعذر وضع رسالة الاختبار في الطابور: ${error.message}`); return; }
    setMessage(`تم وضع رسالة اختبار إلى حسابك في طابور ${channelLabels[channel]}. انتظر معالجة العامل المجدول، ثم حدّث سجل الإرسال. لا تعتمد القناة إلا بعد ظهور نتيجة «تم الإرسال».`);
    await load();
  }

  async function saveTemplate(template: Template) {
    if (!supabase) return;
    const draft = templateDrafts[template.id];
    if (!draft || !draft.title_template.trim() || !draft.body_template.trim()) { setMessage('عنوان ونص القالب مطلوبان.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('admin_save_notification_template', {
      p_event_key: template.event_key, p_channel: template.channel,
      p_title_template: draft.title_template.trim(), p_body_template: draft.body_template.trim(),
      p_is_enabled: draft.is_enabled,
    });
    setSaving(false);
    if (error) { setMessage(error.message); return; }
    setMessage(`تم حفظ قالب ${template.event_key} لقناة ${channelLabels[template.channel]}.`);
    await load();
  }

  async function retry(delivery: Delivery) {
    if (!backgroundJobsEnabled) { setMessage('إعادة الإرسال متوقفة لأن العامل المجدول لمعالجة الطوابير متوقف.'); return; }
    if (!supabase) return;
    setSaving(true);
    const { error } = await supabase.rpc('admin_retry_notification', { p_notification_id: delivery.id });
    setSaving(false);
    if (error) { setMessage(error.message); return; }
    setMessage('أضيفت محاولة إرسال جديدة إلى الطابور، مع الاحتفاظ بسجل المحاولة السابقة.');
    await load();
  }

  const visibleTemplates = useMemo(() => payload.templates.filter(row =>
    (templateFilter === 'all' || row.channel === templateFilter)
    && (!search.trim() || `${row.event_key} ${row.title_template} ${row.body_template}`.toLowerCase().includes(search.trim().toLowerCase()))
  ), [payload.templates, templateFilter, search]);

  return <section className="notification-center panel">
    <div className="notification-center-heading">
      <div><h2>إعدادات الإشعارات الخارجية</h2>
        <p className="muted">هذه صفحة إعداد متقدم، وليست المكان المعتاد لإرسال تنبيه يومي للسائقين. لإرسال رسالة داخل التطبيق استخدم قسم «رسائل السائقين» من القائمة الرئيسية.</p>
        <p className="muted">هنا تدير قنوات Push وSMS والبريد وواتساب، وقوالبها وسجل محاولات الإرسال. لا تغيّر حالة قناة إلى «تم التحقق» إلا بعد نجاح اختبار حقيقي. مفاتيح الربط السرية تبقى في إعدادات Cloudflare ولا تظهر هنا.</p></div>
      <button className="secondary" disabled={loading || saving} onClick={() => void load()}>{loading ? 'جارٍ التحديث...' : 'تحديث المركز'}</button>
    </div>
    {message && <p className="notice" role="status">{message}</p>}


    <details className="notification-center-disclosure"><summary className="notification-disclosure-summary"><strong>قنوات الإشعارات الخارجية</strong><small>{payload.channels.filter(row => row.is_enabled).length} مفعّلة من {payload.channels.length}</small></summary><section className="notification-center-section">
      <div className="section-heading"><div><h3>قنوات الإشعارات الخارجية</h3><p className="muted">لا يمكن تفعيل أي قناة قبل تغيير حالتها إلى «تم التحقق» بعد إرسال فعلي ناجح من مزود الخدمة.</p></div></div>
      <div className="notification-channel-grid">
        {(['push','sms','email','whatsapp'] as Channel[]).map(channel => {
          const setting = payload.channels.find(row => row.channel === channel);
          const draft = drafts[channel];
          return <article className="notification-channel-card" key={channel}>
            <div className="notification-card-top"><strong>{channelLabels[channel]}</strong><span className={`pill ${draft.is_enabled ? 'active' : 'suspended'}`}>{draft.is_enabled ? 'مفعّل' : 'متوقف'}</span></div>
            <p><strong>المزود:</strong> {providerLabels[setting?.provider ?? channel] ?? setting?.provider ?? 'غير محدد'}</p>
            <label>حالة التكامل<select value={draft.integration_status} onChange={event => setDrafts(current => ({ ...current, [channel]: { ...current[channel], integration_status: event.target.value as ChannelSetting['integration_status'], is_enabled: event.target.value === 'verified' ? current[channel].is_enabled : false } }))}>
              <option value="not_configured">غير مضبوط</option><option value="sandbox">بيئة تجريبية</option><option value="verified">تم التحقق</option><option value="disabled">معطّل</option>
            </select></label>
            <label className="notification-enable-toggle"><input type="checkbox" checked={draft.is_enabled} disabled={draft.integration_status !== 'verified'} onChange={event => setDrafts(current => ({ ...current, [channel]: { ...current[channel], is_enabled: event.target.checked } }))} /> تفعيل القناة</label>
            <small>الحالة الحالية: {statusLabels[setting?.integration_status ?? 'not_configured'] ?? 'غير مضبوط'}{setting?.last_verified_at ? ` · آخر تحقق: ${new Date(setting.last_verified_at).toLocaleString('ar-SY-u-nu-latn')}` : ''}</small>
            {channel === 'push' && <div className="notification-test-token">
              <label>رمز جهاز اختبار تابع للشركة<input dir="ltr" autoComplete="off" value={pushTestToken} onChange={event => setPushTestToken(event.target.value)} placeholder="ExponentPushToken[...]" /></label>
              <button className="secondary" disabled={registeringPushToken || !pushTestToken.trim()} onClick={() => void registerPushTestToken()}>{registeringPushToken ? 'جارٍ الحفظ...' : 'ربط الجهاز بحساب المدير'}</button>
              <small>لا تستخدم رمز جهاز عميل أو سائق. سيُرسل الاختبار إلى الجهاز المرتبط بحساب المدير فقط.</small>
            </div>}
            <div className="notification-channel-actions">
              <button className="secondary" disabled={saving || testing !== null || !backgroundJobsEnabled || setting?.integration_status === 'disabled' || setting?.integration_status === 'not_configured'} onClick={() => void testChannel(channel)}>{testing === channel ? 'جارٍ تجهيز الاختبار...' : 'إرسال اختبار إلى حسابي'}</button>
              <button disabled={saving || testing !== null || (draft.is_enabled && draft.integration_status !== 'verified')} onClick={() => void saveChannel(channel)}>حفظ إعداد القناة</button>
            </div>
          </article>;
        })}
      </div>
      {!backgroundJobsEnabled && <p className="notification-center-warning">اختبار الإرسال متوقف مؤقتاً: العامل المجدول لمعالجة طوابير الإشعارات غير مفعّل في بيئة النشر.</p>}
      <p className="notification-center-warning">أرسل اختباراً إلى حساب المدير أولاً. لا يسمح النظام باعتماد القناة «تم التحقق» إلا بعد تسجيل نجاح اختبار خلال آخر 24 ساعة. لا يرسل الاختبار إلى عميل أو سائق آخر.</p>
    </section></details>

    <details className="notification-center-disclosure"><summary className="notification-disclosure-summary"><strong>قوالب الرسائل</strong><small>{payload.templates.length} قالب</small></summary><section className="notification-center-section">
      <div className="section-heading"><div><h3>قوالب الرسائل</h3><p className="muted">يمكن استخدام المتغيرات: <code>{'{{title}}'}</code> و<code>{'{{body}}'}</code> و<code>{'{{order_number}}'}</code>.</p></div></div>
      <div className="notification-template-toolbar"><label>القناة<select value={templateFilter} onChange={event => setTemplateFilter(event.target.value as Channel | 'all')}><option value="all">كل القنوات</option><option value="push">Push</option><option value="sms">SMS</option><option value="email">البريد</option><option value="whatsapp">واتساب</option></select></label><label>بحث<input value={search} onChange={event => setSearch(event.target.value)} placeholder="ابحث باسم الحدث أو نص الرسالة" /></label></div>
      {!visibleTemplates.length ? <p className="empty">لا توجد قوالب مطابقة.</p> : <div className="notification-template-list">
        {visibleTemplates.map(template => {
          const draft = templateDrafts[template.id] ?? { title_template: template.title_template, body_template: template.body_template, is_enabled: template.is_enabled };
          return <article className="notification-template-card" key={template.id}>
            <div className="notification-card-top"><strong>{template.event_key}</strong><span className="pill">{channelLabels[template.channel]}</span></div>
            <label>عنوان الرسالة<input maxLength={160} value={draft.title_template} onChange={event => setTemplateDrafts(current => ({ ...current, [template.id]: { ...draft, title_template: event.target.value } }))} /></label>
            <label>نص الرسالة<textarea rows={3} maxLength={1200} value={draft.body_template} onChange={event => setTemplateDrafts(current => ({ ...current, [template.id]: { ...draft, body_template: event.target.value } }))} /></label>
            <label className="notification-enable-toggle"><input type="checkbox" checked={draft.is_enabled} onChange={event => setTemplateDrafts(current => ({ ...current, [template.id]: { ...draft, is_enabled: event.target.checked } }))} /> القالب مفعّل</label>
            <button className="secondary" disabled={saving} onClick={() => void saveTemplate(template)}>حفظ القالب</button>
          </article>;
        })}
      </div>}
    </section></details>

    <details className="notification-center-disclosure"><summary className="notification-disclosure-summary"><strong>سجل الإرسال الأخير</strong><small>{payload.deliveries.length} سجل</small></summary><section className="notification-center-section">
      <div className="section-heading"><div><h3>سجل الإرسال الأخير</h3><p className="muted">يعرض آخر 100 إشعار خارجي وسجل كل محاولة دون عرض أرقام الهواتف أو عناوين البريد أو رموز الأجهزة. «قبله مزود الخدمة» لا يعني بالضرورة أن الجهاز عرض الرسالة للمستخدم.</p></div></div>
      {!payload.deliveries.length ? <p className="empty">لا توجد محاولات إرسال خارجية حتى الآن. ستظهر السجلات بعد تفعيل قناة والتحقق من مزودها وموافقة المستخدم على استقبالها.</p> : <div className="table-wrap"><table className="notification-delivery-table"><thead><tr><th>القناة</th><th>الرسالة</th><th>الحالة</th><th>المحاولات</th><th>المزود</th><th>الوقت</th><th>إجراء</th></tr></thead><tbody>
        {payload.deliveries.map(row => <tr key={row.id}><td>{channelLabels[row.channel]}</td><td><strong>{row.title}</strong><small>{row.body}</small></td><td><span className={`pill ${row.delivery_status === 'sent' ? 'active' : row.delivery_status === 'failed' ? 'suspended' : ''}`}>{deliveryLabels[row.delivery_status]}</span>{row.last_error && <small className="notification-error">{row.last_error}</small>}{row.attempt_history?.map(attempt => <small key={attempt.attempt_number}>#{attempt.attempt_number} · {attempt.outcome} · {new Date(attempt.attempted_at).toLocaleString('ar-SY-u-nu-latn')}{attempt.error_code ? ` · ${attempt.error_code}` : ''}</small>)}</td><td>{row.attempts}/5</td><td>{providerLabels[row.provider ?? ''] ?? row.provider ?? '—'}</td><td>{new Date(row.created_at).toLocaleString('ar-SY-u-nu-latn')}</td><td>{['failed','skipped'].includes(row.delivery_status) && <button className="secondary" disabled={saving || !backgroundJobsEnabled} onClick={() => void retry(row)}>إعادة إرسال</button>}</td></tr>)}
      </tbody></table></div>}
    </section></details>
    <details className="notification-center-disclosure">
      <summary className="notification-disclosure-summary"><strong>الحملات الإعلانية (للمدير)</strong><small>إعلانات وتسويق للعملاء، وليست رسائل تشغيلية للسائقين</small></summary>
      <AdvertisingCampaigns />
    </details>
    <p className="muted notification-center-footnote">الإشعارات داخل المنصة تبقى مستقلة وتعمل حتى عند توقف مزود خارجي. رسائل واتساب الصادرة تستخدم قالب Meta معتمداً، ولا تُرسل كنص حر خارج نافذة الخدمة المسموح بها. رسائل SMS الخاصة بتسجيل الدخول تظل ضمن إعدادات Auth ولا تُدار من هذا الطابور.</p>
  </section>;
}
