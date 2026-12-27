import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { useAppFeedback } from '@delivery/ui';

type DriverOption = { user_id: string; full_name: string };

export default function DriverAnnouncements() {
  const { confirm: confirmAction } = useAppFeedback();
  const [drivers, setDrivers] = useState<DriverOption[]>([]);
  const [target, setTarget] = useState('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');

  const loadDrivers = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_list_active_drivers_for_notifications');
    setLoading(false);
    if (error) { setNotice(`تعذر تحميل قائمة السائقين: ${error.message}`); return; }
    setDrivers((data ?? []) as DriverOption[]);
  }, []);

  useEffect(() => { void loadDrivers(); }, [loadDrivers]);

  async function sendAnnouncement() {
    if (!supabase) return;
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) { setNotice('أدخل عنوان الرسالة ونصها.'); return; }
    if (target !== 'all' && !drivers.some(driver => driver.user_id === target)) {
      setNotice('اختر سائقاً نشطاً من القائمة.'); return;
    }
    const audience = target === 'all' ? 'جميع السائقين النشطين' : drivers.find(driver => driver.user_id === target)?.full_name ?? 'السائق المحدد';
    const approved = await confirmAction({ title: 'تأكيد إرسال الإشعار', message: `هل تريد إرسال هذا الإشعار إلى ${audience}؟`, confirmLabel: 'إرسال الإشعار' });
    if (!approved) return;
    setSending(true); setNotice('');
    const { data, error } = await supabase.rpc('admin_send_driver_notification', {
      p_title: cleanTitle,
      p_body: cleanBody,
      p_target_user_id: target === 'all' ? undefined : target,
    });
    setSending(false);
    if (error) { setNotice(`تعذر إرسال الإشعار: ${error.message}`); return; }
    setNotice(`تم حفظ الإشعار داخل التطبيق لدى ${Number(data) || 0} سائق. الإرسال الفوري كإشعار Push يحتاج تفعيل Expo Push واختباره.`);
    setTitle(''); setBody('');
  }

  return <section className="notification-center-section" aria-labelledby="driver-announcements-title">
    <div className="section-heading">
      <div><h3 id="driver-announcements-title">رسالة إدارية للسائقين</h3>
        <p className="muted">أرسل إعلاناً داخل التطبيق إلى جميع السائقين النشطين أو إلى سائق واحد.</p></div>
      <button className="secondary" type="button" disabled={loading} onClick={() => void loadDrivers()}>{loading ? 'جارٍ التحديث...' : 'تحديث قائمة السائقين'}</button>
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="notification-template-card">
      <label>المستلم
        <select value={target} onChange={event => setTarget(event.target.value)} disabled={loading || sending}>
          <option value="all">جميع السائقين النشطين ({drivers.length})</option>
          {drivers.map(driver => <option key={driver.user_id} value={driver.user_id}>{driver.full_name}</option>)}
        </select>
      </label>
      <label>عنوان الإشعار
        <input value={title} onChange={event => setTitle(event.target.value)} maxLength={160} placeholder="مثلاً: تنبيه مهم للسائقين" disabled={sending} />
      </label>
      <label>نص الرسالة
        <textarea value={body} onChange={event => setBody(event.target.value)} maxLength={1200} rows={4} placeholder="اكتب تفاصيل الرسالة هنا..." disabled={sending} />
      </label>
      <div className="notification-channel-actions">
        <small className="muted">{body.length}/1200 حرف</small>
        <button type="button" disabled={sending || loading || drivers.length === 0 || !title.trim() || !body.trim()} onClick={() => void sendAnnouncement()}>{sending ? 'جارٍ الإرسال...' : 'إرسال الإشعار'}</button>
      </div>
    </div>
  </section>;
}
