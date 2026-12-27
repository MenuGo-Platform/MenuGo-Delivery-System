import { normalizeDigits } from '@delivery/shared';
import { useCallback, useEffect, useState } from 'react';
import { formatSyp } from '@delivery/shared';
import { supabase } from './lib/supabase';
import { useAppFeedback } from '@delivery/ui';

type CustomerRow = {
  customer_id: string;
  full_name: string;
  phone: string | null;
  phone_confirmed_at: string | null;
  email: string | null;
  email_confirmed_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  orders_count: number;
  last_order_at: string | null;
  addresses_count: number;
};
type CustomerAddress = {
  id: string;
  label: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  address_line: string;
  building: string | null;
  floor: string | null;
  apartment: string | null;
  delivery_notes: string | null;
  latitude: number | null;
  longitude: number | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
};
type CustomerOrderItem = {
  id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price_syp: number;
  line_total_syp: number;
  selected_options: Array<{ id?: string; name?: string; price_syp?: number }>;
};
type CustomerOrder = {
  id: string;
  order_number: number;
  status: string;
  order_channel: string;
  fulfillment_type: string;
  payment_method: string;
  payment_status: string;
  currency_code: string;
  subtotal_syp: number;
  discount_syp: number;
  delivery_fee_syp: number;
  service_fee_syp: number;
  total_syp: number;
  restaurant_name: string | null;
  placed_at: string;
  delivered_at: string | null;
  cancelled_at: string | null;
  delivery_address_snapshot: Record<string, unknown> | null;
  assigned_driver: { name: string | null; phone: string | null; assignment_status: string; assigned_at: string | null; completed_at: string | null } | null;
  items: CustomerOrderItem[];
  status_history: Array<{ old_status: string | null; new_status: string; note: string | null; created_at: string }>;
};
type CustomerDetail = {
  customer: { id: string; full_name: string; phone: string | null; phone_confirmed_at: string | null; email: string | null; email_confirmed_at: string | null; is_active: boolean; created_at: string; updated_at: string; default_address_id: string | null };
  addresses: CustomerAddress[];
  orders: CustomerOrder[];
};
type AddressDraft = {
  label: string; recipient_name: string; recipient_phone: string; address_line: string;
  building: string; floor: string; apartment: string; delivery_notes: string;
  latitude: string; longitude: string; is_default: boolean; reason: string;
};

const ORDER_STATUS: Record<string, string> = {
  placed: 'تم تسجيل الطلب', confirmed: 'قبله المطعم', preparing: 'قيد التحضير', ready: 'جاهز',
  assigned: 'تم تعيين سائق', picked_up: 'استلمه السائق', on_the_way: 'في الطريق',
  delivered: 'تم التسليم', cancelled: 'ملغى', failed: 'تعذر إكماله',
};
const CHANNEL_LABEL: Record<string, string> = { platform: 'الطلب الإلكتروني', whatsapp: 'واتساب', phone: 'الهاتف', direct: 'الدليفري المباشر' };

function addressDraft(address: CustomerAddress): AddressDraft {
  return {
    label: address.label || '', recipient_name: address.recipient_name || '', recipient_phone: address.recipient_phone || '',
    address_line: address.address_line || '', building: address.building || '', floor: address.floor || '',
    apartment: address.apartment || '', delivery_notes: address.delivery_notes || '',
    latitude: address.latitude == null ? '' : String(address.latitude),
    longitude: address.longitude == null ? '' : String(address.longitude),
    is_default: address.is_default, reason: '',
  };
}

function emptyAddressDraft(): AddressDraft {
  return {
    label: '', recipient_name: '', recipient_phone: '', address_line: '',
    building: '', floor: '', apartment: '', delivery_notes: '',
    latitude: '', longitude: '', is_default: false, reason: '',
  };
}

