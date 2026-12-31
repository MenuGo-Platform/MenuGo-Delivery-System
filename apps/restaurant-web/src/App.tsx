import { FormEvent, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { APP_NAME, formatSyp, parseSypAmount, normalizeDigits } from '@delivery/shared';
import { supabase } from './lib/supabase';
import MapPicker from './components/MapPicker';
import NotificationPreferences from './NotificationPreferences';
import { useAppFeedback } from '@delivery/ui';

type RestaurantLink = {
  restaurant_id: string; access_level: 'owner' | 'manager' | 'staff';
  restaurants: { id: string; name: string; slug: string; description: string | null; phone: string | null; address_line: string; city: string; status: string; minimum_order_minor: number; estimated_prep_minutes: number; restaurant_portal_enabled: boolean; logo_path: string | null } | null;
};
type Category = { id: string; restaurant_id: string; name: string; sort_order: number; is_active: boolean };
type Product = { id: string; restaurant_id: string; category_id: string | null; name: string; description: string | null; image_path: string | null; price_minor: number; is_available: boolean; sort_order: number };
type ProductOption = { id: string; product_id: string; name: string; option_type: 'single' | 'multiple'; is_required: boolean; min_selections: number; max_selections: number };
type OptionValue = { id: string; option_id: string; name: string; price_delta_minor: number; is_available: boolean };
type RestaurantOrder = { id: string; order_number: number; fulfillment_type: 'delivery' | 'pickup'; order_channel?: 'platform' | 'whatsapp'; whatsapp_status?: string | null; status: string; created_at: string; subtotal_minor: number; delivery_fee_minor: number; service_fee_minor: number; total_minor: number; restaurant_notes: string | null; driver_notes: string | null; general_order_notes?: string | null };
type RestaurantOrderItem = { id: string; order_id: string; product_name_snapshot: string; quantity: number; line_total_minor: number };
type RestaurantNotification = { id: string; title: string; body: string; read_at: string | null; created_at: string };

const statusLabels: Record<string, string> = { pending: 'بانتظار مراجعة الإدارة', active: 'معتمد ونشط', paused: 'متوقف مؤقتاً', rejected: 'مرفوض', suspended: 'موقوف', placed: 'طلب جديد', confirmed: 'تم قبول الطلب', preparing: 'قيد التحضير', ready: 'جاهز للاستلام', assigned: 'تم تعيين سائق', picked_up: 'استلمه السائق', on_the_way: 'في الطريق', delivered: 'تم التسليم', cancelled: 'ملغي' };
const emptyProduct = { name: '', description: '', category_id: '', price: '', sort_order: '0' };

export default function App() {
  const authSmsConfigured = import.meta.env.VITE_AUTH_SMS_CONFIGURED === 'true';
  const { notify } = useAppFeedback();
  const [session, setSession] = useState<Session | null>(null);
  const [phone, setPhone] = useState(''); const [code, setCode] = useState(''); const [sent, setSent] = useState(false);
  const [links, setLinks] = useState<RestaurantLink[]>([]); const [selectedId, setSelectedId] = useState('');
  const [categories, setCategories] = useState<Category[]>([]); const [products, setProducts] = useState<Product[]>([]);
  const [options, setOptions] = useState<ProductOption[]>([]); const [values, setValues] = useState<OptionValue[]>([]);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]); const [orderItems, setOrderItems] = useState<RestaurantOrderItem[]>([]);
  const [notifications, setNotifications] = useState<RestaurantNotification[]>([]);
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [applicationLatitude, setApplicationLatitude] = useState(''); const [applicationLongitude, setApplicationLongitude] = useState('');
  const [categoryName, setCategoryName] = useState(''); const [productForm, setProductForm] = useState(emptyProduct);
  const [editingProduct, setEditingProduct] = useState<string | null>(null); const [imageFile, setImageFile] = useState<File | null>(null);
  const [optionProduct, setOptionProduct] = useState(''); const [optionForm, setOptionForm] = useState({ name: '', option_type: 'single', is_required: false, min_selections: '0', max_selections: '1' });
  const [valueForm, setValueForm] = useState({ option_id: '', name: '', price: '0' });
  const selectedRestaurant = useMemo(() => links.find(x => x.restaurant_id === selectedId)?.restaurants ?? null, [links, selectedId]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);
  useEffect(() => { if (session) void loadRestaurants(); }, [session]);

  useEffect(() => {
    if (!supabase || !session?.user.id) { setNotifications([]); return; }
    const userId = session.user.id;
    let active = true;
    const refresh = async () => {
      const { data } = await supabase!.from('notifications')
        .select('id,title,body,read_at,created_at')
        .eq('user_id', userId).eq('channel', 'in_app')
        .order('created_at', { ascending: false }).limit(12);
      if (active) setNotifications((data ?? []) as RestaurantNotification[]);
    };
    void refresh();
    const channel = supabase.channel(`restaurant-notifications-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => { void refresh(); })
      .subscribe();
    return () => { active = false; void supabase!.removeChannel(channel); };
  }, [session?.user.id]);

  async function markRestaurantNotificationRead(notificationId: string) {
    if (!supabase || !session?.user.id) return;
    const readAt = new Date().toISOString();
    const { error } = await supabase.from('notifications').update({ read_at: readAt })
      .eq('id', notificationId).eq('user_id', session.user.id).eq('channel', 'in_app');
    if (!error) setNotifications(items => items.map(item => item.id === notificationId ? { ...item, read_at: readAt } : item));
  }

  async function loadRestaurants() {
    if (!supabase) return;
    const { data, error } = await supabase.from('restaurant_users').select('restaurant_id,access_level,restaurants(id,name,slug,description,phone,address_line,city,status,minimum_order_minor,estimated_prep_minutes,restaurant_portal_enabled,logo_path)').order('created_at');
    if (error) setMessage(error.message); else {
      const rows = (data ?? []) as unknown as RestaurantLink[]; setLinks(rows);
      if (!selectedId && rows.find(x => x.restaurants?.status === 'active' && x.restaurants.restaurant_portal_enabled !== false)) setSelectedId(rows.find(x => x.restaurants?.status === 'active' && x.restaurants.restaurant_portal_enabled !== false)!.restaurant_id);
    }
  }
  async function loadMenu(restaurantId: string) {
    if (!supabase) return;
    const [c, p] = await Promise.all([
      supabase.from('categories').select('*').eq('restaurant_id', restaurantId).order('sort_order'),
      supabase.from('products').select('*').eq('restaurant_id', restaurantId).order('sort_order'),
    ]);
    if (c.error || p.error) { setMessage(c.error?.message ?? p.error?.message ?? 'تعذر تحميل القائمة'); return; }
    const categoryRows = (c.data ?? []) as Category[]; const productRows = (p.data ?? []) as Product[];
    setCategories(categoryRows); setProducts(productRows);
    const ids = productRows.map(x => x.id);
    if (!ids.length) { setOptions([]); setValues([]); return; }
    const o = await supabase.from('product_options').select('*').in('product_id', ids).order('sort_order');
    if (o.error) { setMessage(o.error.message); return; }
    const optionRows = (o.data ?? []) as ProductOption[]; setOptions(optionRows);
    if (optionRows.length) {
      const v = await supabase.from('product_option_values').select('*').in('option_id', optionRows.map(x => x.id)).order('sort_order');
      if (v.error) setMessage(v.error.message); else setValues((v.data ?? []) as OptionValue[]);
    } else setValues([]);
  }
  async function loadOrders(restaurantId: string) {
    if (!supabase) return;
    const { data, error } = await supabase.from('orders')
      .select('id,order_number,fulfillment_type,order_channel,whatsapp_status,status,created_at,subtotal_minor,delivery_fee_minor,service_fee_minor,total_minor,restaurant_notes,driver_notes,general_order_notes')
      .eq('restaurant_id', restaurantId)
      .order('created_at', { ascending: false }).limit(50);
    if (error) { setMessage(error.message); return; }
    const rows = (data ?? []) as RestaurantOrder[]; setOrders(rows);
    if (!rows.length) { setOrderItems([]); return; }
    const items = await supabase.from('order_items')
      .select('id,order_id,product_name_snapshot,quantity,line_total_minor')
      .in('order_id', rows.map(x => x.id));
    if (items.error) setMessage(items.error.message); else setOrderItems((items.data ?? []) as RestaurantOrderItem[]);
  }
  async function updateOrderStatus(orderId: string, nextStatus: 'confirmed' | 'preparing' | 'ready') {
    if (!supabase || !selectedId) return;
    setBusy(true);
    const { error } = await supabase.rpc('restaurant_update_order_status', {
      p_order_id: orderId, p_new_status: nextStatus
    });
    setBusy(false);
    if (error) { setMessage(error.message); notify(error.message, 'error'); }
    else { setMessage('تم تحديث حالة الطلب.'); notify('تم تحديث حالة الطلب.', 'success'); await loadOrders(selectedId); }
  }
  async function respondWhatsAppOrder(orderId: string, response: 'rejected' | 'unavailable') {
    if (!supabase || !selectedId) return;
    setBusy(true);
    const { error } = await supabase.rpc('restaurant_respond_whatsapp_order', {
      p_order_id: orderId, p_response: response
    });
    setBusy(false);
    if (error) setMessage(error.message);
    else { setMessage(response === 'rejected' ? 'تم رفض طلب واتساب.' : 'تم تسجيل أن المطعم غير متاح.'); await loadOrders(selectedId); }
  }
  useEffect(() => { if (selectedId) void loadMenu(selectedId); }, [selectedId]);
  useEffect(() => { if (selectedId) void loadOrders(selectedId); else { setOrders([]); setOrderItems([]); } }, [selectedId]);

  async function sendCode() {
    if (!authSmsConfigured) return setMessage('الدخول بالهاتف متوقف حتى يتم إعداد مزود SMS واختباره في Supabase Auth.');
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    if (!/^\+[1-9]\d{7,14}$/.test(phone.trim())) return setMessage('أدخل رقم الهاتف بالصيغة الدولية، مثال: +963...');
    setBusy(true); const { error } = await supabase.auth.signInWithOtp({ phone: phone.trim() }); setBusy(false);
    if (error) setMessage(error.message); else { setSent(true); setMessage('أرسلنا رمز التحقق إذا كان مزود SMS مفعّلاً.'); }
  }
  async function verifyCode() {
    if (!supabase) return; setBusy(true); const { error } = await supabase.auth.verifyOtp({ phone: phone.trim(), token: code.trim(), type: 'sms' }); setBusy(false); setMessage(error ? error.message : 'تم تسجيل الدخول.');
  }
  async function submitApplication(event: FormEvent) {
    event.preventDefault(); if (!supabase) return; setBusy(true); setMessage('');
    const form = (event.currentTarget as HTMLFormElement); const fd = new FormData(form);
    const latText = String(fd.get('latitude') ?? '').trim(), lngText = String(fd.get('longitude') ?? '').trim();
    const lat = latText ? Number(latText) : null, lng = lngText ? Number(lngText) : null;
    if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || lng === null || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180))) { setBusy(false); setMessage('أدخل خط العرض والطول معاً أو اتركهما فارغين.'); return; }
    const { data, error } = await supabase.rpc('submit_restaurant_application', { p_name: String(fd.get('name')), p_slug: String(fd.get('slug')), p_description: String(fd.get('description') || ''), p_phone: String(fd.get('phone')), p_address_line: String(fd.get('address')), p_city: String(fd.get('city')), p_latitude: lat ?? undefined, p_longitude: lng ?? undefined });
    setBusy(false); if (error) setMessage(error.message); else { setMessage(`تم استلام طلب المطعم. رقم الطلب: ${data}`); await loadRestaurants(); }
  }
  async function addCategory(event: FormEvent) {
    event.preventDefault(); if (!supabase || !selectedId || !categoryName.trim()) return;
    const { error } = await supabase.from('categories').insert({ restaurant_id: selectedId, name: categoryName.trim(), sort_order: categories.length });
    if (error) setMessage(error.message); else { setCategoryName(''); setMessage('تمت إضافة التصنيف.'); await loadMenu(selectedId); }
  }
  async function saveProduct(event: FormEvent) {
    event.preventDefault(); if (!supabase || !selectedId) return;
    const price = parseSypAmount(productForm.price);
    if (price === null) return setMessage('السعر يجب أن يكون عدداً صحيحاً موجباً أو صفراً بالليرة السورية، دون كسور.');
    setBusy(true); let image_path: string | null = products.find(p => p.id === editingProduct)?.image_path ?? null;
    if (imageFile) {
      const ext = imageFile.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `${selectedId}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from('restaurant-menu-images').upload(path, imageFile, { upsert: false, contentType: imageFile.type });
      if (uploadError) { setBusy(false); return setMessage(uploadError.message); }
      image_path = path;
    }
    const payload = { restaurant_id: selectedId, category_id: productForm.category_id || null, name: productForm.name.trim(), description: productForm.description.trim() || null, image_path, price_minor: price, sort_order: Number(productForm.sort_order) || 0 };
    const result = editingProduct ? await supabase.from('products').update(payload).eq('id', editingProduct) : await supabase.from('products').insert(payload);
    setBusy(false); if (result.error) setMessage(result.error.message); else { setMessage(editingProduct ? 'تم تحديث المنتج.' : 'تمت إضافة المنتج.'); setProductForm(emptyProduct); setEditingProduct(null); setImageFile(null); await loadMenu(selectedId); }
  }
  function editProduct(product: Product) { setEditingProduct(product.id); setProductForm({ name: product.name, description: product.description ?? '', category_id: product.category_id ?? '', price: String(product.price_minor), sort_order: String(product.sort_order) }); window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }); }
  async function toggleProduct(product: Product) {
    if (!supabase || !selectedId) return; const { error } = await supabase.from('products').update({ is_available: !product.is_available }).eq('id', product.id);
    if (error) setMessage(error.message); else await loadMenu(selectedId);
  }
  async function addOption(event: FormEvent) {
    event.preventDefault(); if (!supabase || !optionProduct) return;
    const { error } = await supabase.from('product_options').insert({ product_id: optionProduct, name: optionForm.name.trim(), option_type: optionForm.option_type, is_required: optionForm.is_required, min_selections: Number(optionForm.min_selections), max_selections: Number(optionForm.max_selections), sort_order: options.filter(o => o.product_id === optionProduct).length });
    if (error) setMessage(error.message); else { setOptionForm({ name: '', option_type: 'single', is_required: false, min_selections: '0', max_selections: '1' }); setMessage('تمت إضافة مجموعة الخيارات.'); await loadMenu(selectedId); }
  }
  async function addOptionValue(event: FormEvent) {
    event.preventDefault(); if (!supabase) return; const price = parseSypAmount(valueForm.price);
    if (price === null) return setMessage('فرق السعر يجب أن يكون عدداً صحيحاً بالليرة السورية، دون كسور.');
    const { error } = await supabase.from('product_option_values').insert({ option_id: valueForm.option_id, name: valueForm.name.trim(), price_delta_minor: price, sort_order: values.filter(v => v.option_id === valueForm.option_id).length });
    if (error) setMessage(error.message); else { setValueForm({ ...valueForm, name: '', price: '0' }); setMessage('تمت إضافة الخيار.'); await loadMenu(selectedId); }
  }
  async function uploadRestaurantLogo(restaurantId: string, file: File | undefined) {
    if (!supabase || !file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setMessage('اختر صورة JPG أو PNG أو WebP.'); return; }
    if (file.size > 5 * 1024 * 1024) { setMessage('حجم الشعار يجب ألا يتجاوز 5 ميغابايت.'); return; }
    setBusy(true);
    const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${restaurantId}/brand/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from('restaurant-menu-images').upload(path, file, { upsert: false, contentType: file.type });
    if (uploadError) { setBusy(false); setMessage(`تعذر رفع الشعار: ${uploadError.message}`); notify(uploadError.message, 'error'); return; }
    const { error: updateError } = await supabase.from('restaurants').update({ logo_path: path }).eq('id', restaurantId);
    if (updateError) {
      await supabase.storage.from('restaurant-menu-images').remove([path]);
      setBusy(false); setMessage(`تم رفع الصورة لكن تعذر ربطها بالمطعم: ${updateError.message}`); notify(updateError.message, 'error'); return;
    }
    setBusy(false);
    setMessage('تم تحديث شعار المطعم. سيظهر للعملاء في واجهة المنصة.');
    notify('تم تحديث شعار المطعم بنجاح.', 'success');
    await loadRestaurants();
  }

  const restaurantLogoUrl = (path: string | null | undefined) => path && supabase
    ? supabase.storage.from('restaurant-menu-images').getPublicUrl(path).data.publicUrl : null;

  async function signOut() { await supabase?.auth.signOut(); setLinks([]); setCategories([]); setProducts([]); setOptions([]); setValues([]); setOrders([]); setOrderItems([]); setNotifications([]); setSelectedId(''); }

  return <main className="shell" dir="rtl">
    <header><img className="brand-mark" src={`${import.meta.env.BASE_URL}brand/menugo-mark.png`} alt="MenuGo"/><strong>{APP_NAME} — بوابة المطاعم</strong><span className="spacer" />{session && <button className="secondary" title="إنهاء الجلسة والخروج من بوابة المطعم" onClick={signOut}>تسجيل الخروج</button>}</header>
    {!session ? <section className="hero"><p className="eyebrow">بوابة المطعم</p><h1>إدارة مطعمك وطلباتك</h1><p>سجّل الدخول برقم هاتفك، أو أنشئ حساباً ثم قدّم طلب ربط مطعمك بالمنصة.</p><div className="auth-card"><h2>الدخول برقم الهاتف</h2><label>رقم الهاتف الدولي</label><input dir="ltr" value={phone} onChange={e => setPhone(normalizeDigits(e.target.value))} placeholder="+963..." />{sent && <><label>رمز SMS</label><input dir="ltr" inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} /></>}{!authSmsConfigured && <p className="notice">تسجيل الدخول برمز SMS غير متاح حتى تأكيد إعداد مزود الرسائل في Supabase Auth.</p>}<button disabled={busy || !authSmsConfigured} onClick={sent ? verifyCode : sendCode}>{busy ? 'يرجى الانتظار' : sent ? 'تأكيد الرمز' : 'إرسال رمز الدخول'}</button>{message && <p role="status">{message}</p>}</div></section> : <section className="dashboard">
      <div className="section-head"><div><p className="eyebrow">حساب المطعم</p><h1>مطاعمي</h1><p>إدارة بيانات المطعم وقائمة الطعام. المطاعم غير المعتمدة لا يمكنها نشر المنتجات.</p></div></div>
      {notifications.length > 0 && <section className="restaurant-notification-inbox" aria-label="إشعارات المطعم">
        <div className="restaurant-notification-heading"><h2>إشعارات المطعم</h2><span>{notifications.filter(item => !item.read_at).length} غير مقروء</span></div>
        <div className="restaurant-notification-list">{notifications.slice(0, 8).map(item => <article key={item.id} className={item.read_at ? 'is-read' : 'is-unread'}>
          <div><strong>{item.title}</strong><p>{item.body}</p><small>{new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></div>
          {!item.read_at && <button className="secondary" title="علّم هذا الإشعار كمقروء لإزالته من التنبيهات الجديدة" onClick={() => void markRestaurantNotificationRead(item.id)}>تحديد كمقروء</button>}
        </article>)}</div>
      </section>}
      {session && <NotificationPreferences />}
      {links.length > 0 && <div className="restaurant-list">{links.map(link => link.restaurants && <article className="restaurant-card" key={link.restaurant_id}><div className="restaurant-brand-row">{restaurantLogoUrl(link.restaurants.logo_path) ? <img className="restaurant-brand-logo" src={restaurantLogoUrl(link.restaurants.logo_path)!} alt={`شعار ${link.restaurants.name}`} /> : <div className="restaurant-brand-placeholder" aria-hidden="true">{link.restaurants.name.slice(0, 1)}</div>}<div className="restaurant-brand-info"><div className="card-top"><h2>{link.restaurants.name}</h2><span className={`status ${link.restaurants.status}`}>{statusLabels[link.restaurants.status] ?? link.restaurants.status}</span></div><p>{link.restaurants.city} — {link.restaurants.address_line}</p><small>رابط المطعم: /r/{link.restaurants.slug} · صلاحيتك: {link.access_level === 'owner' ? 'مالك المطعم' : link.access_level === 'manager' ? 'مدير' : 'موظف'}</small></div></div><div className="restaurant-card-actions"><label className="restaurant-logo-upload">{busy ? 'جارٍ الرفع...' : 'رفع / تغيير الشعار'}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ''; void uploadRestaurantLogo(link.restaurant_id, file); }}/></label>{link.restaurants.status === 'active' && link.restaurants.restaurant_portal_enabled !== false && <button className="secondary" title="افتح إدارة الطلبات وقائمة الطعام لهذا المطعم" onClick={() => setSelectedId(link.restaurant_id)}>إدارة قائمة الطعام</button>}</div>{!link.restaurants.restaurant_portal_enabled && <small className="status suspended">دخول بوابة المطعم متوقف من الإدارة</small>}</article>)}</div>}
      {selectedRestaurant && <section className="menu-manager"><div className="section-head"><p className="eyebrow">إدارة الطلبات</p><h2>طلبات {selectedRestaurant.name}</h2><p>استقبل طلبات التوصيل والاستلام الذاتي وحدّث حالتها بالتسلسل حتى تصبح جاهزة.</p><button type="button" className="secondary" title="اجلب أحدث الطلبات وحالاتها من النظام" onClick={() => void loadOrders(selectedId)}>تحديث الطلبات</button></div>
        {!orders.length ? <p className="empty-state">لا توجد طلبات لهذا المطعم حالياً.</p> : <div className="product-list">{orders.map(order => <article className="application-card" key={order.id}>
          <div className="card-top"><h3>طلب رقم {order.order_number}</h3><span className={`status ${order.status}`}>{statusLabels[order.status] ?? order.status}</span></div>
          <small>{new Date(order.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
          <p className="order-fulfillment-label"><strong>طريقة الاستلام:</strong> {order.fulfillment_type === 'pickup' ? 'استلام ذاتي من المطعم — لا حاجة إلى سائق' : 'توصيل إلى عنوان العميل'}</p>
          {order.order_channel === 'whatsapp' && <p className="order-fulfillment-label"><strong>قناة الطلب:</strong> واتساب · {order.whatsapp_status === 'confirmed' ? 'أكد المطعم الطلب' : order.whatsapp_status === 'rejected' ? 'مرفوض' : order.whatsapp_status === 'unavailable' ? 'المطعم غير متاح' : 'بانتظار رد المطعم'}</p>}
          <ul>{orderItems.filter(item => item.order_id === order.id).map(item => <li key={item.id}>{item.product_name_snapshot} × {item.quantity} — {formatSyp(item.line_total_minor)}</li>)}</ul>
          {order.general_order_notes && <p><strong>ملاحظة عامة للطلب:</strong> {order.general_order_notes}</p>}
           {order.restaurant_notes && <p><strong>ملاحظة العميل للمطعم:</strong> {order.restaurant_notes}</p>}
          {order.driver_notes && <p><strong>ملاحظة التسليم للسائق:</strong> {order.driver_notes}</p>}
          <p>الطعام: {formatSyp(order.subtotal_minor)} · {order.fulfillment_type === 'pickup' ? 'لا توجد أجرة توصيل أو رسوم خدمة' : `التوصيل: ${formatSyp(order.delivery_fee_minor)} · الخدمة: ${formatSyp(order.service_fee_minor)}`}</p>
          <strong>الإجمالي: {formatSyp(order.total_minor)}</strong>
          <div className="product-actions">
            {order.status === 'placed' && <button title="اقبل الطلب وابدأ تجهيزه في مطبخ المطعم" disabled={busy} onClick={() => void updateOrderStatus(order.id, 'confirmed')}>قبول الطلب</button>}
            {order.status === 'placed' && order.order_channel === 'whatsapp' && <><button className="secondary" title="ارفض طلب واتساب وأبلغ العميل بعدم قبوله" disabled={busy} onClick={() => void respondWhatsAppOrder(order.id, 'rejected')}>رفض الطلب</button><button className="secondary" title="أبلغ العميل أن المطعم غير متاح لاستقبال هذا الطلب" disabled={busy} onClick={() => void respondWhatsAppOrder(order.id, 'unavailable')}>المطعم غير متاح</button></>}
            {order.status === 'confirmed' && <button title="غيّر حالة الطلب إلى قيد التحضير بعد بدء إعداده" disabled={busy} onClick={() => void updateOrderStatus(order.id, 'preparing')}>بدء التحضير</button>}
            {order.status === 'preparing' && <button title="أبلغ النظام أن الطلب أصبح جاهزاً للاستلام أو التسليم" disabled={busy} onClick={() => void updateOrderStatus(order.id, 'ready')}>الطلب جاهز للاستلام</button>}
          </div>
        </article>)}</div>}
      </section>}
      {selectedRestaurant && <section className="menu-manager"><div className="section-head"><p className="eyebrow">قائمة الطعام</p><h2>{selectedRestaurant.name}</h2><p>كل الأسعار بالليرة السورية (ل.س) حصراً.</p></div>
        <details className="restaurant-manager-disclosure" open={categories.length === 0}><summary>إضافة تصنيف</summary><form className="application-card inline-form" onSubmit={addCategory}><h3>إضافة تصنيف</h3><div className="form-grid"><label>اسم التصنيف<input required value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="مثلاً: الوجبات الرئيسية" /></label></div><button>إضافة التصنيف</button></form></details>
        <div className="category-chips">{categories.map(c => <span className="chip" key={c.id}>{c.name}{!c.is_active ? ' (مخفي)' : ''}</span>)}</div>
        <details className="restaurant-manager-disclosure" open={Boolean(editingProduct)}><summary>{editingProduct ? 'تعديل المنتج' : 'إضافة منتج جديد'}</summary><form className="application-card" onSubmit={saveProduct}><h3>{editingProduct ? 'تعديل منتج' : 'إضافة منتج جديد'}</h3><div className="form-grid"><label>اسم المنتج<input required value={productForm.name} onChange={e => setProductForm({ ...productForm, name: e.target.value })} /></label><label>التصنيف<select value={productForm.category_id} onChange={e => setProductForm({ ...productForm, category_id: e.target.value })}><option value="">بدون تصنيف</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>السعر بالليرة السورية<input required type="number" min="0" step="1" inputMode="numeric" value={productForm.price} onChange={e => setProductForm({ ...productForm, price: e.target.value })} /></label><label>ترتيب العرض<input type="number" step="1" value={productForm.sort_order} onChange={e => setProductForm({ ...productForm, sort_order: e.target.value })} /></label><label className="wide">وصف المنتج<textarea rows={2} value={productForm.description} onChange={e => setProductForm({ ...productForm, description: e.target.value })} /></label><label className="wide">صورة المنتج (JPG / PNG / WebP، حتى 5MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setImageFile(e.target.files?.[0] ?? null)} /></label></div><button disabled={busy}>{busy ? 'جارٍ الحفظ...' : editingProduct ? 'حفظ التعديلات' : 'إضافة المنتج'}</button>{editingProduct && <button type="button" className="secondary" onClick={() => { setEditingProduct(null); setProductForm(emptyProduct); setImageFile(null); }}>إلغاء التعديل</button>}</form></details>
        <div className="product-list">{products.map(p => { const image = p.image_path ? supabase?.storage.from('restaurant-menu-images').getPublicUrl(p.image_path).data.publicUrl : null; return <article className="product-row" key={p.id}>{image ? <img src={image} alt={p.name} /> : <div className="product-placeholder">صورة المنتج</div>}<div className="product-info"><strong>{p.name}</strong><span>{formatSyp(p.price_minor)}</span><small>{categories.find(c => c.id === p.category_id)?.name ?? 'بدون تصنيف'} · {p.is_available ? 'متاح' : 'غير متاح'}</small>{p.description && <p>{p.description}</p>}</div><div className="product-actions"><button className="secondary" title="افتح بيانات المنتج لتعديل الاسم أو السعر أو التفاصيل" onClick={() => editProduct(p)}>تعديل</button><button className="secondary" title="أخفِ المنتج مؤقتاً من قائمة العملاء أو أعد إتاحته" onClick={() => toggleProduct(p)}>{p.is_available ? 'إيقاف التوفر' : 'إعادة الإتاحة'}</button><button className="secondary" title="أضف خيارات للمنتج مثل الحجم أو الإضافات مع فرق السعر" onClick={() => setOptionProduct(p.id)}>إدارة الإضافات</button></div></article>; })}</div>
        {optionProduct && <div className="application-card"><div className="card-top"><h3>إضافات وخيارات: {products.find(p => p.id === optionProduct)?.name}</h3><button className="secondary" onClick={() => setOptionProduct('')}>إغلاق</button></div><form onSubmit={addOption}><div className="form-grid"><label>اسم مجموعة الخيارات<input required value={optionForm.name} onChange={e => setOptionForm({ ...optionForm, name: e.target.value })} placeholder="مثلاً: الحجم" /></label><label>نوع الاختيار<select value={optionForm.option_type} onChange={e => setOptionForm({ ...optionForm, option_type: e.target.value })}><option value="single">اختيار واحد</option><option value="multiple">اختيارات متعددة</option></select></label><label>الحد الأدنى للاختيارات<input type="number" min="0" value={optionForm.min_selections} onChange={e => setOptionForm({ ...optionForm, min_selections: e.target.value })} /></label><label>الحد الأقصى للاختيارات<input type="number" min="1" value={optionForm.max_selections} onChange={e => setOptionForm({ ...optionForm, max_selections: e.target.value })} /></label><label className="check-label"><input type="checkbox" checked={optionForm.is_required} onChange={e => setOptionForm({ ...optionForm, is_required: e.target.checked, min_selections: e.target.checked ? '1' : optionForm.min_selections })} /> مجموعة إلزامية</label></div><button>إضافة مجموعة الخيارات</button></form>
          <form onSubmit={addOptionValue} className="value-form"><h4>إضافة قيمة لمجموعة</h4><div className="form-grid"><label>المجموعة<select required value={valueForm.option_id} onChange={e => setValueForm({ ...valueForm, option_id: e.target.value })}><option value="">اختر المجموعة</option>{options.filter(o => o.product_id === optionProduct).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label><label>اسم الخيار<input required value={valueForm.name} onChange={e => setValueForm({ ...valueForm, name: e.target.value })} placeholder="مثلاً: كبير" /></label><label>فرق السعر (ل.س)<input type="number" min="0" step="1" value={valueForm.price} onChange={e => setValueForm({ ...valueForm, price: e.target.value })} /></label></div><button>إضافة الخيار</button></form>
          {options.filter(o => o.product_id === optionProduct).map(o => <div className="option-summary" key={o.id}><strong>{o.name}</strong> — {o.option_type === 'single' ? 'اختيار واحد' : 'متعدد'}{o.is_required ? ' · إلزامي' : ''}<ul>{values.filter(v => v.option_id === o.id).map(v => <li key={v.id}>{v.name} — {formatSyp(v.price_delta_minor)}</li>)}</ul></div>)}
        </div>}
      </section>}
      <details className="restaurant-application-details" open={links.length === 0}><summary>تقديم طلب إضافة مطعم</summary><form className="application-card" onSubmit={submitApplication}><h2>تقديم طلب إضافة مطعم</h2><p>سيُنشأ المطعم بحالة «بانتظار المراجعة». لا يمكن تفعيل المطعم أو تعيين صلاحيات إدارية من هذا النموذج.</p><div className="form-grid"><label>اسم المطعم<input required name="name" /></label><label>معرّف الرابط بالإنجليزية<input required name="slug" dir="ltr" placeholder="my-restaurant" /></label><label>رقم هاتف المطعم<input required name="phone" dir="ltr" placeholder="+963..." /></label><label>المدينة<input required name="city" /></label><label className="wide">العنوان التفصيلي<input required name="address" /></label><label className="wide">وصف المطعم<textarea name="description" rows={3} /></label><MapPicker title="حدد موقع المطعم على الخريطة" latitude={applicationLatitude} longitude={applicationLongitude} onChange={(lat,lng)=>{setApplicationLatitude(lat);setApplicationLongitude(lng);}}/><input type="hidden" name="latitude" value={applicationLatitude}/><input type="hidden" name="longitude" value={applicationLongitude}/><label>خط العرض (Latitude)<input dir="ltr" inputMode="decimal" value={applicationLatitude} onChange={e=>setApplicationLatitude(e.target.value)} /></label><label>خط الطول (Longitude)<input dir="ltr" inputMode="decimal" value={applicationLongitude} onChange={e=>setApplicationLongitude(e.target.value)} /></label></div><button disabled={busy}>إرسال طلب المطعم للمراجعة</button>{message && <p role="status">{message}</p>}</form></details>
    </section>}
    {message && session && <p className="global-message" role="status">{message}</p>}
  </main>;
}
