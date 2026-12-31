import { useCallback, useEffect, useState } from 'react';
import { nullableRpcArg, supabase } from './lib/supabase';

type Audience = 'all_customers' | 'customers_with_orders' | 'customers_without_orders';
type CampaignStatus = 'draft' | 'scheduled' | 'queued' | 'sending' | 'sent' | 'paused' | 'cancelled' | 'failed';
type Campaign = {
  id: string; title: string; body: string; image_url: string | null; action_url: string | null;
  action_label: string | null; audience: Audience; send_push: boolean; show_on_website: boolean; status: CampaignStatus;
  scheduled_at: string | null; created_at: string; started_at: string | null; sent_at: string | null;
  recipient_count: number; opened_count: number; clicked_count: number;
  push_queued_count: number; push_sent_count: number; push_failed_count: number; push_skipped_count: number;
};
type FormAction = 'draft' | 'send' | 'schedule';

const audienceLabels: Record<Audience, string> = {
  all_customers: 'جميع العملاء المسجلين',
  customers_with_orders: 'العملاء الذين لديهم طلب سابق',
  customers_without_orders: 'العملاء الذين لم ينفذوا طلباً بعد',
};
const statusLabels: Record<CampaignStatus, string> = {
  draft: 'مسودة', scheduled: 'مجدولة', queued: 'بانتظار المعالجة', sending: 'جارٍ التوزيع',
  sent: 'اكتمل توزيعها', paused: 'متوقفة مؤقتاً', cancelled: 'ملغاة', failed: 'فشلت',
};

