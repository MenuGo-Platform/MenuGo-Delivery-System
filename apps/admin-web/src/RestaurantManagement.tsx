import { normalizeDigits } from '@delivery/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import QRCode from 'qrcode';
import { parseSypAmount } from '@delivery/shared';
import { nullableRpcArg, supabase } from './lib/supabase';
import { useAppFeedback } from '@delivery/ui';

type RestaurantMember = {
  user_id: string; access_level: 'owner' | 'manager' | 'staff'; created_at: string;
  full_name: string; phone: string | null; email: string | null; is_active: boolean;
};
type RestaurantHour = { weekday: number; opens_at: string | null; closes_at: string | null; is_closed: boolean };
type RestaurantRecord = {
  id: string; name: string; slug: string; description: string | null; phone: string; logo_path: string | null;
  address_line: string; city: string; latitude: number | null; longitude: number | null;
  status: 'pending' | 'active' | 'paused' | 'rejected' | 'suspended';
  commission_basis_points: number; commission_is_custom: boolean; minimum_order_syp: number;
  estimated_prep_minutes: number; restaurant_portal_enabled: boolean; online_orders_enabled: boolean;
  whatsapp_orders_enabled: boolean; phone_orders_enabled: boolean; management_notes: string | null;
  created_at: string; updated_at: string; members: RestaurantMember[]; hours: RestaurantHour[];
  qr: { public_code: string; created_at: string; scan_count: number; scans_last_7_days: number; last_scanned_at: string | null } | null;
};
type ManagementPayload = { default_commission_basis_points: number; restaurants: RestaurantRecord[] };
type HourDraft = { weekday: number; opens_at: string; closes_at: string; is_closed: boolean };
type RestaurantForm = {
  name: string; slug: string; description: string; phone: string; address_line: string; city: string;
  latitude: string; longitude: string; minimum_order_syp: string; estimated_prep_minutes: string;
  restaurant_portal_enabled: boolean; online_orders_enabled: boolean; whatsapp_orders_enabled: boolean;
  phone_orders_enabled: boolean; management_notes: string;
};

const weekdayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const statusNames: Record<RestaurantRecord['status'], string> = {
  pending: 'بانتظار المراجعة', active: 'نشط', paused: 'متوقف مؤقتاً', rejected: 'مرفوض', suspended: 'موقوف',
};
const emptyForm: RestaurantForm = {
  name: '', slug: '', description: '', phone: '', address_line: '', city: '', latitude: '', longitude: '',
  minimum_order_syp: '0', estimated_prep_minutes: '20', restaurant_portal_enabled: false,
  online_orders_enabled: false, whatsapp_orders_enabled: true, phone_orders_enabled: true, management_notes: '',
};
function emptyHours(): HourDraft[] {
  return weekdayNames.map((_, weekday) => ({ weekday, opens_at: '09:00', closes_at: '23:00', is_closed: false }));
}
function toForm(row: RestaurantRecord): RestaurantForm {
  return {
    name: row.name, slug: row.slug, description: row.description ?? '', phone: row.phone ?? '',
    address_line: row.address_line, city: row.city, latitude: row.latitude == null ? '' : String(row.latitude),
    longitude: row.longitude == null ? '' : String(row.longitude), minimum_order_syp: String(row.minimum_order_syp ?? 0),
    estimated_prep_minutes: String(row.estimated_prep_minutes ?? 20), restaurant_portal_enabled: row.restaurant_portal_enabled,
    online_orders_enabled: row.online_orders_enabled, whatsapp_orders_enabled: row.whatsapp_orders_enabled,
    phone_orders_enabled: row.phone_orders_enabled, management_notes: row.management_notes ?? '',
  };
}

