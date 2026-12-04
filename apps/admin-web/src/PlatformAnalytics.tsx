import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from './lib/supabase';
import { useAppFeedback } from '@delivery/ui';
import RestaurantLocationsMap, { type AdminRestaurantLocation } from './RestaurantLocationsMap';

type DayRow = { day: string; page_views?: number; visits?: number; scans?: number };
type CountRow = { source?: string; device?: string; browser?: string; campaign?: string; visits?: number; scans?: number };
type RestaurantQrRow = { restaurant_id: string; name: string; total_scans: number; scans_7d: number; unique_sessions: number; attributed_orders: number; last_scan_at: string | null; sources: CountRow[]; campaigns: CountRow[] };
type AnalyticsPayload = {
  generated_at: string;
  period_days: number;
  website: {
    page_views: number; restaurant_list_views: number; visits: number; unique_visitors: number; restaurant_opens: number;
    add_to_cart: number; checkout_starts: number; registered_orders: number; conversion_rate_percent: number;
    by_day: DayRow[]; sources: CountRow[]; devices: CountRow[]; browsers: CountRow[];
  };
  platform_qr: { public_code: string; total_scans: number; unique_sessions: number; scans_7d: number; last_scan_at: string | null; by_day: DayRow[]; sources: CountRow[]; campaigns: CountRow[]; devices: CountRow[]; browsers: CountRow[] };
  restaurant_qr: { total_scans: number; unique_sessions: number; by_day: DayRow[]; sources: CountRow[]; campaigns: CountRow[]; devices: CountRow[]; browsers: CountRow[]; restaurants: RestaurantQrRow[] };
};

const customerBaseUrl = (import.meta.env.VITE_CUSTOMER_APP_URL as string | undefined)?.trim().replace(/\/+$/, '') ?? '';
const number = (value: number | undefined) => new Intl.NumberFormat('ar-SY', { maximumFractionDigits: 0 }).format(Number(value ?? 0));
const dateTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString('ar-SY') : 'لا توجد بيانات بعد';