function toLocalDateTime(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export default function AdvertisingCampaigns() {
  const backgroundJobsEnabled = import.meta.env.VITE_BACKGROUND_JOBS_ENABLED === 'true';
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [actionLabel, setActionLabel] = useState('');
  const [audience, setAudience] = useState<Audience>('all_customers');
  const [sendPush, setSendPush] = useState(true);
  const [showOnWebsite, setShowOnWebsite] = useState(true);
  const [scheduledAt, setScheduledAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_get_advertising_campaigns');
    setLoading(false);
    if (error) { setMessage(`تعذر تحميل الحملات: ${error.message}`); return; }
    setCampaigns(Array.isArray(data) ? data as Campaign[] : []);
  }, []);

  useEffect(() => { void load(); }, [load]);

  function clearForm() {
    setCampaignId(null); setTitle(''); setBody(''); setImageUrl(''); setActionUrl('');
    setActionLabel(''); setAudience('all_customers'); setSendPush(true); setShowOnWebsite(true); setScheduledAt('');
  }

  function editCampaign(row: Campaign) {
    if (!['draft', 'scheduled'].includes(row.status)) return;
    setCampaignId(row.id); setTitle(row.title); setBody(row.body); setImageUrl(row.image_url ?? '');
    setActionUrl(row.action_url ?? ''); setActionLabel(row.action_label ?? '');
    setAudience(row.audience); setSendPush(row.send_push); setShowOnWebsite(row.show_on_website); setScheduledAt(toLocalDateTime(row.scheduled_at));
    setMessage('تم تحميل الحملة للتعديل. لن يتغير جمهورها أو تُرسل قبل حفظها ثم اختيار الإرسال أو الجدولة.');
  }

  async function save(action: FormAction) {
    if (action !== 'draft' && !backgroundJobsEnabled) { setMessage('الإرسال والجدولة متوقفان لأن العامل المجدول لمعالجة الحملات غير مفعّل. يمكنك حفظ الإعلان كمسودة فقط.'); return; }
    if (!supabase) return;
    if (title.trim().length < 2 || body.trim().length < 2) { setMessage('أدخل عنوان الإعلان ونصه قبل الحفظ.'); return; }
    if (imageUrl.trim() && !/^https:\/\//i.test(imageUrl.trim())) { setMessage('رابط الصورة يجب أن يبدأ بـ HTTPS.'); return; }
    if (actionUrl.trim() && !(/^https:\/\//i.test(actionUrl.trim()) || (actionUrl.trim().startsWith('/') && !actionUrl.trim().startsWith('//')))) {
      setMessage('رابط الزر يجب أن يكون HTTPS أو مساراً داخلياً يبدأ بشرطة واحدة.'); return;
    }
    if (actionLabel.trim() && !actionUrl.trim()) { setMessage('أدخل رابط الزر قبل كتابة اسمه.'); return; }
    if (action === 'schedule' && (!scheduledAt || new Date(scheduledAt).getTime() <= Date.now())) {
      setMessage('اختر موعداً مستقبلياً لجدولة الإعلان.'); return;
    }
    setSaving(true); setMessage('');
    const scheduleIso = action === 'schedule' ? new Date(scheduledAt).toISOString() : action === 'draft' && scheduledAt ? new Date(scheduledAt).toISOString() : null;
    const { data: savedId, error: saveError } = await supabase.rpc('admin_save_advertising_campaign', {
      p_campaign_id: nullableRpcArg<string>(campaignId),
      p_title: title.trim(),
      p_body: body.trim(),
      p_image_url: nullableRpcArg<string>(imageUrl.trim() || null),
      p_action_url: nullableRpcArg<string>(actionUrl.trim() || null),
      p_action_label: nullableRpcArg<string>(actionLabel.trim() || null),
      p_audience: audience,
      p_send_push: sendPush,
      p_show_on_website: showOnWebsite && audience === 'all_customers',
      p_scheduled_at: nullableRpcArg<string>(scheduleIso),
    });
    if (saveError || typeof savedId !== 'string') {
      setSaving(false); setMessage(`تعذر حفظ الحملة: ${saveError?.message ?? 'لم يُرجع النظام معرّف الحملة'}`); return;
    }
    setCampaignId(savedId);
    if (action === 'draft') {
      setSaving(false); setMessage('حُفظت الحملة كمسودة. لن تصل للعملاء حتى تختار إرسالها أو جدولتها.');
      await load(); return;
    }
    const { data: publishState, error: publishError } = await supabase.rpc('admin_publish_advertising_campaign', { p_campaign_id: savedId });
    setSaving(false);
    if (publishError) { setMessage(`حُفظت الحملة، لكن تعذر بدء الإرسال: ${publishError.message}`); await load(); return; }
    setMessage(publishState === 'scheduled' ? 'تمت جدولة الحملة. سيبدأ توزيعها تلقائياً في الموعد المحدد.' : 'تم وضع الحملة في طابور الإرسال. سيبدأ توزيعها على دفعات تلقائياً.');
    clearForm();
    await load();
  }

  async function changeState(row: Campaign, action: 'pause' | 'resume') {
    if (action === 'resume' && !backgroundJobsEnabled) { setMessage('استئناف الحملة متوقف حتى تفعيل العامل المجدول.'); return; }
    if (!supabase) return;
    setSaving(true); setMessage('');
    const { error } = await supabase.rpc(action === 'pause' ? 'admin_pause_advertising_campaign' : 'admin_resume_advertising_campaign', { p_campaign_id: row.id });
    setSaving(false);
    if (error) { setMessage(`تعذر ${action === 'pause' ? 'إيقاف' : 'استئناف'} الحملة: ${error.message}`); return; }
    setMessage(action === 'pause' ? 'أُوقفت الحملة مؤقتاً. لن تُرسل دفعات Push جديدة حتى استئنافها.' : 'استؤنفت الحملة وستكمل من موضع توقفها دون تكرار المستلمين.');
    await load();
  }

  return <section className="advertising-campaigns">
    <div className="advertising-heading">
      <div><p className="eyebrow">الإعلانات التسويقية</p><h3>حملات إعلانية — صلاحية المدير حصراً</h3>
        <p>أنشئ إعلاناً يظهر داخل حساب العميل. ويمكن عرض إعلان عام لزوار الموقع، أو إرسال Push للأجهزة التي وافقت وسجلت اشتراكها فقط.</p></div>
      <button className="secondary" disabled={loading || saving} onClick={() => void load()}>{loading ? 'جارٍ التحديث...' : 'تحديث الحملات'}</button>
    </div>
    {message && <p className="advertising-message" role="status">{message}</p>}

    {!backgroundJobsEnabled && <p className="advertising-note" role="status">العامل المجدول متوقف حالياً؛ يمكنك حفظ المسودات وتعديلها، لكن الإرسال والجدولة والاستئناف غير متاحة حتى تفعيل المعالجة الخلفية.</p>}
    <div className="advertising-editor-grid">
      <form className="advertising-editor" onSubmit={event => { event.preventDefault(); void save('draft'); }}>
        <div className="advertising-editor-title"><h4>{campaignId ? 'تعديل مسودة' : 'إنشاء إعلان جديد'}</h4>{campaignId && <button className="text-button" type="button" onClick={clearForm}>إعلان جديد</button>}</div>
        <label>عنوان الإعلان<input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required placeholder="مثلاً: عروض نهاية الأسبوع" /></label>
        <label>نص الإعلان<textarea value={body} onChange={event => setBody(event.target.value)} maxLength={1200} rows={4} required placeholder="اكتب رسالة الإعلان للعملاء" /></label>
        <label>رابط صورة اختياري (HTTPS)<input dir="ltr" value={imageUrl} onChange={event => setImageUrl(event.target.value)} placeholder="https://example.com/banner.jpg" /></label>
        <div className="advertising-two-fields">
          <label>رابط الزر (اختياري)<input dir="ltr" value={actionUrl} onChange={event => setActionUrl(event.target.value)} placeholder="/restaurants أو https://..." /></label>
          <label>نص الزر<input value={actionLabel} onChange={event => setActionLabel(event.target.value)} maxLength={32} placeholder="اكتشف العرض" /></label>
        </div>
        <label>الجمهور المستهدف<select value={audience} onChange={event => { const next = event.target.value as Audience; setAudience(next); setShowOnWebsite(next === 'all_customers'); }}>
          <option value="all_customers">جميع العملاء المسجلين</option>
          <option value="customers_with_orders">العملاء الذين لديهم طلبات سابقة</option>
          <option value="customers_without_orders">العملاء الذين لم يطلبوا بعد</option>
        </select></label>
        <label className="advertising-push-choice"><input type="checkbox" checked={showOnWebsite} disabled={audience !== 'all_customers'} onChange={event => setShowOnWebsite(event.target.checked)} /><span><strong>إظهار الإعلان لزوار الموقع</strong><small>يظهر شريط الإعلان للزوار غير المسجلين أيضاً. متاح فقط عند اختيار جميع العملاء.</small></span></label>
        <label className="advertising-push-choice"><input type="checkbox" checked={sendPush} onChange={event => setSendPush(event.target.checked)} /><span><strong>إرسال Push أيضاً</strong><small>للعملاء الذين فعّلوا Push وسجلوا جهازاً. لا تُرسل SMS أو بريد أو واتساب ضمن الحملات.</small></span></label>
        <label>موعد الإرسال (اتركه فارغاً للمسودة أو الإرسال الفوري)<input type="datetime-local" value={scheduledAt} onChange={event => setScheduledAt(event.target.value)} /></label>
        <div className="advertising-actions">
          <button type="submit" className="secondary" disabled={saving}>{saving ? 'جارٍ الحفظ...' : 'حفظ كمسودة'}</button>
          <button type="button" disabled={saving || !backgroundJobsEnabled} onClick={() => void save('send')}>إرسال الآن</button>
          <button type="button" className="secondary" disabled={saving || !backgroundJobsEnabled} onClick={() => void save('schedule')}>جدولة الإعلان</button>
        </div>
      </form>

      <aside className="advertising-preview">
        <p className="eyebrow">معاينة الإعلان</p>
        <article className="advertising-preview-card">
          {imageUrl.trim() && /^https:\/\//i.test(imageUrl.trim()) && <img src={imageUrl.trim()} alt="معاينة صورة الإعلان" loading="lazy" />}
          <div><small>إعلان من MenuGo</small><h4>{title.trim() || 'عنوان الإعلان سيظهر هنا'}</h4><p>{body.trim() || 'سيظهر نص الإعلان هنا للعميل.'}</p>
            {actionUrl.trim() && <span className="advertising-preview-button">{actionLabel.trim() || 'اكتشف المزيد'}</span>}</div>
        </article>
        <p className="advertising-note">يظهر الإعلان داخل صندوق إشعارات العميل. Push يصل فقط إذا سمح العميل بإشعارات المتصفح أو التطبيق وكان جهازه مسجلاً. يحد النظام الإرسال إلى 3 حملات Push لكل عميل خلال 24 ساعة.</p>
      </aside>
    </div>

    <section className="advertising-history">
      <div><h4>سجل الحملات ونتائجها</h4><p>الفتح يعني أن العميل قرأ إشعار الحملة داخل حسابه أو فتحه من Push. «قبله مزود Push» لا يثبت أن الجهاز عرض الإشعار فعلياً.</p></div>
      {campaigns.length === 0 ? <p className="advertising-empty">لا توجد حملات بعد. أنشئ إعلاناً كمسودة ثم أرسله أو جدولته.</p> : <div className="advertising-campaign-list">
        {campaigns.map(row => <article className="advertising-campaign-card" key={row.id}>
          <div className="advertising-campaign-card-heading"><div><strong>{row.title}</strong><small>{audienceLabels[row.audience]} · {row.show_on_website ? 'يظهر لزوار الموقع' : 'داخل حسابات الجمهور فقط'} · {new Date(row.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></div><span className={`advertising-status advertising-status-${row.status}`}>{statusLabels[row.status]}</span></div>
          <p>{row.body}</p>
          <div className="advertising-metrics">
            <span><strong>{row.recipient_count}</strong><small>مستلم</small></span>
            <span><strong>{row.opened_count}</strong><small>فتح</small></span>
            <span><strong>{row.clicked_count}</strong><small>نقر</small></span>
            <span><strong>{row.push_sent_count}</strong><small>قبله Push</small></span>
            <span><strong>{row.push_queued_count}</strong><small>Push معلّق</small></span>
            <span><strong>{row.push_failed_count}</strong><small>Push فاشل</small></span>
          </div>
          <div className="advertising-campaign-actions">
            {['draft','scheduled'].includes(row.status) && <button className="secondary" disabled={saving} onClick={() => editCampaign(row)}>تعديل المسودة</button>}
            {['scheduled','queued','sending','sent'].includes(row.status) && <button className="secondary" disabled={saving} onClick={() => void changeState(row,'pause')}>إيقاف مؤقت</button>}
            {row.status === 'paused' && <button disabled={saving || !backgroundJobsEnabled} onClick={() => void changeState(row,'resume')}>استئناف الحملة</button>}
          </div>
        </article>)}
      </div>}
    </section>
  </section>;
}
