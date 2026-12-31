import { useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';

type Preferences = { sms?: boolean; email?: boolean; whatsapp?: boolean; push?: boolean };
const options = [
  { channel: 'sms', title: 'رسائل SMS', description: 'تنبيهات الطلبات المهمة إلى رقم الهاتف الموثق.' },
  { channel: 'email', title: 'البريد الإلكتروني', description: 'تحديثات الطلبات والتنبيهات إلى بريدك الموثق.' },
  { channel: 'whatsapp', title: 'واتساب', description: 'رسائل الخدمة عبر حساب WhatsApp Business عند توفر مزود معتمد.' },
] as const;

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export default function NotificationPreferences() {
  const [preferences, setPreferences] = useState<Preferences>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const publicVapidKey = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY as string | undefined;
  const webPushReady = import.meta.env.VITE_WEB_PUSH_ENABLED === 'true' && Boolean(publicVapidKey);
  const backgroundJobsEnabled = import.meta.env.VITE_BACKGROUND_JOBS_ENABLED === 'true';
  const externalChannelReady: Record<typeof options[number]['channel'], boolean> = {
    sms: backgroundJobsEnabled && import.meta.env.VITE_SMS_NOTIFICATIONS_READY === 'true',
    email: backgroundJobsEnabled && import.meta.env.VITE_EMAIL_NOTIFICATIONS_READY === 'true',
    whatsapp: backgroundJobsEnabled && import.meta.env.VITE_WHATSAPP_NOTIFICATIONS_READY === 'true',
  };
  const webPushSupported = useMemo(() => typeof window !== 'undefined'
    && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window, []);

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
    if (enabled && !externalChannelReady[channel]) { setMessage('هذه القناة غير متاحة حالياً؛ يجب إعداد مزودها وتشغيل العامل الخلفي والتحقق من نجاح الاختبار أولاً.'); return; }
    if (!supabase) return;
    setSaving(channel); setMessage('');
    const { error } = await supabase.rpc('set_my_notification_preference', { p_channel: channel, p_enabled: enabled });
    setSaving(null);
    if (error) { setMessage(error.message); return; }
    setPreferences(current => ({ ...current, [channel]: enabled }));
    setMessage('تم حفظ تفضيلات الإشعارات.');
  }

  async function toggleWebPush(enabled: boolean) {
    if (!supabase) return;
    if (enabled && !webPushReady) { setMessage('خدمة إشعارات المتصفح غير مهيأة بالكامل في هذه النسخة حالياً.'); return; }
    if (!webPushSupported) { setMessage('هذا المتصفح لا يدعم إشعارات Push. استخدم متصفحاً يدعم تثبيت تطبيقات الويب.'); return; }
    setSaving('push'); setMessage('');
    try {
      if (enabled) {
        if (!publicVapidKey) { setSaving(null); setMessage('مفتاح VAPID العام غير مضبوط.'); return; }
        let permission = Notification.permission;
        if (permission === 'default') permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setSaving(null);
          setMessage(permission === 'denied' ? 'إذن الإشعارات مرفوض من إعدادات المتصفح. غيّر الإذن من إعدادات الموقع أولاً.' : 'لم تمنح إذن الإشعارات. لم يتم تسجيل هذا الجهاز.');
          return;
        }
        const applicationServerKey = base64UrlToBytes(publicVapidKey);
        const registration = await navigator.serviceWorker.ready;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationServerKey as BufferSource,
          });
        }
        const details = subscription.toJSON();
        if (!details.endpoint || !details.keys?.p256dh || !details.keys.auth) {
          await subscription.unsubscribe();
          throw new Error('تعذر قراءة بيانات اشتراك الإشعارات من المتصفح.');
        }
        const { error } = await supabase.rpc('register_my_web_push_subscription', {
          p_endpoint: details.endpoint,
          p_p256dh: details.keys.p256dh,
          p_auth_key: details.keys.auth,
          p_expiration_time: subscription.expirationTime ? new Date(subscription.expirationTime).toISOString() : undefined,
        });
        if (error) {
          await subscription.unsubscribe();
          throw new Error(error.message);
        }
        setPreferences(current => ({ ...current, push: true }));
        setMessage('تم تفعيل إشعارات العروض عبر المتصفح على هذا الجهاز.');
      } else {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const { error } = await supabase.rpc('remove_my_web_push_subscription', { p_endpoint: subscription.endpoint });
          if (error) throw new Error(error.message);
          await subscription.unsubscribe();
        }
        const { error: preferenceError } = await supabase.rpc('set_my_notification_preference', { p_channel: 'push', p_enabled: false });
        if (preferenceError) throw new Error(preferenceError.message);
        setPreferences(current => ({ ...current, push: false }));
        setMessage('تم إيقاف إشعارات Push لهذا الحساب وإلغاء اشتراك هذا المتصفح.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر تحديث اشتراك الإشعارات.');
    } finally {
      setSaving(null);
    }
  }

  return <section className="notification-preferences-panel">
    <div><h3>تفضيلات الإشعارات</h3><p>الإشعارات داخل المنصة مستمرة. اختر قنوات الرسائل الخارجية التي توافق على استقبالها، ويجب توثيق رقم الهاتف أو البريد لتفعيل القناة المناسبة.</p></div>
    {loading ? <p>جارٍ تحميل التفضيلات...</p> : <div className="notification-preference-options">
      {options.map(option => <label className="notification-preference-option" key={option.channel}>
        <span><strong>{option.title}</strong><small>{option.description}</small></span>
        <input type="checkbox" checked={Boolean(preferences[option.channel])} disabled={saving !== null || (!preferences[option.channel] && !externalChannelReady[option.channel])}
          onChange={event => void update(option.channel, event.target.checked)} />
        {!externalChannelReady[option.channel] && <small>غير متاحة حالياً حتى إعداد مزود القناة وتشغيل المعالجة الخلفية بنجاح.</small>}
      </label>)}
      <div className="notification-preference-option notification-web-push-option">
        <span><strong>إشعارات العروض عبر المتصفح</strong><small>تصل إلى هذا الجهاز حتى عندما لا يكون الموقع مفتوحاً، إذا كان المتصفح يدعم ذلك ووافق المستخدم على الإذن.</small></span>
        <button type="button" className={preferences.push ? 'secondary' : ''} disabled={saving !== null || !webPushSupported || (!preferences.push && !webPushReady)}
          onClick={() => void toggleWebPush(!preferences.push)}>{saving === 'push' ? 'جارٍ التحديث...' : preferences.push ? 'إيقاف الإشعارات' : 'تفعيل الإشعارات'}</button>
      </div>
      {!webPushReady && <small className="notification-web-push-note">إشعارات متصفح PWA مجهزة برمجياً، لكنها غير مفعّلة حتى ضبط مفتاح VAPID العام والخاص وتفعيل عامل الإرسال.</small>}
      {webPushSupported && publicVapidKey && Notification.permission === 'denied' && <small className="notification-web-push-note">إذن الإشعارات مرفوض في المتصفح. يمكن تغييره من إعدادات الموقع في المتصفح.</small>}
      {!webPushSupported && <small className="notification-web-push-note">هذا الجهاز أو المتصفح لا يوفر واجهة Web Push المطلوبة.</small>}
    </div>}
    {message && <p className="notification-preferences-message" role="status">{message}</p>}
    <small>لا نطلب إذن الإشعارات تلقائياً؛ يبدأ التسجيل فقط عندما تضغط على «تفعيل الإشعارات». ويمكنك إلغاء الاشتراك لاحقاً.</small>
  </section>;
}