export default function RestaurantManagement() {
  const { confirm: requestConfirm, prompt: requestText } = useAppFeedback();
  const [records, setRecords] = useState<RestaurantRecord[]>([]);
  const [defaultCommission, setDefaultCommission] = useState(1000);
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState<RestaurantForm>(emptyForm);
  const [hours, setHours] = useState<HourDraft[]>(emptyHours());
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState<RestaurantForm>(emptyForm);
  const [commissionDraft, setCommissionDraft] = useState('10');
  const [useCustomCommission, setUseCustomCommission] = useState(false);
  const [statusReason, setStatusReason] = useState('');
  const [identity, setIdentity] = useState('');
  const [memberLevel, setMemberLevel] = useState<RestaurantMember['access_level']>('manager');
  const [qrImage, setQrImage] = useState('');
  const [qrTarget, setQrTarget] = useState('');
  const [qrCampaignSource, setQrCampaignSource] = useState('restaurant_qr');
  const [qrCampaignName, setQrCampaignName] = useState('');
  const customerBaseUrl = (import.meta.env.VITE_CUSTOMER_APP_URL as string | undefined)?.trim().replace(/\/+$/, '') ?? '';
  const selected = useMemo(() => records.find(row => row.id === selectedId) ?? null, [records, selectedId]);
  const pending = useMemo(() => records.filter(row => row.status === 'pending'), [records]);
  const visible = useMemo(() => records.filter(row => `${row.name} ${row.phone} ${row.city} ${row.slug}`.toLowerCase().includes(search.trim().toLowerCase())), [records, search]);

  const load = useCallback(async (preserveSelection = true) => {
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة.'); return; }
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_get_restaurant_management');
    setLoading(false);
    if (error) { setMessage(`تعذر تحميل إدارة المطاعم: ${error.message}`); return; }
    const payload = data as ManagementPayload;
    const rows = Array.isArray(payload?.restaurants) ? payload.restaurants : [];
    setRecords(rows);
    setDefaultCommission(Number(payload?.default_commission_basis_points ?? 1000));
    setSelectedId(current => preserveSelection && rows.some(row => row.id === current) ? current : (rows[0]?.id ?? ''));
    setMessage('تم تحديث بيانات المطاعم والطلبات والرموز.');
  }, []);

  useEffect(() => { void load(false); }, [load]);

  useEffect(() => {
    if (!selected) return;
    setForm(toForm(selected));
    setCommissionDraft((selected.commission_basis_points / 100).toString());
    setUseCustomCommission(selected.commission_is_custom);
    const existing = new Map(selected.hours.map(row => [row.weekday, row]));
    setHours(emptyHours().map(day => {
      const row = existing.get(day.weekday);
      return row ? { weekday: day.weekday, opens_at: row.opens_at ?? '09:00', closes_at: row.closes_at ?? '23:00', is_closed: row.is_closed } : day;
    }));
    setStatusReason(''); setIdentity(''); setMemberLevel('manager');
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    async function createQr() {
      setQrImage(''); setQrTarget('');
      if (!selected?.qr?.public_code || !customerBaseUrl) return;
      const params = new URLSearchParams({ qr: selected.qr.public_code });
      if (qrCampaignSource.trim()) params.set('utm_source', qrCampaignSource.trim());
      if (qrCampaignName.trim()) params.set('utm_campaign', qrCampaignName.trim());
      const target = `${customerBaseUrl}/?${params.toString()}`;
      setQrTarget(target);
      try {
        const image = await QRCode.toDataURL(target, { width: 640, margin: 2, errorCorrectionLevel: 'M' });
        if (active) setQrImage(image);
      } catch (error) {
        if (active) setMessage(`تعذر توليد صورة QR: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`);
      }
    }
    void createQr();
    return () => { active = false; };
  }, [selected?.qr?.public_code, customerBaseUrl, qrCampaignSource, qrCampaignName]);

  function validateProfile(data: RestaurantForm) {
    const minimum = parseSypAmount(data.minimum_order_syp);
    const prep = Number(data.estimated_prep_minutes);
    const latText = data.latitude.trim(); const lngText = data.longitude.trim();
    const lat = latText ? Number(latText) : null; const lng = lngText ? Number(lngText) : null;
    if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || lng === null || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180))) {
      setMessage('أدخل خط العرض والطول معاً أو اتركهما فارغين، وتأكد من صحة الإحداثيات.'); return null;
    }
    if (minimum === null || !Number.isInteger(prep) || prep < 0 || prep > 600) {
      setMessage('الحد الأدنى يجب أن يكون بالليرة السورية دون كسور، وزمن التحضير بين 0 و600 دقيقة.'); return null;
    }
    if (!data.restaurant_portal_enabled && !data.online_orders_enabled && !data.whatsapp_orders_enabled && !data.phone_orders_enabled) {
      setMessage('فعّل قناة تشغيل واحدة على الأقل للمطعم.'); return null;
    }
    if (!/^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?$/.test(data.slug.trim()) || data.slug.trim().length < 3 || data.slug.trim().length > 60) {
      setMessage('معرّف الرابط يجب أن يكون 3–60 حرفاً إنجليزياً أو رقماً أو شرطة.'); return null;
    }
    return { minimum, prep, lat, lng };
  }

  async function createManagedRestaurant(event: FormEvent) {
    event.preventDefault(); if (!supabase) return;
    const valid = validateProfile(createForm); if (!valid) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('admin_create_managed_restaurant', {
      p_name: createForm.name.trim(), p_slug: createForm.slug.trim(), p_phone: createForm.phone.trim(),
      p_address_line: createForm.address_line.trim(), p_city: createForm.city.trim(),
      p_description: nullableRpcArg<string>(createForm.description.trim() || null), p_latitude: nullableRpcArg<number>(valid.lat), p_longitude: nullableRpcArg<number>(valid.lng),
      p_minimum_order_syp: valid.minimum, p_estimated_prep_minutes: valid.prep,
      p_restaurant_portal_enabled: createForm.restaurant_portal_enabled,
      p_online_orders_enabled: createForm.online_orders_enabled,
      p_whatsapp_orders_enabled: createForm.whatsapp_orders_enabled,
      p_phone_orders_enabled: createForm.phone_orders_enabled, p_management_notes: nullableRpcArg<string>(createForm.management_notes.trim() || null),
    });
    setBusy(false);
    if (error) { setMessage(`تعذر إضافة المطعم: ${error.message}`); return; }
    setShowCreate(false); setCreateForm(emptyForm); setMessage('تم تسجيل المطعم تحت إدارة الشركة وإنشاء رمز QR ثابت له.');
    await load(false); if (typeof data === 'string') setSelectedId(data);
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault(); if (!supabase || !selected) return;
    const valid = validateProfile(form); if (!valid) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_update_restaurant_profile', {
      p_restaurant_id: selected.id, p_name: form.name.trim(), p_slug: form.slug.trim(), p_phone: form.phone.trim(),
      p_address_line: form.address_line.trim(), p_city: form.city.trim(), p_description: nullableRpcArg<string>(form.description.trim() || null),
      p_latitude: nullableRpcArg<number>(valid.lat), p_longitude: nullableRpcArg<number>(valid.lng), p_minimum_order_syp: valid.minimum,
      p_estimated_prep_minutes: valid.prep, p_restaurant_portal_enabled: form.restaurant_portal_enabled,
      p_online_orders_enabled: form.online_orders_enabled, p_whatsapp_orders_enabled: form.whatsapp_orders_enabled,
      p_phone_orders_enabled: form.phone_orders_enabled, p_management_notes: nullableRpcArg<string>(form.management_notes.trim() || null),
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ بيانات المطعم: ${error.message}`); return; }
    setMessage('تم حفظ بيانات المطعم. لم يتغير رمز QR عند تغيير الاسم أو الرابط.'); await load();
  }

  async function reviewApplication(id: string, decision: 'approved' | 'rejected') {
    if (!supabase) return;
    const note = await requestText({ title: decision === 'rejected' ? 'رفض طلب المطعم' : 'ملاحظة المراجعة', message: decision === 'rejected' ? 'اكتب سبب الرفض ليُحفظ في سجل المراجعة.' : 'يمكنك كتابة ملاحظة اختيارية للمراجعة.', placeholder: 'اكتب الملاحظة هنا', multiline: true, required: decision === 'rejected', danger: decision === 'rejected', confirmLabel: decision === 'rejected' ? 'تأكيد الرفض' : 'حفظ الملاحظة' });
    if (note === null) return;
    if (decision === 'rejected' && note.trim().length < 3) { setMessage('سبب الرفض إلزامي ويجب أن يكون واضحاً.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('review_restaurant_application', {
      p_restaurant_id: id, p_decision: decision, p_rejection_note: note.trim() || undefined,
    });
    setBusy(false);
    if (error) { setMessage(`تعذرت مراجعة الطلب: ${error.message}`); return; }
    setMessage(decision === 'approved' ? 'تم قبول طلب المطعم وتفعيل الحساب وربط دور المطعم بصاحب الطلب.' : 'تم رفض طلب المطعم مع حفظ السبب.');
    await load();
  }

  async function saveCommission() {
    if (!supabase || !selected) return;
    const percent = Number(commissionDraft);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100 || Math.round(percent * 100) !== percent * 100) {
      setMessage('أدخل نسبة عمولة من 0 إلى 100 وبحد أقصى منزلتين عشريتين.'); return;
    }
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_restaurant_commission', {
      p_restaurant_id: selected.id,
      p_commission_basis_points: Math.round(percent * 100),
      p_is_custom: useCustomCommission,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ العمولة: ${error.message}`); return; }
    setMessage(useCustomCommission ? 'تم حفظ العمولة المخصصة للمطعم.' : 'تم ربط المطعم بالعمولة الافتراضية للشركة.'); await load();
  }

  async function saveHours() {
    if (!supabase || !selected) return;
    for (const day of hours) {
      if (!day.is_closed && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.opens_at) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(day.closes_at) || day.opens_at === day.closes_at)) {
        setMessage(`تأكد من وقتي الفتح والإغلاق في يوم ${weekdayNames[day.weekday]}.`); return;
      }
    }
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_restaurant_hours', {
      p_restaurant_id: selected.id,
      p_hours: hours.map(day => ({ weekday: day.weekday, opens_at: day.is_closed ? null : day.opens_at, closes_at: day.is_closed ? null : day.closes_at, is_closed: day.is_closed })),
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ ساعات العمل: ${error.message}`); return; }
    setMessage('تم حفظ جدول ساعات العمل للأيام السبعة وتسجيل التغيير.'); await load();
  }

  async function saveMember(userId: string, accessLevel: RestaurantMember['access_level']) {
    if (!supabase || !selected) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_restaurant_member_by_identity', {
      p_restaurant_id: selected.id, p_identity: userId, p_access_level: accessLevel, p_enabled: true,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ صلاحية الحساب: ${error.message}`); return; }
    setMessage('تم تحديث صلاحيات حساب المطعم.'); await load();
  }

  async function addMember(event: FormEvent) {
    event.preventDefault(); if (!supabase || !selected) return;
    if (!identity.trim()) { setMessage('أدخل UUID الحساب أو رقم الهاتف أو البريد الإلكتروني.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_restaurant_member_by_identity', {
      p_restaurant_id: selected.id, p_identity: identity.trim(), p_access_level: memberLevel, p_enabled: true,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر ربط الحساب بالمطعم: ${error.message}`); return; }
    setIdentity(''); setMessage('تم ربط الحساب بالمطعم ومنحه الصلاحية المطلوبة.'); await load();
  }

  async function removeMember(member: RestaurantMember) {
    if (!supabase || !selected) return;
    if (!(await requestConfirm({ title: 'إلغاء صلاحية الموظف', message: `هل تريد إزالة صلاحية ${member.full_name} من هذا المطعم؟ سيبقى حساب المستخدم وسجلاته محفوظة.`, confirmLabel: 'إزالة الصلاحية', danger: true }))) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_restaurant_member_by_identity', {
      p_restaurant_id: selected.id, p_identity: member.user_id, p_access_level: member.access_level, p_enabled: false,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر إزالة الحساب: ${error.message}`); return; }
    setMessage('تم إلغاء ربط الحساب بالمطعم مع الاحتفاظ بحساب المستخدم وسجلاته.'); await load();
  }

  async function uploadSelectedLogo(file: File | undefined) {
    if (!supabase || !selected || !file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setMessage('اختر صورة JPG أو PNG أو WebP.'); return; }
    if (file.size > 5 * 1024 * 1024) { setMessage('حجم الشعار يجب ألا يتجاوز 5 ميغابايت.'); return; }
    setBusy(true);
    const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${selected.id}/brand/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from('restaurant-menu-images').upload(path, file, { upsert: false, contentType: file.type });
    if (uploadError) { setBusy(false); setMessage(`تعذر رفع شعار المطعم: ${uploadError.message}`); return; }
    const { error: updateError } = await supabase.from('restaurants').update({ logo_path: path }).eq('id', selected.id);
    if (updateError) {
      await supabase.storage.from('restaurant-menu-images').remove([path]);
      setBusy(false); setMessage(`تعذر ربط الشعار بالمطعم: ${updateError.message}`); return;
    }
    setBusy(false);
    setMessage('تم تحديث شعار المطعم بنجاح.');
    await load();
  }

  const selectedLogoUrl = selected?.logo_path && supabase
    ? supabase.storage.from('restaurant-menu-images').getPublicUrl(selected.logo_path).data.publicUrl : null;

  async function changeStatus(nextStatus: 'active' | 'paused' | 'suspended') {
    if (!supabase || !selected) return;
    const reason = statusReason.trim();
    if (reason.length < 3) { setMessage('اكتب سبب تغيير حالة المطعم قبل الحفظ.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_restaurant_status', { p_restaurant_id: selected.id, p_status: nextStatus, p_reason: reason });
    setBusy(false);
    if (error) { setMessage(`تعذر تغيير حالة المطعم: ${error.message}`); return; }
    setStatusReason(''); setMessage(`تم تغيير حالة المطعم إلى: ${statusNames[nextStatus]}.`); await load();
  }

  function downloadQr() {
    if (!qrImage || !selected) return;
    const anchor = document.createElement('a'); anchor.href = qrImage; anchor.download = `restaurant-${selected.slug}-qr.png`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
  }

  function printQr() {
    if (!qrImage || !selected || !qrTarget) return;
    const popup = window.open('', '_blank', 'width=760,height=900');
    if (!popup) { setMessage('اسمح بفتح النوافذ المنبثقة حتى تتمكن من طباعة QR.'); return; }
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[char] ?? char));
    const safeName = escapeHtml(selected.name);
    const safeTarget = escapeHtml(qrTarget);
    popup.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>QR ${safeName}</title><style>body{font-family:Arial,sans-serif;text-align:center;padding:35px;color:#172033}img{width:520px;max-width:90vw;height:auto}h1{font-size:32px}p{word-break:break-all;color:#555}@media print{button{display:none}}</style></head><body><h1>${safeName}</h1><img src="${qrImage}" alt="QR"><p>امسح الرمز لفتح قائمة المطعم</p><p>${safeTarget}</p><button onclick="window.print()">طباعة</button></body></html>`);
    popup.document.close();
  }

  return <div className="panel restaurant-admin-panel">
    <div className="restaurant-admin-heading">
      <div><p className="eyebrow">الإدارة المركزية للمطاعم</p><h2>إدارة المطاعم وQR</h2><p className="muted">قبول طلبات الانضمام، وإدارة بيانات المطاعم وموظفيها وساعات العمل والعمولات والرموز.</p></div>
      <div className="restaurant-admin-actions"><button className="secondary" disabled={loading} onClick={() => void load()}>{loading ? 'جارٍ التحديث...' : 'تحديث البيانات'}</button><button onClick={() => setShowCreate(value => !value)}>{showCreate ? 'إغلاق نموذج الإضافة' : 'إضافة مطعم تديره الشركة'}</button></div>
    </div>
    {message && <p className="notice" role="status">{message}</p>}

    {showCreate && <form className="application-card restaurant-create-form" onSubmit={createManagedRestaurant}>
      <h3>إضافة مطعم دون حساب بوابة</h3>
      <p>للمطاعم التي تعمل عبر واتساب أو الهاتف أو بإدارة الشركة مباشرة. لن يتم إنشاء حساب مستخدم أو تسجيل دخول لصاحب المطعم تلقائياً.</p>
      <div className="form-grid">
        <label>اسم المطعم<input required value={createForm.name} onChange={e => setCreateForm(v => ({ ...v, name: e.target.value }))}/></label>
        <label>معرّف الرابط (بالإنجليزية)<input required dir="ltr" value={createForm.slug} onChange={e => setCreateForm(v => ({ ...v, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') }))} placeholder="restaurant-name"/></label>
        <label>رقم الهاتف / واتساب<input required dir="ltr" value={createForm.phone} onChange={e => setCreateForm(v => ({ ...v, phone: normalizeDigits(e.target.value) }))} placeholder="+963..."/></label>
        <label>المدينة<input required value={createForm.city} onChange={e => setCreateForm(v => ({ ...v, city: e.target.value }))}/></label>
        <label className="wide">العنوان التفصيلي<input required value={createForm.address_line} onChange={e => setCreateForm(v => ({ ...v, address_line: e.target.value }))}/></label>
        <label className="wide">وصف المطعم<textarea rows={2} value={createForm.description} onChange={e => setCreateForm(v => ({ ...v, description: e.target.value }))}/></label>
        <label>خط العرض<input dir="ltr" inputMode="decimal" value={createForm.latitude} onChange={e => setCreateForm(v => ({ ...v, latitude: e.target.value }))}/></label>
        <label>خط الطول<input dir="ltr" inputMode="decimal" value={createForm.longitude} onChange={e => setCreateForm(v => ({ ...v, longitude: e.target.value }))}/></label>
        <label>الحد الأدنى للطلب (ل.س)<input required type="number" min="0" step="1" value={createForm.minimum_order_syp} onChange={e => setCreateForm(v => ({ ...v, minimum_order_syp: e.target.value }))}/></label>
        <label>زمن التحضير بالدقائق<input required type="number" min="0" max="600" step="1" value={createForm.estimated_prep_minutes} onChange={e => setCreateForm(v => ({ ...v, estimated_prep_minutes: e.target.value }))}/></label>
      </div>
      <div className="restaurant-channel-grid">
        <label><input type="checkbox" checked={createForm.restaurant_portal_enabled} onChange={e => setCreateForm(v => ({ ...v, restaurant_portal_enabled: e.target.checked }))}/> السماح لصاحب المطعم بالدخول إلى بوابة المطاعم</label>
        <label><input type="checkbox" checked={createForm.online_orders_enabled} onChange={e => setCreateForm(v => ({ ...v, online_orders_enabled: e.target.checked }))}/> الطلب الإلكتروني من المنصة</label>
        <label><input type="checkbox" checked={createForm.whatsapp_orders_enabled} onChange={e => setCreateForm(v => ({ ...v, whatsapp_orders_enabled: e.target.checked }))}/> الطلب عبر واتساب</label>
        <label><input type="checkbox" checked={createForm.phone_orders_enabled} onChange={e => setCreateForm(v => ({ ...v, phone_orders_enabled: e.target.checked }))}/> الطلب عبر الهاتف</label>
      </div>
      <label className="restaurant-notes-label">ملاحظات الإدارة<textarea rows={2} value={createForm.management_notes} onChange={e => setCreateForm(v => ({ ...v, management_notes: e.target.value }))}/></label>
      <button disabled={busy}>{busy ? 'جارٍ التسجيل...' : 'تسجيل المطعم'}</button>
    </form>}

<details className="restaurant-admin-disclosure restaurant-pending-disclosure" open={pending.length > 0}><summary className="restaurant-admin-disclosure-summary"><strong>طلبات انضمام المطاعم</strong><span className="pill">{pending.length} بانتظار المراجعة</span></summary>    <section className="restaurant-admin-section">
      <p className="muted">يجب مراجعة كل طلب قبل تفعيله.</p>
      {!pending.length ? <p className="empty">لا توجد طلبات مطاعم معلقة حالياً.</p> : <div className="restaurant-application-grid">{pending.map(row => <article className="restaurant-application-card" key={row.id}>
        <div className="card-top"><strong>{row.name}</strong><span className="pill warning">معلق</span></div>
        <p>{row.phone} · {row.city}</p><p>{row.address_line}</p><small>الرابط: /r/{row.slug} · مقدم الطلب: {row.members.find(member => member.access_level === 'owner')?.full_name ?? 'حساب غير متاح'}</small>
        <div className="product-actions"><button disabled={busy} onClick={() => void reviewApplication(row.id, 'approved')}>قبول وتفعيل</button><button className="secondary" disabled={busy} onClick={() => void reviewApplication(row.id, 'rejected')}>رفض الطلب</button></div>
      </article>)}</div>}
    </section></details>

    <div className="restaurant-admin-layout">
      <aside className="restaurant-admin-sidebar">
        <label className="restaurant-search">بحث عن مطعم<input value={search} onChange={e => setSearch(e.target.value)} placeholder="الاسم أو الهاتف أو المدينة"/></label>
        <div className="restaurant-admin-list">{visible.map(row => <button className={selectedId === row.id ? 'selected' : ''} key={row.id} onClick={() => setSelectedId(row.id)}>
          <strong>{row.name}</strong><span>{row.city} · {statusNames[row.status]}</span><small>{row.phone}</small>
        </button>)}{!visible.length && <p className="empty">لا توجد نتائج.</p>}</div>
      </aside>

      {!selected ? <div className="empty">اختر مطعماً من القائمة لعرض بياناته وإدارته.</div> : <div className="restaurant-admin-detail">
        <div className="restaurant-detail-title"><div><p className="eyebrow">ملف المطعم</p><h3>{selected.name}</h3><span className={`pill ${selected.status === 'active' ? 'active' : selected.status === 'pending' ? 'warning' : ''}`}>{statusNames[selected.status]}</span></div><small>معرّف داخلي: {selected.id}</small></div>

        <section className="application-card restaurant-admin-logo-card">
          <div className="restaurant-admin-logo-preview">{selectedLogoUrl ? <img src={selectedLogoUrl} alt={`شعار ${selected.name}`} /> : <span>{selected.name.slice(0, 1)}</span>}<div><h4>شعار المطعم</h4><p className="muted">يظهر الشعار للعملاء في بطاقات المطاعم. يقبل JPG وPNG وWebP حتى 5 ميغابايت.</p></div></div>
          <label className="restaurant-logo-upload">{busy ? 'جارٍ الرفع...' : 'رفع / تغيير شعار المطعم'}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ''; void uploadSelectedLogo(file); }}/></label>
        </section>

        <form className="application-card" onSubmit={saveProfile}>
          <h4>البيانات الأساسية والموقع وقنوات العمل</h4>
          <div className="form-grid">
            <label>اسم المطعم<input required value={form.name} onChange={e => setForm(v => ({ ...v, name: e.target.value }))}/></label>
            <label>معرّف الرابط<input required dir="ltr" value={form.slug} onChange={e => setForm(v => ({ ...v, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') }))}/></label>
            <label>رقم الهاتف<input required dir="ltr" value={form.phone} onChange={e => setForm(v => ({ ...v, phone: normalizeDigits(e.target.value) }))}/></label>
            <label>المدينة<input required value={form.city} onChange={e => setForm(v => ({ ...v, city: e.target.value }))}/></label>
            <label className="wide">العنوان التفصيلي<input required value={form.address_line} onChange={e => setForm(v => ({ ...v, address_line: e.target.value }))}/></label>
            <label className="wide">وصف المطعم<textarea rows={2} value={form.description} onChange={e => setForm(v => ({ ...v, description: e.target.value }))}/></label>
            <label>خط العرض<input dir="ltr" inputMode="decimal" value={form.latitude} onChange={e => setForm(v => ({ ...v, latitude: e.target.value }))}/></label>
            <label>خط الطول<input dir="ltr" inputMode="decimal" value={form.longitude} onChange={e => setForm(v => ({ ...v, longitude: e.target.value }))}/></label>
            <label>الحد الأدنى للطلب (ل.س)<input required type="number" min="0" step="1" value={form.minimum_order_syp} onChange={e => setForm(v => ({ ...v, minimum_order_syp: e.target.value }))}/></label>
            <label>زمن التحضير (دقيقة)<input required type="number" min="0" max="600" step="1" value={form.estimated_prep_minutes} onChange={e => setForm(v => ({ ...v, estimated_prep_minutes: e.target.value }))}/></label>
          </div>
          <div className="restaurant-channel-grid">
            <label><input type="checkbox" checked={form.restaurant_portal_enabled} onChange={e => setForm(v => ({ ...v, restaurant_portal_enabled: e.target.checked }))}/> بوابة حساب المطعم</label>
            <label><input type="checkbox" checked={form.online_orders_enabled} onChange={e => setForm(v => ({ ...v, online_orders_enabled: e.target.checked }))}/> طلب إلكتروني</label>
            <label><input type="checkbox" checked={form.whatsapp_orders_enabled} onChange={e => setForm(v => ({ ...v, whatsapp_orders_enabled: e.target.checked }))}/> واتساب</label>
            <label><input type="checkbox" checked={form.phone_orders_enabled} onChange={e => setForm(v => ({ ...v, phone_orders_enabled: e.target.checked }))}/> هاتف</label>
          </div>
          <label className="restaurant-notes-label">ملاحظات الإدارة<textarea rows={2} value={form.management_notes} onChange={e => setForm(v => ({ ...v, management_notes: e.target.value }))}/></label>
          <button disabled={busy}>حفظ بيانات المطعم</button>
        </form>

<details className="restaurant-admin-disclosure"><summary className="restaurant-admin-disclosure-summary"><strong>حالة المطعم</strong><small>{statusNames[selected.status]}</small></summary>        <section className="application-card">
          <h4>حالة المطعم</h4>
          <p className="muted">المطاعم المعلقة والمرفوضة تُراجع عبر طلب الانضمام. لا يتم حذف المطعم أو سجلاته عند إيقافه.</p>
          <label className="restaurant-notes-label">سبب التفعيل أو الإيقاف أو التعليق<input value={statusReason} onChange={e => setStatusReason(e.target.value)} placeholder="سبب إلزامي يسجل في سجل الإدارة"/></label>
          <div className="product-actions">
            {selected.status !== 'active' && selected.status !== 'pending' && selected.status !== 'rejected' && <button disabled={busy} onClick={() => void changeStatus('active')}>إعادة التفعيل / الفتح</button>}
            {selected.status === 'active' && <button className="secondary" disabled={busy} onClick={() => void changeStatus('paused')}>إيقاف مؤقت</button>}
            {selected.status !== 'suspended' && selected.status !== 'pending' && selected.status !== 'rejected' && <button className="secondary" disabled={busy} onClick={() => void changeStatus('suspended')}>إيقاف المطعم</button>}
          </div>
        </section></details>

<details className="restaurant-admin-disclosure"><summary className="restaurant-admin-disclosure-summary"><strong>عمولة المطعم</strong><small>{selected.commission_is_custom ? "مخصصة" : "افتراضية"}</small></summary>        <section className="application-card">
          <div className="card-top"><div><h4>عمولة المطعم</h4><small>العمولة الافتراضية للشركة: {(defaultCommission / 100).toFixed(2)}%</small></div><span className="pill">{selected.commission_is_custom ? 'مخصصة' : 'افتراضية'}</span></div>
          <label className="commission-editor">نسبة العمولة %<input type="number" min="0" max="100" step="0.01" value={commissionDraft} disabled={!useCustomCommission} onChange={e => setCommissionDraft(e.target.value)}/></label>
          <label className="restaurant-inline-check"><input type="checkbox" checked={useCustomCommission} onChange={e => { setUseCustomCommission(e.target.checked); if (!e.target.checked) setCommissionDraft((defaultCommission / 100).toString()); }}/> استخدام عمولة مخصصة لهذا المطعم</label>
          <button disabled={busy} onClick={() => void saveCommission()}>حفظ إعداد العمولة</button>
        </section></details>

<details className="restaurant-admin-disclosure"><summary className="restaurant-admin-disclosure-summary"><strong>ساعات العمل الأسبوعية</strong></summary>        <section className="application-card">
          <div className="card-top"><h4>ساعات العمل الأسبوعية</h4><small>الأيام من الأحد إلى السبت</small></div>
          <div className="restaurant-hours-grid">{hours.map(day => <div className="restaurant-hour-row" key={day.weekday}>
            <strong>{weekdayNames[day.weekday]}</strong>
            <label className="restaurant-inline-check"><input type="checkbox" checked={day.is_closed} onChange={e => setHours(rows => rows.map(row => row.weekday === day.weekday ? { ...row, is_closed: e.target.checked } : row))}/> مغلق</label>
            <label>يفتح<input type="time" disabled={day.is_closed} value={day.opens_at} onChange={e => setHours(rows => rows.map(row => row.weekday === day.weekday ? { ...row, opens_at: e.target.value } : row))}/></label>
            <label>يغلق<input type="time" disabled={day.is_closed} value={day.closes_at} onChange={e => setHours(rows => rows.map(row => row.weekday === day.weekday ? { ...row, closes_at: e.target.value } : row))}/></label>
          </div>)}</div>
          <button disabled={busy} onClick={() => void saveHours()}>حفظ ساعات العمل</button>
        </section></details>

<details className="restaurant-admin-disclosure"><summary className="restaurant-admin-disclosure-summary"><strong>حسابات المالك والموظفين والصلاحيات</strong><small>{selected.members.length} حساب</small></summary>        <section className="application-card">
          <h4>حسابات المالك والموظفين والصلاحيات</h4>
          <p className="muted">أدخل UUID المستخدم أو رقم هاتفه أو بريده الإلكتروني. يجب أن يكون الحساب موجوداً ومفعلاً مسبقاً في النظام؛ لا يتم إنشاء حساب Auth جديد من هذه الشاشة.</p>
          <form className="restaurant-member-add" onSubmit={addMember}>
            <label>هوية الحساب<input dir="ltr" value={identity} onChange={e => setIdentity(e.target.value)} placeholder="+963... أو email أو UUID"/></label>
            <label>الصلاحية<select value={memberLevel} onChange={e => setMemberLevel(e.target.value as RestaurantMember['access_level'])}><option value="owner">مالك المطعم</option><option value="manager">مدير</option><option value="staff">موظف</option></select></label>
            <button disabled={busy}>ربط الحساب</button>
          </form>
          {!selected.members.length ? <p className="empty">لا توجد حسابات مطعم مرتبطة. يمكن أن يعمل المطعم عبر الإدارة أو الهاتف أو واتساب فقط.</p> : <div className="table-wrap"><table className="revenue-table restaurant-members-table"><thead><tr><th>الحساب</th><th>الهاتف / البريد</th><th>الصلاحية</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>
            {selected.members.map(member => <tr key={member.user_id}><td>{member.full_name}<small dir="ltr">{member.user_id}</small></td><td>{member.phone ?? '—'}<small>{member.email ?? '—'}</small></td><td><select value={member.access_level} onChange={e => void saveMember(member.user_id, e.target.value as RestaurantMember['access_level'])}><option value="owner">مالك المطعم</option><option value="manager">مدير</option><option value="staff">موظف</option></select></td><td>{member.is_active ? 'نشط' : 'حساب موقوف'}</td><td><button className="secondary" disabled={busy || !member.is_active} onClick={() => void removeMember(member)}>إلغاء الربط</button></td></tr>)}
          </tbody></table></div>}
        </section></details>

<details className="restaurant-admin-disclosure"><summary className="restaurant-admin-disclosure-summary"><strong>رمز QR الثابت للمطعم</strong><small>{selected.qr?.public_code ? "متاح" : "غير متاح"}</small></summary>        <section className="application-card restaurant-qr-card">
          <div className="card-top"><div><h4>رمز QR الثابت للمطعم</h4><p className="muted">الرمز مرتبط بمعرّف عشوائي مستقل عن الاسم والرابط، لذلك يبقى ثابتاً عند تغييرهما.</p></div><span className="pill">{selected.qr?.public_code ? 'موجود' : 'غير متاح'}</span></div>
          <div className="restaurant-qr-campaign-controls">
            <label>مصدر QR <input value={qrCampaignSource} maxLength={50} onChange={event => setQrCampaignSource(event.target.value)} /></label>
            <label>اسم الحملة <input value={qrCampaignName} maxLength={80} onChange={event => setQrCampaignName(event.target.value)} placeholder="اختياري مثل offer_december" /></label>
            <small>يمكن تنزيل أو طباعة نسخة مخصصة لكل حملة مع بقاء رمز المطعم الثابت نفسه. استخدم أحرفاً وأرقاماً إنجليزية وشرطة أو شرطة سفلية.</small>
          </div>
          <div className="restaurant-qr-content">
            {qrImage ? <img className="restaurant-qr-image" src={qrImage} alt={`QR ${selected.name}`}/> : <div className="restaurant-qr-placeholder">{customerBaseUrl ? 'جارٍ تجهيز QR...' : 'اضبط VITE_CUSTOMER_APP_URL لعنوان موقع العملاء حتى يصبح QR صالحاً للطباعة'}</div>}
            <div className="restaurant-qr-stats">
              <article><small>إجمالي مرات المسح</small><strong>{Number(selected.qr?.scan_count ?? 0).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
              <article><small>المسح خلال آخر 7 أيام</small><strong>{Number(selected.qr?.scans_last_7_days ?? 0).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
              <article><small>آخر مسح</small><strong>{selected.qr?.last_scanned_at ? new Date(selected.qr.last_scanned_at).toLocaleString('ar-SY-u-nu-latn') : 'لم يُمسح بعد'}</strong></article>
            </div>
          </div>
          {selected.qr?.public_code && <p className="muted" dir="ltr">QR ID: {selected.qr.public_code}</p>}
          {qrTarget && <p className="restaurant-qr-url" dir="ltr">{qrTarget}</p>}
          <div className="product-actions"><button disabled={!qrImage} onClick={downloadQr}>تنزيل QR PNG</button><button className="secondary" disabled={!qrImage} onClick={printQr}>طباعة QR</button><button className="secondary" disabled={loading} onClick={() => void load()}>تحديث إحصاءات المسح</button></div>
          <small className="muted">لا يتم حفظ عنوان IP الخام. تُسجل عملية المسح ووقتها ومصدر اختياري فقط. يلزم إعداد عنوان موقع العملاء في متغير البيئة.</small>
        </section></details>
      </div>}
    </div>
  </div>;
}