export default function PlatformAnalytics() {
  const { confirm: requestConfirm } = useAppFeedback();
  const [period, setPeriod] = useState(30);
  const [payload, setPayload] = useState<AnalyticsPayload | null>(null);
  const [qrImage, setQrImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [restaurantLocations, setRestaurantLocations] = useState<AdminRestaurantLocation[]>([]);
  const [locationsMessage, setLocationsMessage] = useState('');
  const [retentionDays, setRetentionDays] = useState(365);
  const [retentionBusy, setRetentionBusy] = useState(false);
  const [retentionMessage, setRetentionMessage] = useState('');
  const [platformQrSource, setPlatformQrSource] = useState('platform_qr');
  const [platformQrCampaign, setPlatformQrCampaign] = useState('homepage');

  async function load() {
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة.'); return; }
    setLoading(true); setMessage('');
    const [analyticsResult, locationsResult, settingsResult] = await Promise.all([
      supabase.rpc('admin_get_platform_analytics', { p_days: period }),
      supabase.rpc('admin_get_restaurant_locations'),
      supabase.rpc('admin_get_platform_analytics_settings'),
    ]);
    setLoading(false);
    if (analyticsResult.error) { setMessage(`تعذر تحميل التحليلات: ${analyticsResult.error.message}`); return; }
    setPayload(analyticsResult.data as AnalyticsPayload);
    if (locationsResult.error) {
      setLocationsMessage(`تعذر تحميل خريطة المطاعم: ${locationsResult.error.message}`);
      setRestaurantLocations([]);
    } else {
      setLocationsMessage('');
      setRestaurantLocations((locationsResult.data ?? []) as AdminRestaurantLocation[]);
    }
    if (settingsResult.error) setRetentionMessage(`تعذر تحميل إعداد الاحتفاظ: ${settingsResult.error.message}`);
    else {
      const settings = Array.isArray(settingsResult.data) ? settingsResult.data[0] : settingsResult.data;
      if (settings?.retention_days) setRetentionDays(Number(settings.retention_days));
    }
  }

  async function saveRetentionSettings() {
    if (!supabase) return;
    setRetentionBusy(true); setRetentionMessage('');
    const { error } = await supabase.rpc('admin_update_platform_analytics_retention', { p_retention_days: retentionDays });
    setRetentionBusy(false);
    setRetentionMessage(error ? `تعذر حفظ مدة الاحتفاظ: ${error.message}` : `تم حفظ مدة الاحتفاظ: ${retentionDays} يوماً.`);
  }

  async function purgeExpiredAnalytics() {
    if (!supabase || !(await requestConfirm({ title: 'تنظيف بيانات التحليلات', message: 'سيتم حذف أحداث تحليلات الموقع ومسحات QR الرئيسي والتفاصيل المرتبطة بالجلسات الأقدم من مدة الاحتفاظ. سيبقى السجل التاريخي الأساسي لمسحات QR المطاعم والطلبات والحسابات والسجلات المالية محفوظاً.', confirmLabel: 'تنفيذ التنظيف', danger: true }))) return;
    setRetentionBusy(true); setRetentionMessage('');
    const { data, error } = await supabase.rpc('admin_purge_expired_platform_analytics');
    setRetentionBusy(false);
    if (error) { setRetentionMessage(`تعذر تنظيف بيانات التحليلات: ${error.message}`); return; }
    const result = data as { website_events_deleted?: number; platform_qr_scans_deleted?: number; restaurant_qr_analytics_deleted?: number; retention_days?: number };
    setRetentionMessage(`اكتمل التنظيف. أحداث الموقع المحذوفة: ${number(result.website_events_deleted)}، ومسحات QR الرئيسي المحذوفة: ${number(result.platform_qr_scans_deleted)}، وتفاصيل تحليلات QR المطاعم المحذوفة: ${number(result.restaurant_qr_analytics_deleted)}. مدة الاحتفاظ: ${number(result.retention_days)} يوم.`);
    await load();
  }

  useEffect(() => { void load(); }, [period]);

  const qrUrl = useMemo(() => {
    if (!payload?.platform_qr.public_code || !customerBaseUrl) return '';
    const params = new URLSearchParams({ platform_qr: payload.platform_qr.public_code });
    if (platformQrSource.trim()) params.set('utm_source', platformQrSource.trim());
    if (platformQrCampaign.trim()) params.set('utm_campaign', platformQrCampaign.trim());
    return `${customerBaseUrl}/?${params.toString()}`;
  }, [payload?.platform_qr.public_code, platformQrSource, platformQrCampaign]);

  useEffect(() => {
    let active = true;
    async function generate() {
      if (!qrUrl) { setQrImage(''); return; }
      try {
        const image = await QRCode.toDataURL(qrUrl, { width: 720, margin: 3, errorCorrectionLevel: 'H' });
        if (active) setQrImage(image);
      } catch (error) {
        if (active) setMessage(`تعذر إنشاء صورة QR الرئيسية: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`);
      }
    }
    void generate();
    return () => { active = false; };
  }, [qrUrl]);

  function printPlatformQr() {
    if (!qrImage || !qrUrl) return;
    const popup = window.open('', '_blank', 'width=760,height=900');
    if (!popup) { setMessage('اسمح بفتح النوافذ المنبثقة حتى تتمكن من طباعة QR الرئيسي.'); return; }
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[char] ?? char));
    const safeTarget = escapeHtml(qrUrl);
    popup.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>QR الرئيسي للمنصة</title><style>body{font-family:Arial,sans-serif;text-align:center;padding:35px;color:#172033}img{width:520px;max-width:90vw;height:auto}h1{font-size:30px}p{word-break:break-all;color:#555}@media print{button{display:none}}</style></head><body><h1>رمز QR الرئيسي للمنصة</h1><img src="${qrImage}" alt="QR الرئيسي"><p>امسح الرمز لفتح الصفحة الرئيسية</p><p>${safeTarget}</p><button onclick="window.print()">طباعة</button></body></html>`);
    popup.document.close();
  }

  const website = payload?.website;
  const platformQr = payload?.platform_qr;
  const restaurantQr = payload?.restaurant_qr;

  return <section className="panel platform-analytics-panel">
    <div className="platform-analytics-heading">
      <div><p className="eyebrow">الجلسة 36</p><h2>تحليلات المنصة والمواقع وQR</h2>
        <p>إحصاءات مجمعة للزيارات والتحويلات ورموز QR. لا تعرض اللوحة أسماء الزوار أو أرقامهم أو عناوين IP.</p></div>
      <div className="platform-analytics-actions">
        <label>الفترة
          <select value={period} onChange={event => setPeriod(Number(event.target.value))}>
            <option value={7}>آخر 7 أيام</option><option value={30}>آخر 30 يوماً</option>
            <option value={90}>آخر 90 يوماً</option><option value={365}>آخر 365 يوماً</option>
          </select>
        </label>
        <button className="secondary" disabled={loading} onClick={() => void load()}>{loading ? 'جارٍ التحديث...' : 'تحديث الإحصاءات'}</button>
      </div>
    </div>
    {message && <p className="notice" role="status">{message}</p>}
    {!payload && loading && <p className="empty">جارٍ تحميل بيانات التحليلات...</p>}
    {payload && <>
      <div className="platform-analytics-section">
        <h3>تحليلات الموقع الإلكتروني</h3>
        <div className="platform-metric-grid">
          <article><small>مشاهدات الصفحات</small><strong>{number(website?.page_views)}</strong></article>
          <article><small>مشاهدات قائمة المطاعم</small><strong>{number(website?.restaurant_list_views)}</strong></article>
          <article><small>الجلسات / الزيارات</small><strong>{number(website?.visits)}</strong></article>
          <article><small>الزوار الفريدون التقريبيون</small><strong>{number(website?.unique_visitors)}</strong></article>
          <article><small>فتح صفحات المطاعم</small><strong>{number(website?.restaurant_opens)}</strong></article>
          <article><small>إضافات إلى السلة</small><strong>{number(website?.add_to_cart)}</strong></article>
          <article><small>بدء تأكيد الطلب</small><strong>{number(website?.checkout_starts)}</strong></article>
          <article><small>طلبات أُنشئت وربطت بالزيارة بعد الموافقة</small><strong>{number(website?.registered_orders)}</strong></article>
          <article><small>معدل التحويل من الجلسات</small><strong>{Number(website?.conversion_rate_percent ?? 0).toLocaleString('ar-SY', { maximumFractionDigits: 2 })}%</strong></article>
        </div>
        <p className="platform-analytics-note">تعتمد تحليلات الموقع على موافقة الزائر على التحليلات الاختيارية. عداد الطلبات هنا يشمل الطلبات التي أُنشئت فعلياً وربطت بجلسة التحليلات بعد موافقة العميل فقط؛ وليس إجمالي طلبات المنصة، ولا يعني أن الطلب سُلّم أو اكتمل.</p>
      </div>

      <div className="platform-analytics-columns">
        <div className="platform-analytics-card">
          <h3>مصادر الزيارات</h3>
          {!website?.sources?.length ? <p className="empty">لا توجد بيانات ضمن الفترة المحددة.</p> : <div className="analytics-rank-list">{website.sources.map((row, index) => <div key={`${row.source}-${index}`}><span>{row.source || 'غير محدد'}</span><strong>{number(row.visits)}</strong></div>)}</div>}
        </div>
        <div className="platform-analytics-card">
          <h3>الأجهزة المستخدمة</h3>
          {!website?.devices?.length ? <p className="empty">لا توجد بيانات ضمن الفترة المحددة.</p> : <div className="analytics-rank-list">{website.devices.map((row, index) => <div key={`${row.device}-${index}`}><span>{({mobile:'هاتف',tablet:'جهاز لوحي',desktop:'حاسوب',unknown:'غير معروف'} as Record<string,string>)[row.device || 'unknown']}</span><strong>{number(row.visits)}</strong></div>)}</div>}
        </div>
        <div className="platform-analytics-card">
          <h3>المتصفحات المستخدمة</h3>
          {!website?.browsers?.length ? <p className="empty">لا توجد بيانات ضمن الفترة المحددة.</p> : <div className="analytics-rank-list">{website.browsers.map((row, index) => <div key={`${row.browser}-${index}`}><span>{({chrome:'Chrome',safari:'Safari',firefox:'Firefox',edge:'Edge',other:'أخرى'} as Record<string,string>)[row.browser || 'other']}</span><strong>{number(row.visits)}</strong></div>)}</div>}
        </div>
      </div>

      <div className="platform-analytics-section">
        <h3>رمز QR الرئيسي للموقع الرسمي</h3>
        <p>هذا الرمز خاص بالمنصة كلها، ويفتح الصفحة الرئيسية لتطبيق العملاء. لا يرتبط بأي مطعم، وإحصاءاته منفصلة عن رموز المطاعم.</p>
        <div className="platform-qr-campaign-controls">
          <label>مصدر QR
            <input value={platformQrSource} maxLength={50} onChange={event => setPlatformQrSource(event.target.value)} placeholder="platform_qr" />
          </label>
          <label>اسم الحملة
            <input value={platformQrCampaign} maxLength={80} onChange={event => setPlatformQrCampaign(event.target.value)} placeholder="homepage" />
          </label>
          <small>يمكن تغيير المصدر والحملة لإنشاء نسخ QR مختلفة بنفس الرمز الثابت. استخدم أحرفاً وأرقاماً إنجليزية وشرطة أو شرطة سفلية لاسم الحملة.</small>
        </div>
        <div className="platform-qr-layout">
          <div className="platform-qr-artifact">
            {qrImage ? <img src={qrImage} alt="رمز QR الرئيسي للمنصة"/> : <div className="qr-placeholder">{customerBaseUrl ? 'جارٍ تجهيز الرمز...' : 'اضبط VITE_CUSTOMER_APP_URL أولاً'}</div>}
            {qrImage && <a className="secondary" href={qrImage} download="platform-main-qr.png">تنزيل QR بصيغة PNG</a>}
            {qrUrl && <a href={qrUrl} target="_blank" rel="noreferrer">فتح رابط الصفحة الرئيسية</a>}
            {qrImage && <button className="secondary" onClick={printPlatformQr}>طباعة QR الرئيسي</button>}
          </div>
          <div className="platform-qr-metrics">
            <div><small>إجمالي المسحات المسجلة خلال الفترة</small><strong>{number(platformQr?.total_scans)}</strong></div>
            <div><small>الجلسات المميزة المرتبطة بموافقة التحليلات</small><strong>{number(platformQr?.unique_sessions)}</strong></div>
            <div><small>المسحات خلال آخر 7 أيام</small><strong>{number(platformQr?.scans_7d)}</strong></div>
            <div><small>آخر مسح</small><strong>{dateTime(platformQr?.last_scan_at)}</strong></div>
            <div><small>معرّف QR الثابت</small><code>{platformQr?.public_code}</code></div>
            <p className="platform-analytics-note">يُسجل عدّاد المسحات بصورة مجهولة لقياس استخدام الرمز؛ ولا تُربط المسحة بمعرف زائر أو جلسة أو فئة جهاز/متصفح إلا بعد قبول التحليلات الاختيارية.</p>
            {!customerBaseUrl && <p className="analytics-warning">لم يتم ضبط رابط تطبيق العملاء. لا تطبع الرمز قبل إعداد VITE_CUSTOMER_APP_URL وإعادة بناء لوحة الإدارة.</p>}
          </div>
        </div>
        <div className="platform-analytics-columns">
          <div className="platform-analytics-card">
            <h4>مصادر مسح QR الرئيسي</h4>
            {!platformQr?.sources?.length ? <p className="empty">لا توجد بيانات ضمن الفترة المحددة.</p> : <div className="analytics-rank-list">{platformQr.sources.map((row, index) => <div key={`${row.source}-${index}`}><span>{row.source || 'غير محدد'}</span><strong>{number(row.scans)}</strong></div>)}</div>}
          </div>
          <div className="platform-analytics-card">
            <h4>حملات QR الرئيسي</h4>
            {!platformQr?.campaigns?.length ? <p className="empty">لا توجد حملات مسجلة ضمن الفترة.</p> : <div className="analytics-rank-list">{platformQr.campaigns.map((row, index) => <div key={`${row.campaign}-${index}`}><span>{row.campaign || 'غير محددة'}</span><strong>{number(row.scans)}</strong></div>)}</div>}
          </div>
        </div>
      </div>

      <div className="platform-analytics-section">
        <h3>رموز QR الخاصة بالمطاعم</h3>
        <p>هذه الإحصاءات مستقلة عن رمز المنصة الرئيسي، وتُحسب من سجلات مسح رموز المطاعم الموجودة منذ الجلسات السابقة.</p>
        <div className="platform-qr-metrics">
          <div><small>إجمالي مسحات رموز المطاعم خلال الفترة</small><strong>{number(restaurantQr?.total_scans)}</strong></div>
          <div><small>الجلسات المميزة المرتبطة بموافقة التحليلات</small><strong>{number(restaurantQr?.unique_sessions)}</strong></div>
        </div>
        <div className="platform-analytics-columns">
          <div className="platform-analytics-card"><h4>مصادر مسح QR المطاعم</h4>{!restaurantQr?.sources?.length ? <p className="empty">لا توجد بيانات.</p> : <div className="analytics-rank-list">{restaurantQr.sources.map((row,index) => <div key={`${row.source}-${index}`}><span>{row.source || 'غير محدد'}</span><strong>{number(row.scans)}</strong></div>)}</div>}</div>
          <div className="platform-analytics-card"><h4>حملات QR المطاعم</h4>{!restaurantQr?.campaigns?.length ? <p className="empty">لا توجد حملات مسجلة.</p> : <div className="analytics-rank-list">{restaurantQr.campaigns.map((row,index) => <div key={`${row.campaign}-${index}`}><span>{row.campaign || 'غير محددة'}</span><strong>{number(row.scans)}</strong></div>)}</div>}</div>
          <div className="platform-analytics-card"><h4>الأجهزة</h4>{!restaurantQr?.devices?.length ? <p className="empty">لا توجد بيانات.</p> : <div className="analytics-rank-list">{restaurantQr.devices.map((row,index) => <div key={`${row.device}-${index}`}><span>{({mobile:'هاتف',tablet:'جهاز لوحي',desktop:'حاسوب',unknown:'غير معروف'} as Record<string,string>)[row.device || 'unknown']}</span><strong>{number(row.scans)}</strong></div>)}</div>}</div>
          <div className="platform-analytics-card"><h4>المتصفحات</h4>{!restaurantQr?.browsers?.length ? <p className="empty">لا توجد بيانات.</p> : <div className="analytics-rank-list">{restaurantQr.browsers.map((row,index) => <div key={`${row.browser}-${index}`}><span>{({chrome:'Chrome',safari:'Safari',firefox:'Firefox',edge:'Edge',other:'أخرى'} as Record<string,string>)[row.browser || 'other']}</span><strong>{number(row.scans)}</strong></div>)}</div>}</div>
        </div>
        {!restaurantQr?.restaurants?.length ? <p className="empty">لا توجد رموز أو مسحات مسجلة خلال الفترة.</p> : <div className="table-wrap"><table className="revenue-table"><thead><tr><th>المطعم</th><th>المسحات خلال الفترة</th><th>آخر 7 أيام</th><th>جلسات مميزة بموافقة</th><th>طلبات منسوبة للجلسات</th><th>مصادر المسح</th><th>الحملات</th><th>آخر مسح</th></tr></thead><tbody>{restaurantQr.restaurants.map(row => <tr key={row.restaurant_id}><td>{row.name}</td><td>{number(row.total_scans)}</td><td>{number(row.scans_7d)}</td><td>{number(row.unique_sessions)}</td><td>{number(row.attributed_orders)}</td><td>{row.sources?.length ? row.sources.map(item => `${item.source || 'غير محدد'} (${number(item.scans)})`).join('، ') : '—'}</td><td>{row.campaigns?.length ? row.campaigns.map(item => `${item.campaign || 'غير محددة'} (${number(item.scans)})`).join('، ') : '—'}</td><td>{dateTime(row.last_scan_at)}</td></tr>)}</tbody></table></div>}
        <p className="platform-analytics-note">بيانات الجلسات المميزة والأجهزة والمتصفحات والطلبات المنسوبة تتوفر فقط عندما تكون موافقة التحليلات فعالة. إجمالي المسحات يشمل المسحات المجهولة دون ربطها بهوية.</p>
      </div>

      <div className="platform-analytics-section">
        <h3>المواقع الجغرافية للمطاعم</h3>
        <p>تعرض الخريطة مواقع المطاعم المسجلة. صلاحية عرض الإحداثيات محصورة بالمدير والمالك، وتظهر المطاعم التي ينقصها الموقع في قائمة منفصلة.</p>
        {locationsMessage && <p className="notice" role="status">{locationsMessage}</p>}
        <div className="platform-analytics-location-summary">
          <div><small>إجمالي المطاعم</small><strong>{number(restaurantLocations.length)}</strong></div>
          <div><small>مطاعم لها إحداثيات صحيحة</small><strong>{number(restaurantLocations.filter(row => typeof row.latitude === 'number' && typeof row.longitude === 'number').length)}</strong></div>
          <div><small>تحتاج إلى تحديد موقع</small><strong>{number(restaurantLocations.filter(row => typeof row.latitude !== 'number' || typeof row.longitude !== 'number').length)}</strong></div>
        </div>
        {restaurantLocations.some(row => typeof row.latitude === 'number' && typeof row.longitude === 'number')
          ? <RestaurantLocationsMap locations={restaurantLocations} />
          : <p className="empty">لا توجد مواقع جغرافية مسجلة للمطاعم حتى الآن.</p>}
        {restaurantLocations.some(row => typeof row.latitude !== 'number' || typeof row.longitude !== 'number') && <div className="platform-analytics-missing-locations">
          <h4>مطاعم تحتاج إلى تحديد الموقع</h4>
          <div className="table-wrap"><table className="revenue-table"><thead><tr><th>المطعم</th><th>المدينة</th><th>العنوان</th><th>الحالة</th></tr></thead><tbody>{restaurantLocations.filter(row => typeof row.latitude !== 'number' || typeof row.longitude !== 'number').map(row => <tr key={row.restaurant_id}><td>{row.restaurant_name}</td><td>{row.city}</td><td>{row.address_line}</td><td>{({active:'نشط',paused:'متوقف مؤقتاً',pending:'بانتظار المراجعة',suspended:'موقوف',rejected:'مرفوض'} as Record<string,string>)[row.status] ?? row.status}</td></tr>)}</tbody></table></div>
        </div>}
      </div>

      <div className="platform-analytics-section platform-analytics-retention">
        <h3>الخصوصية ومدة الاحتفاظ ببيانات التحليلات</h3>
        <p>تُحفظ أحداث تحليلات الموقع ومسحات QR الرئيسي وتفاصيل الجلسات الاختيارية لرموز QR المطاعم وفق المدة المحددة. يحذف التنظيف التفاصيل التحليلية فقط، ولا يمس السجل التاريخي الأساسي لمسحات QR المطاعم أو الطلبات أو الحسابات أو الشكاوى أو البيانات المالية.</p>
        <div className="platform-analytics-retention-controls">
          <label>مدة الاحتفاظ
            <select value={retentionDays} onChange={event => setRetentionDays(Number(event.target.value))}>
              <option value={30}>30 يوماً</option><option value={90}>90 يوماً</option><option value={180}>180 يوماً</option><option value={365}>365 يوماً</option><option value={730}>730 يوماً</option>
            </select>
          </label>
          <button className="secondary" disabled={retentionBusy} onClick={() => void saveRetentionSettings()}>{retentionBusy ? 'جارٍ الحفظ...' : 'حفظ مدة الاحتفاظ'}</button>
          <button className="secondary" disabled={retentionBusy} onClick={() => void purgeExpiredAnalytics()}>{retentionBusy ? 'جارٍ التنفيذ...' : 'تنظيف البيانات الأقدم الآن'}</button>
        </div>
        {retentionMessage && <p className="notice" role="status">{retentionMessage}</p>}
        <small>يُسجل تغيير المدة وكل عملية تنظيف في سجل تدقيق الإدارة. التنظيف يدوي من هذه اللوحة؛ يلزم جدولة تشغيله دورياً إذا كان مطلوباً تلقائياً.</small>
      </div>

      <div className="platform-analytics-section">
        <h3>الحركة اليومية للمنصة وQR</h3>
        {!website?.by_day?.length && !platformQr?.by_day?.length && !restaurantQr?.by_day?.length ? <p className="empty">لا توجد حركة مسجلة ضمن الفترة المحددة.</p> : <div className="table-wrap"><table className="revenue-table"><thead><tr><th>اليوم</th><th>مشاهدات الصفحات</th><th>جلسات الموقع</th><th>مسحات QR الرئيسي</th><th>مسحات QR المطاعم</th></tr></thead><tbody>{Array.from(new Set([...(website?.by_day ?? []).map(row => row.day), ...(platformQr?.by_day ?? []).map(row => row.day), ...(restaurantQr?.by_day ?? []).map(row => row.day)])).sort().reverse().map(day => { const webDay = website?.by_day.find(row => row.day === day); const qrDay = platformQr?.by_day.find(row => row.day === day); const restaurantQrDay = restaurantQr?.by_day.find(row => row.day === day); return <tr key={day}><td>{day}</td><td>{number(webDay?.page_views)}</td><td>{number(webDay?.visits)}</td><td>{number(qrDay?.scans)}</td><td>{number(restaurantQrDay?.scans)}</td></tr>; })}</tbody></table></div>}
        <small>آخر تحديث: {dateTime(payload.generated_at)}</small>
      </div>
    </>}
  </section>;
}
