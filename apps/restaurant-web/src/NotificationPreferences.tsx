import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';

type Preferences = { sms?: boolean; email?: boolean; whatsapp?: boolean; push?: boolean };
const options = [
  { channel: 'sms', title: 'رسائل SMS', description: 'تنبيهات الطلبات المهمة إلى رقم الهاتف الموثق.' },
  { channel: 'email', title: 'البريد الإلكتروني', description: 'تحديثات الطلبات والتنبيهات إلى بريدك الموثق.' },
  { channel: 'whatsapp', title: 'واتساب', description: 'رسائل الخدمة عبر حساب WhatsApp Business عند توفر مزود معتمد.' },
] as const;

export default function NotificationPreferences() {
  const [preferences, setPreferences] = useState<Preferences>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) { setLoading(false); return; }
      const { data, error } = await supabase.rpc('get_my_notification_preferences');
      if (!active) return;
      if (error) setMessage(`تعذر تحميل تفضيلات الإشعارات: ${error.message}`);
      else setPreferences((data ?? {}) as Preferences);
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, []);

  async function update(channel: typeof options[number]['channel'], enabled: boolean) {
    if (!supabase) return;
    setSaving(channel); setMessage('');
    const { error } = await supabase.rpc('set_my_notification_preference', { p_channel: channel, p_enabled: enabled });
    setSaving(null);
    if (error) { setMessage(error.message); return; }
    setPreferences(current => ({ ...current, [channel]: enabled }));
    setMessage('تم حفظ تفضيلات الإشعارات.');
  }

  return <section className="notification-preferences-panel">
    <div><h3>تفضيلات الإشعارات</h3><p>الإشعارات داخل المنصة مستمرة. يمكنك اختيار قنوات الرسائل الخارجية، ويجب أن يكون رقم الهاتف أو البريد موثقاً لتفعيل القناة المناسبة.</p></div>
    {loading ? <p>جارٍ تحميل التفضيلات...</p> : <div className="notification-preference-options">
      {options.map(option => <label className="notification-preference-option" key={option.channel}>
        <span><strong>{option.title}</strong><small>{option.description}</small></span>
        <input type="checkbox" checked={Boolean(preferences[option.channel])} disabled={saving !== null}
          onChange={event => void update(option.channel, event.target.checked)} />
      </label>)}
    </div>}
    {message && <p className="notification-preferences-message" role="status">{message}</p>}
    <small>يُرسل واتساب فقط عند موافقتك الصريحة، وباستخدام قالب معتمد لدى Meta. قد تبقى القناة غير متاحة حتى تفعّل الإدارة مزود الخدمة.</small>
  </section>;
}