export default function CustomerManagement() {
  const { confirm: requestConfirm } = useAppFeedback();
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [fullName, setFullName] = useState('');
  const [accountActive, setAccountActive] = useState(true);
  const [profileReason, setProfileReason] = useState('');
  const [addressDrafts, setAddressDrafts] = useState<Record<string, AddressDraft>>({});
  const [archivingReason, setArchivingReason] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const loadCustomers = useCallback(async (reset = false) => {
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة.'); return; }
    setLoading(true); setMessage('');
    const nextOffset = reset ? 0 : offset;
    const { data, error } = await supabase.rpc('admin_list_customers', {
      p_search: search.trim() || undefined, p_limit: 100, p_offset: nextOffset,
    });
    setLoading(false);
    if (error) { setMessage(`تعذر تحميل العملاء: ${error.message}`); return; }
    const rows = (data ?? []) as CustomerRow[];
    setCustomers(current => reset ? rows : [...current, ...rows]);
    setOffset(nextOffset + rows.length);
    setHasMore(rows.length === 100);
    if (selectedId && !rows.some(row => row.customer_id === selectedId) && reset) {
      setSelectedId(''); setDetail(null);
    }
  }, [offset, search, selectedId]);

  const loadCustomerDetail = useCallback(async (customerId: string) => {
    if (!supabase) return;
    setSelectedId(customerId); setDetailLoading(true); setMessage('');
    const { data, error } = await supabase.rpc('admin_get_customer_details', { p_customer_id: customerId });
    setDetailLoading(false);
    if (error || !data) { setMessage(`تعذر تحميل ملف العميل: ${error?.message ?? 'لا توجد بيانات'}`); setDetail(null); return; }
    const value = data as CustomerDetail;
    setDetail(value);
    setFullName(value.customer.full_name || '');
    setAccountActive(Boolean(value.customer.is_active));
    setProfileReason('');
    setAddressDrafts(Object.fromEntries(value.addresses.map(address => [address.id, addressDraft(address)])));
    setArchivingReason({});
  }, []);

  useEffect(() => { void loadCustomers(true); }, []);

  async function saveProfile() {
    if (!supabase || !detail) return;
    if (fullName.trim().length < 2 || profileReason.trim().length < 3) {
      setMessage('أدخل اسم العميل وسبب التعديل (3 أحرف على الأقل).'); return;
    }
    setSaving(true); setMessage('');
    const { error } = await supabase.rpc('admin_update_customer_profile', {
      p_customer_id: detail.customer.id, p_full_name: fullName.trim(),
      p_is_active: accountActive, p_reason: profileReason.trim(),
    });
    setSaving(false);
    if (error) { setMessage(`تعذر حفظ الحساب: ${error.message}`); return; }
    setMessage('تم تحديث بيانات الحساب وتسجيل العملية في سجل التدقيق.');
    setProfileReason('');
    await Promise.all([loadCustomerDetail(detail.customer.id), loadCustomers(true)]);
  }

  async function saveAddress(addressId: string) {
    if (!supabase || !detail) return;
    const draft = addressDrafts[addressId];
    if (!draft) return;
    const latitude = Number(draft.latitude); const longitude = Number(draft.longitude);
    if (!draft.address_line.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)
      || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || draft.reason.trim().length < 3) {
      setMessage('راجع العنوان والإحداثيات وسبب التعديل قبل الحفظ.'); return;
    }
    setSaving(true); setMessage('');
    const { error } = await supabase.rpc('admin_update_customer_address', {
      p_customer_id: detail.customer.id, p_address_id: addressId,
      p_label: draft.label, p_recipient_name: draft.recipient_name, p_recipient_phone: draft.recipient_phone,
      p_address_line: draft.address_line, p_building: draft.building, p_floor: draft.floor,
      p_apartment: draft.apartment, p_delivery_notes: draft.delivery_notes,
      p_latitude: latitude, p_longitude: longitude, p_is_default: draft.is_default,
      p_reason: draft.reason.trim(),
    });
    setSaving(false);
    if (error) { setMessage(`تعذر حفظ العنوان: ${error.message}`); return; }
    setMessage('تم حفظ العنوان وتسجيل التغيير.');
    await loadCustomerDetail(detail.customer.id);
  }

  async function archiveAddress(addressId: string) {
    if (!supabase || !detail) return;
    const reason = (archivingReason[addressId] ?? '').trim();
    if (reason.length < 3) { setMessage('أدخل سبب أرشفة العنوان.'); return; }
    if (!(await requestConfirm({ title: 'أرشفة عنوان العميل', message: 'سيتم إخفاء العنوان من العناوين الحالية مع الاحتفاظ به مرتبطاً بالطلبات القديمة. هل تريد المتابعة؟', confirmLabel: 'أرشفة العنوان', danger: true }))) return;
    setSaving(true); setMessage('');
    const { error } = await supabase.rpc('admin_archive_customer_address', {
      p_customer_id: detail.customer.id, p_address_id: addressId, p_reason: reason,
    });
    setSaving(false);
    if (error) { setMessage(`تعذر أرشفة العنوان: ${error.message}`); return; }
    setMessage('تمت أرشفة العنوان مع الاحتفاظ بالسجلات التاريخية.');
    await Promise.all([loadCustomerDetail(detail.customer.id), loadCustomers(true)]);
  }

  function updateAddressDraft(addressId: string, patch: Partial<AddressDraft>) {
    setAddressDrafts(current => ({
      ...current,
      [addressId]: { ...emptyAddressDraft(), ...current[addressId], ...patch },
    }));
  }

  return <section className="panel customer-management-panel">
    <div className="section-heading customer-management-heading">
      <div><p className="eyebrow">إدارة حسابات العملاء</p><h2>العملاء والعناوين وسجل الطلبات</h2>
        <p className="muted">عرض التفاصيل الحساسة وتعديل الحسابات والعناوين متاح للمالك والمدير فقط. رقم الهاتف والبريد للعرض، ولا يتم تغييرهما من هذه الشاشة.</p>
      </div>
      <button className="secondary" disabled={loading} onClick={() => void loadCustomers(true)}>{loading ? 'جارٍ التحديث...' : 'تحديث قائمة العملاء'}</button>
    </div>

    {message && <p className="notice" role="status">{message}</p>}
    <div className="customer-directory-layout">
      <aside className="customer-directory">
        <form className="customer-search" onSubmit={event => { event.preventDefault(); setOffset(0); void loadCustomers(true); }}>
          <label htmlFor="customer-search-input">بحث بالاسم أو الهاتف أو البريد أو معرّف الحساب</label>
          <input id="customer-search-input" value={search} onChange={event => setSearch(event.target.value)} placeholder="ابحث عن عميل..." />
          <button type="submit" disabled={loading}>بحث</button>
        </form>
        <div className="customer-list-heading"><strong>حسابات العملاء</strong><small>{customers.length} حساب معروض</small></div>
        {customers.length === 0 && !loading && <p className="empty-state">لا توجد حسابات مطابقة للبحث.</p>}
        {customers.map(customer => <button type="button" key={customer.customer_id}
          className={`customer-list-item ${selectedId === customer.customer_id ? 'selected' : ''}`}
          onClick={() => void loadCustomerDetail(customer.customer_id)}>
          <span className="customer-list-main"><strong>{customer.full_name || 'عميل دون اسم'}</strong><small>{customer.phone || 'لا يوجد هاتف محفوظ'}</small>
            <small>{customer.phone ? (customer.phone_confirmed_at ? 'الهاتف مؤكد في Auth' : 'الهاتف غير مؤكد في Auth') : 'لا يوجد هاتف محفوظ'}</small>
            <small>{customer.email || 'لا يوجد بريد إلكتروني'}</small></span>
          <span className={`pill ${customer.is_active ? 'active' : 'inactive'}`}>{customer.is_active ? 'نشط' : 'موقوف'}</span>
          <small className="customer-list-meta">{Number(customer.orders_count).toLocaleString('ar-SY-u-nu-latn')} طلب · {Number(customer.addresses_count).toLocaleString('ar-SY-u-nu-latn')} عنوان</small>
        </button>)}
        {hasMore && <button className="secondary customer-load-more" disabled={loading} onClick={() => void loadCustomers(false)}>تحميل المزيد</button>}
      </aside>

      <div className="customer-detail-pane">
        {!selectedId && <div className="empty-state customer-select-empty">اختر حساب عميل لعرض بياناته وعناوينه وسجل طلباته.</div>}
        {detailLoading && <p className="empty-state">جارٍ تحميل ملف العميل...</p>}
        {detail && !detailLoading && <>
          <section className="customer-detail-card">
            <div className="customer-detail-title"><div><p className="eyebrow">ملف العميل</p><h3>{detail.customer.full_name || 'عميل دون اسم'}</h3></div>
              <span className={`pill ${detail.customer.is_active ? 'active' : 'inactive'}`}>{detail.customer.is_active ? 'الحساب نشط' : 'الحساب موقوف'}</span>
            </div>
            <div className="customer-contact-grid">
              <div><small>رقم الهاتف</small><strong dir="ltr">{detail.customer.phone || 'غير مسجل'}</strong><em>{detail.customer.phone ? (detail.customer.phone_confirmed_at ? `حالة Auth: مؤكد منذ ${new Date(detail.customer.phone_confirmed_at).toLocaleString('ar-SY-u-nu-latn')}` : 'حالة Auth: غير مؤكد؛ لا يُعد إدخال الرقم وحده توثيقاً') : 'لا يوجد رقم هاتف في ملف الحساب'}</em></div>
              <div><small>البريد الإلكتروني</small><strong dir="ltr">{detail.customer.email || 'غير مسجل'}</strong><em>{detail.customer.email ? (detail.customer.email_confirmed_at ? 'تم تأكيد البريد' : 'البريد غير مؤكد') : 'لا يوجد بريد محفوظ في Auth'}</em></div>
              <div><small>تاريخ إنشاء الحساب</small><strong>{new Date(detail.customer.created_at).toLocaleString('ar-SY-u-nu-latn')}</strong></div>
              <div><small>آخر تحديث</small><strong>{new Date(detail.customer.updated_at).toLocaleString('ar-SY-u-nu-latn')}</strong></div>
            </div>
            <div className="customer-edit-form">
              <label>اسم العميل<input value={fullName} onChange={event => setFullName(event.target.value)} maxLength={150} /></label>
              <label className="customer-active-toggle"><input type="checkbox" checked={accountActive} onChange={event => setAccountActive(event.target.checked)} /> الحساب نشط</label>
              <label className="wide">سبب التعديل أو تغيير حالة الحساب<textarea value={profileReason} onChange={event => setProfileReason(event.target.value)} rows={2} maxLength={1000} placeholder="سبب إلزامي لتوثيق التعديل" /></label>
              <button disabled={saving} onClick={() => void saveProfile()}>حفظ بيانات الحساب</button>
            </div>
            <p className="customer-privacy-note">يعرض النظام حالة تأكيد الهاتف والبريد كما هي في Supabase Auth. وجود رقم في الملف وحده لا يعني أنه مؤكد. لا يمكن تعديل الهاتف أو البريد من هذه الشاشة، ولا يتحول رقم قديم إلى مؤكد لمجرد تغيير إعداد SMS.</p>
          </section>

          <section className="customer-detail-card">
            <div className="section-heading"><div><h3>عناوين العميل ({detail.addresses.length})</h3><p className="muted">تظهر العناوين النشطة فقط. أرشفة عنوان لا تحذف نسخة العنوان المحفوظة في الطلبات السابقة.</p></div></div>
            {detail.addresses.length === 0 && <p className="empty-state">لا توجد عناوين نشطة لهذا العميل.</p>}
            <div className="customer-address-list">
              {detail.addresses.map(address => {
                const draft = addressDrafts[address.id] ?? addressDraft(address);
                const mapUrl = address.latitude != null && address.longitude != null
                  ? `https://www.openstreetmap.org/?mlat=${address.latitude}&mlon=${address.longitude}#map=17/${address.latitude}/${address.longitude}` : '';
                return <article className="customer-address-card" key={address.id}>
                  <div className="customer-address-title"><strong>{address.label || 'عنوان محفوظ'}</strong>{address.is_default && <span className="pill active">العنوان الافتراضي</span>}</div>
                  <div className="customer-address-edit-grid">
                    <label>اسم العنوان<input value={draft.label} onChange={event => updateAddressDraft(address.id,{label:event.target.value})}/></label>
                    <label>اسم المستلم<input value={draft.recipient_name} onChange={event => updateAddressDraft(address.id,{recipient_name:event.target.value})}/></label>
                    <label>هاتف المستلم<input dir="ltr" value={draft.recipient_phone} onChange={event => updateAddressDraft(address.id,{recipient_phone:normalizeDigits(event.target.value)})}/></label>
                    <label className="wide">العنوان التفصيلي<input value={draft.address_line} onChange={event => updateAddressDraft(address.id,{address_line:event.target.value})}/></label>
                    <label>البناء<input value={draft.building} onChange={event => updateAddressDraft(address.id,{building:event.target.value})}/></label>
                    <label>الطابق<input value={draft.floor} onChange={event => updateAddressDraft(address.id,{floor:event.target.value})}/></label>
                    <label>الشقة<input value={draft.apartment} onChange={event => updateAddressDraft(address.id,{apartment:event.target.value})}/></label>
                    <label>خط العرض<input dir="ltr" value={draft.latitude} onChange={event => updateAddressDraft(address.id,{latitude:event.target.value})}/></label>
                    <label>خط الطول<input dir="ltr" value={draft.longitude} onChange={event => updateAddressDraft(address.id,{longitude:event.target.value})}/></label>
                    <label className="wide">ملاحظات الوصول<textarea rows={2} value={draft.delivery_notes} onChange={event => updateAddressDraft(address.id,{delivery_notes:event.target.value})}/></label>
                  </div>
                  <div className="customer-address-actions">
                    <label className="customer-active-toggle"><input type="checkbox" checked={draft.is_default} onChange={event => updateAddressDraft(address.id,{is_default:event.target.checked})}/> جعله العنوان الافتراضي</label>
                    {mapUrl ? <a href={mapUrl} target="_blank" rel="noreferrer">فتح الموقع على الخريطة ↗</a> : <span className="muted">لا توجد إحداثيات محفوظة</span>}
                  </div>
                  <label className="wide">سبب تعديل العنوان<input value={draft.reason} onChange={event => updateAddressDraft(address.id,{reason:event.target.value})} placeholder="سبب إلزامي للتوثيق" maxLength={1000}/></label>
                  <div className="customer-address-actions"><button disabled={saving} onClick={() => void saveAddress(address.id)}>حفظ العنوان</button></div>
                  <div className="customer-archive-row"><label>سبب أرشفة العنوان<input value={archivingReason[address.id] ?? ''} onChange={event => setArchivingReason(current => ({...current,[address.id]:event.target.value}))} placeholder="سبب الإخفاء عن العناوين الحالية" maxLength={1000}/></label>
                    <button className="danger-button" disabled={saving} onClick={() => void archiveAddress(address.id)}>أرشفة العنوان</button></div>
                </article>;
              })}
            </div>
          </section>

          <section className="customer-detail-card">
            <div className="section-heading"><div><h3>سجل الطلبات ({detail.orders.length})</h3><p className="muted">آخر 50 طلباً، مع تفاصيل المنتجات وحالات الطلب وبيانات المطعم وعنوان الطلب التاريخي.</p></div></div>
            {detail.orders.length === 0 && <p className="empty-state">لم يسجل هذا العميل أي طلب بعد.</p>}
            <div className="customer-order-history-list">
              {detail.orders.map(order => <details className="customer-admin-order" key={order.id}>
                <summary><span><strong>الطلب #{order.order_number}</strong><small>{order.restaurant_name || 'خدمة دليفري مباشر'} · {new Date(order.placed_at).toLocaleString('ar-SY-u-nu-latn')}</small></span>
                  <span className="customer-order-summary-meta"><b>{formatSyp(Number(order.total_syp))} ل.س</b><small>{ORDER_STATUS[order.status] ?? order.status}</small></span></summary>
                <div className="customer-order-detail-body">
                  <p>القناة: {CHANNEL_LABEL[order.order_channel] ?? order.order_channel} · {order.fulfillment_type === 'pickup' ? 'استلام ذاتي' : 'مع التوصيل'} · الدفع: {order.payment_status}</p>
                  {order.assigned_driver && <p>السائق المرتبط بالطلب: {order.assigned_driver.name || 'اسم غير متاح'}{order.assigned_driver.phone ? ` · ${order.assigned_driver.phone}` : ''} · حالة الإسناد: {order.assigned_driver.assignment_status === 'completed' ? 'مكتمل' : 'مقبول'}</p>}
                  <p>المنتجات: {formatSyp(Number(order.subtotal_syp))} · التوصيل: {formatSyp(Number(order.delivery_fee_syp))} · الخدمة: {formatSyp(Number(order.service_fee_syp))} · الخصم: {formatSyp(Number(order.discount_syp))}</p>
                  {order.delivery_address_snapshot && <p>العنوان المسجل للطلب: {Object.values(order.delivery_address_snapshot).filter(value => typeof value === 'string' && value.trim()).join('، ') || 'العنوان محفوظ ضمن نسخة الطلب'}</p>}
                  <ul>{order.items.map(item => <li key={item.id}>{item.product_name} × {item.quantity} — {formatSyp(Number(item.line_total_syp))} ل.س{item.selected_options?.length ? ` · ${item.selected_options.map(option => option.name).filter(Boolean).join('، ')}` : ''}</li>)}</ul>
                  <div className="customer-status-history">{order.status_history.map((history,index) => <p key={`${order.id}-${index}`}><strong>{ORDER_STATUS[history.new_status] ?? history.new_status}</strong><small>{new Date(history.created_at).toLocaleString('ar-SY-u-nu-latn')}{history.note ? ` · ${history.note}` : ''}</small></p>)}</div>
                </div>
              </details>)}
            </div>
          </section>
        </>}
      </div>
    </div>
  </section>;
}
