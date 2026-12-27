import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatSyp, parseSypAmount } from '@delivery/shared';
import { supabase } from './lib/supabase';

type ReportRow = Record<string, unknown>;
type ReportSummary = {
  orders_created: number; orders_delivered: number; orders_cancelled: number;
  delivery_fees_syp: number; area_fees_syp: number; restaurant_commissions_syp: number;
  service_fees_syp: number; company_revenue_syp: number; expenses_syp: number; net_after_expenses_syp: number;
};
type ReportsPayload = {
  currency_code: 'SYP'; timezone_name: string; period_from: string; period_to: string; generated_at: string;
  summary: ReportSummary; daily: ReportRow[]; weekly: ReportRow[]; monthly: ReportRow[];
  restaurants: ReportRow[]; drivers: ReportRow[]; services: ReportRow[]; revenue: ReportRow[];
  cancelled: ReportRow[]; settlements: ReportRow[]; driver_performance: ReportRow[];
  prep_times: ReportRow[]; expenses: ReportRow[]; expense_categories: ReportRow[];
};
type ReportColumn = { key: string; label: string; format?: 'syp' | 'number' | 'minutes' | 'date' | 'datetime' | 'channel' | 'fulfillment' | 'status' | 'expenseCategory' | 'expenseType' | 'settlementType' };
type ReportSheet = { name: string; title: string; columns: ReportColumn[]; rows: ReportRow[] };
type ReportView = 'overview' | 'orders' | 'entities' | 'finance' | 'performance' | 'expenses';

const CATEGORY_LABELS: Record<string, string> = {
  salaries: 'الرواتب والأجور', rent: 'الإيجار', fuel: 'الوقود', vehicle_maintenance: 'صيانة المركبات',
  communications: 'الاتصالات والإنترنت', utilities: 'المرافق والخدمات', marketing: 'التسويق',
  supplies: 'المستلزمات', bank_fees: 'الرسوم المصرفية', other: 'أخرى',
};
const CHANNEL_LABELS: Record<string, string> = {
  platform: 'الطلب الإلكتروني', whatsapp: 'واتساب', phone: 'الهاتف', direct: 'الدليفري المباشر',
};
const FULFILLMENT_LABELS: Record<string, string> = { delivery: 'مع التوصيل', pickup: 'استلام ذاتي' };
const SETTLEMENT_LABELS: Record<string, string> = {
  cash_handover: 'تسليم نقد السائق للشركة', driver_paid_restaurant: 'دفع السائق للمطعم',
  driver_payment: 'دفعة الشركة للسائق', restaurant_payment: 'دفعة الشركة للمطعم',
  restaurant_remittance: 'تحويل المطعم عمولته للشركة',
};
const EXPENSE_TYPE_LABELS: Record<string, string> = { expense: 'مصروف', adjustment: 'قيد تصحيح' };

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
function daysBeforeToday(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return localDateString(date);
}
function numberValue(value: unknown) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}
function textValue(value: unknown) {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}
function formatDate(value: unknown, withTime = false) {
  if (!value) return '—';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('ar-SY-u-nu-latn', withTime
    ? { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Damascus' }
    : { dateStyle: 'short', timeZone: 'Asia/Damascus' }).format(date);
}
function columnText(row: ReportRow, column: ReportColumn) {
  const value = row[column.key];
  if (value === null || value === undefined || value === '') return '—';
  switch (column.format) {
    case 'syp': return formatSyp(numberValue(value));
    case 'number': return numberValue(value).toLocaleString('ar-SY-u-nu-latn');
    case 'minutes': return `${numberValue(value).toLocaleString('ar-SY-u-nu-latn', { maximumFractionDigits: 1 })} دقيقة`;
    case 'date': return formatDate(value);
    case 'datetime': return formatDate(value, true);
    case 'channel': return CHANNEL_LABELS[String(value)] ?? String(value);
    case 'fulfillment': return FULFILLMENT_LABELS[String(value)] ?? String(value);
    case 'expenseCategory': return CATEGORY_LABELS[String(value)] ?? String(value);
    case 'expenseType': return EXPENSE_TYPE_LABELS[String(value)] ?? String(value);
    case 'settlementType': return SETTLEMENT_LABELS[String(value)] ?? String(value);
    default: return String(value);
  }
}
function xmlEscape(value: unknown) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function htmlEscape(value: unknown) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function makeWorkbookXml(sheets: ReportSheet[]) {
  const worksheetXml = sheets.map((sheet) => {
    const header = `<Row ss:StyleID="Header">${sheet.columns.map((column) => `<Cell><Data ss:Type="String">${xmlEscape(column.label)}</Data></Cell>`).join('')}</Row>`;
    const body = sheet.rows.map((row) => `<Row>${sheet.columns.map((column) => {
      const raw = row[column.key];
      const isNumber = typeof raw === 'number' && Number.isFinite(raw);
      return `<Cell><Data ss:Type="${isNumber ? 'Number' : 'String'}">${xmlEscape(raw ?? '')}</Data></Cell>`;
    }).join('')}</Row>`).join('');
    const table = `<Table>${header}${body}</Table>`;
    return `<Worksheet ss:Name="${xmlEscape(sheet.name.slice(0, 31))}">${table}<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><DisplayRightToLeft/><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#E9E8FF" ss:Pattern="Solid"/></Style></Styles>${worksheetXml}</Workbook>`;
}
function printHtml(sheets: ReportSheet[], from: string, to: string) {
  const sections = sheets.map((sheet) => {
    const header = sheet.columns.map((column) => `<th>${htmlEscape(column.label)}</th>`).join('');
    const rows = sheet.rows.length ? sheet.rows.map((row) => `<tr>${sheet.columns.map((column) => `<td>${htmlEscape(columnText(row, column))}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${sheet.columns.length}">لا توجد بيانات ضمن الفترة المحددة.</td></tr>`;
    return `<section><h2>${htmlEscape(sheet.title)}</h2><table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table></section>`;
  }).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقارير MenuGo</title><style>
    @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,Tahoma,sans-serif;color:#172033;margin:0;direction:rtl}header{border-bottom:2px solid #312e81;padding-bottom:12px;margin-bottom:18px}h1{font-size:23px;margin:0 0 7px}h2{font-size:17px;margin:0 0 10px}p{margin:3px 0;color:#475569;font-size:11px}section{margin:0 0 22px;page-break-inside:avoid}table{width:100%;border-collapse:collapse;font-size:10px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:right;vertical-align:top}th{background:#e9e8ff;font-weight:bold}tr:nth-child(even) td{background:#f8fafc}.foot{margin-top:16px;font-size:10px;color:#475569}@media print{button{display:none}}
    </style></head><body><header><h1>تقارير الإدارة — MenuGo</h1><p>الفترة: ${htmlEscape(from)} حتى ${htmlEscape(to)} · المنطقة الزمنية: دمشق · العملة: الليرة السورية (ل.س)</p><p>وقت إنشاء التقرير: ${htmlEscape(new Date().toLocaleString('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus' }))}</p></header>${sections}<p class="foot">الإيرادات محسوبة من الطلبات المسلّمة فقط. أجرة المنطقة معروضة منفصلة لكنها محسوبة مرة واحدة ضمن أجرة التوصيل والإيراد الإجمالي.</p><script>window.onload=function(){window.focus();window.print();};</script></body></html>`;
}

function ReportTable({ title, rows, columns }: { title: string; rows: ReportRow[]; columns: ReportColumn[] }) {
  return <section className="reports-section">
    <div className="reports-section-title"><h3>{title}</h3><span>{rows.length.toLocaleString('ar-SY-u-nu-latn')} سجل</span></div>
    {!rows.length ? <p className="empty">لا توجد بيانات ضمن الفترة المحددة.</p> : <div className="table-wrap"><table className="revenue-table reports-table"><thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>
      {rows.map((row, index) => <tr key={String(row.id ?? row.expense_id ?? row.order_number ?? row.driver_id ?? row.restaurant_id ?? `${title}-${index}`)}>{columns.map((column) => <td key={column.key}>{columnText(row, column)}</td>)}</tr>)}
    </tbody></table></div>}
  </section>;
}

export default function ReportsCenter() {
  const [fromDate, setFromDate] = useState(daysBeforeToday(29));
  const [toDate, setToDate] = useState(localDateString(new Date()));
  const [report, setReport] = useState<ReportsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);
  const [view, setView] = useState<ReportView>('overview');
  const [notice, setNotice] = useState('');
  const [expenseDate, setExpenseDate] = useState(localDateString(new Date()));
  const [expenseCategory, setExpenseCategory] = useState('other');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [expenseReference, setExpenseReference] = useState('');
  const [adjustExpenseId, setAdjustExpenseId] = useState('');
  const [adjustmentAmount, setAdjustmentAmount] = useState('');
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const initialLoadDone = useRef(false);

  const loadReports = useCallback(async (start = fromDate, end = toDate) => {
    if (!supabase) { setNotice('إعدادات Supabase غير متوفرة في هذه النسخة.'); return; }
    if (!start || !end || end < start) { setNotice('اختر فترة زمنية صحيحة.'); return; }
    setLoading(true); setNotice('');
    const { data, error } = await supabase.rpc('admin_get_management_reports', { p_from: start, p_to: end });
    setLoading(false);
    if (error) { setNotice(`تعذر تحميل التقارير: ${error.message}`); return; }
    if (!data || typeof data !== 'object' || !('summary' in data)) { setNotice('استجابة التقارير غير مكتملة. تحقق من تطبيق Migration 034.'); return; }
    setReport(data as ReportsPayload);
  }, [fromDate, toDate]);

  useEffect(() => {
    if (initialLoadDone.current) return;
    initialLoadDone.current = true;
    void loadReports(fromDate, toDate);
  }, [loadReports, fromDate, toDate]);

  const sheets = useMemo<ReportSheet[]>(() => {
    if (!report) return [];
    const summaryRows: ReportRow[] = [
      { metric: 'العملة', value: 'الليرة السورية (SYP)' },
      { metric: 'الطلبات المنشأة', value: report.summary.orders_created },
      { metric: 'الطلبات المسلّمة', value: report.summary.orders_delivered },
      { metric: 'الطلبات الملغاة', value: report.summary.orders_cancelled },
      { metric: 'أجور التوصيل دون رسم المنطقة (ل.س)', value: report.summary.delivery_fees_syp },
      { metric: 'رسوم المناطق (ل.س)', value: report.summary.area_fees_syp },
      { metric: 'عمولات المطاعم (ل.س)', value: report.summary.restaurant_commissions_syp },
      { metric: 'رسوم الخدمة (ل.س)', value: report.summary.service_fees_syp },
      { metric: 'إيرادات الشركة الإجمالية (ل.س)', value: report.summary.company_revenue_syp },
      { metric: 'مصروفات الشركة (ل.س)', value: report.summary.expenses_syp },
      { metric: 'الإيراد بعد المصروفات المسجلة (ل.س)', value: report.summary.net_after_expenses_syp },
    ];
    return [
      { name: 'الملخص', title: 'الملخص العام', rows: summaryRows, columns: [{ key: 'metric', label: 'المؤشر' }, { key: 'value', label: 'القيمة', format: 'number' }] },
      { name: 'يومي', title: 'التقرير اليومي', rows: report.daily, columns: [
        { key: 'report_date', label: 'التاريخ', format: 'date' }, { key: 'orders_created', label: 'الطلبات المنشأة', format: 'number' },
        { key: 'orders_delivered', label: 'الطلبات المسلّمة', format: 'number' }, { key: 'orders_cancelled', label: 'الطلبات الملغاة', format: 'number' },
        { key: 'company_revenue_syp', label: 'إيراد الشركة', format: 'syp' }, { key: 'expenses_syp', label: 'المصروفات', format: 'syp' },
      ] },
      { name: 'أسبوعي', title: 'التقرير الأسبوعي', rows: report.weekly, columns: [
        { key: 'week_start', label: 'بداية الأسبوع', format: 'date' }, { key: 'week_end', label: 'نهاية الفترة', format: 'date' },
        { key: 'orders_created', label: 'الطلبات المنشأة', format: 'number' }, { key: 'orders_delivered', label: 'الطلبات المسلّمة', format: 'number' },
        { key: 'orders_cancelled', label: 'الطلبات الملغاة', format: 'number' }, { key: 'company_revenue_syp', label: 'إيراد الشركة', format: 'syp' },
        { key: 'expenses_syp', label: 'المصروفات', format: 'syp' },
      ] },
      { name: 'شهري', title: 'التقرير الشهري', rows: report.monthly, columns: [
        { key: 'month_start', label: 'الشهر', format: 'date' }, { key: 'month_end', label: 'نهاية الفترة', format: 'date' },
        { key: 'orders_created', label: 'الطلبات المنشأة', format: 'number' }, { key: 'orders_delivered', label: 'الطلبات المسلّمة', format: 'number' },
        { key: 'orders_cancelled', label: 'الطلبات الملغاة', format: 'number' }, { key: 'company_revenue_syp', label: 'إيراد الشركة', format: 'syp' },
        { key: 'expenses_syp', label: 'المصروفات', format: 'syp' },
      ] },
      { name: 'المطاعم', title: 'تقرير كل مطعم', rows: report.restaurants, columns: [
        { key: 'restaurant_name', label: 'المطعم' }, { key: 'delivered_orders', label: 'الطلبات المسلّمة', format: 'number' },
        { key: 'cancelled_orders', label: 'الطلبات الملغاة', format: 'number' }, { key: 'gross_sales_syp', label: 'المبيعات بعد الخصم', format: 'syp' }, { key: 'restaurant_commission_syp', label: 'العمولة', format: 'syp' },
        { key: 'delivery_fees_syp', label: 'أجرة التوصيل', format: 'syp' }, { key: 'area_fees_syp', label: 'رسم المنطقة', format: 'syp' },
        { key: 'service_fees_syp', label: 'رسوم الخدمة', format: 'syp' }, { key: 'company_revenue_syp', label: 'إيراد الشركة', format: 'syp' },
      ] },
      { name: 'السائقون', title: 'تقرير كل سائق', rows: report.drivers, columns: [
        { key: 'driver_name', label: 'السائق' }, { key: 'delivered_orders', label: 'الطلبات المسلّمة', format: 'number' },
        { key: 'driver_earnings_syp', label: 'مستحق السائق', format: 'syp' }, { key: 'average_delivery_minutes', label: 'متوسط مدة التوصيل', format: 'minutes' },
      ] },
      { name: 'الخدمات', title: 'تقرير أنواع الخدمات', rows: report.services, columns: [
        { key: 'order_channel', label: 'قناة الطلب', format: 'channel' }, { key: 'fulfillment_type', label: 'طريقة التنفيذ', format: 'fulfillment' },
        { key: 'orders_created', label: 'الطلبات المنشأة', format: 'number' }, { key: 'delivered_orders', label: 'المسلّمة', format: 'number' },
        { key: 'cancelled_orders', label: 'الملغاة', format: 'number' },
      ] },
      { name: 'الإيرادات', title: 'تقرير مصادر الإيرادات', rows: report.revenue, columns: [
        { key: 'revenue_source', label: 'مصدر الإيراد' }, { key: 'orders_count', label: 'عدد الطلبات', format: 'number' }, { key: 'amount_syp', label: 'المبلغ', format: 'syp' },
      ] },
      { name: 'الملغاة', title: 'تقرير الطلبات الملغاة', rows: report.cancelled, columns: [
        { key: 'order_number', label: 'رقم الطلب', format: 'number' }, { key: 'cancelled_at', label: 'تاريخ الإلغاء', format: 'datetime' },
        { key: 'restaurant_name', label: 'المطعم' }, { key: 'order_channel', label: 'القناة', format: 'channel' },
        { key: 'fulfillment_type', label: 'التنفيذ', format: 'fulfillment' }, { key: 'total_syp', label: 'الإجمالي', format: 'syp' }, { key: 'cancellation_note', label: 'ملاحظة الإلغاء' },
      ] },
      { name: 'التسويات', title: 'تقرير التسويات المالية', rows: report.settlements, columns: [
        { key: 'created_at', label: 'التاريخ', format: 'datetime' }, { key: 'movement_type', label: 'نوع التسوية', format: 'settlementType' },
        { key: 'entity_type', label: 'نوع الحساب' }, { key: 'entity_name', label: 'الحساب' }, { key: 'order_number', label: 'رقم الطلب', format: 'number' },
        { key: 'amount_syp', label: 'المبلغ', format: 'syp' }, { key: 'reference', label: 'المرجع' }, { key: 'note', label: 'البيان' }, { key: 'actor_name', label: 'بواسطة' },
      ] },
      { name: 'أداء السائقين', title: 'تقارير أداء السائقين', rows: report.driver_performance, columns: [
        { key: 'driver_name', label: 'السائق' }, { key: 'completed_assignments', label: 'المهام المكتملة', format: 'number' },
        { key: 'rejected_assignments', label: 'العروض المرفوضة', format: 'number' }, { key: 'expired_assignments', label: 'العروض المنتهية', format: 'number' },
        { key: 'average_delivery_minutes', label: 'متوسط مدة المهمة', format: 'minutes' },
      ] },
      { name: 'تجهيز المطاعم', title: 'أوقات تجهيز المطاعم', rows: report.prep_times, columns: [
        { key: 'restaurant_name', label: 'المطعم' }, { key: 'prepared_orders', label: 'عدد الطلبات الجاهزة', format: 'number' },
        { key: 'average_prep_minutes', label: 'متوسط التجهيز', format: 'minutes' }, { key: 'median_prep_minutes', label: 'وسيط التجهيز', format: 'minutes' },
        { key: 'estimated_prep_minutes', label: 'الوقت المقدر', format: 'minutes' },
      ] },
      { name: 'المصروفات', title: 'تقرير مصروفات الشركة', rows: report.expenses, columns: [
        { key: 'expense_date', label: 'التاريخ', format: 'date' }, { key: 'event_type', label: 'الحركة', format: 'expenseType' },
        { key: 'category', label: 'التصنيف', format: 'expenseCategory' }, { key: 'amount_syp', label: 'المبلغ', format: 'syp' },
        { key: 'description', label: 'الوصف' }, { key: 'correction_reason', label: 'سبب التصحيح' }, { key: 'created_by_name', label: 'بواسطة' },
      ] },
      { name: 'مصروفات حسب النوع', title: 'ملخص المصروفات حسب التصنيف', rows: report.expense_categories, columns: [
        { key: 'category', label: 'التصنيف', format: 'expenseCategory' }, { key: 'entries_count', label: 'عدد القيود', format: 'number' }, { key: 'amount_syp', label: 'صافي المصروفات', format: 'syp' },
      ] },
    ];
  }, [report]);

  const currentSheets = useMemo(() => {
    const keys: Record<ReportView, string[]> = {
      overview: ['الملخص','يومي','أسبوعي','شهري'], orders: ['يومي','أسبوعي','شهري','الخدمات','الملغاة'],
      entities: ['المطاعم','السائقون'], finance: ['الإيرادات','التسويات'],
      performance: ['أداء السائقين','تجهيز المطاعم'], expenses: ['المصروفات','مصروفات حسب النوع'],
    };
    return sheets.filter((sheet) => keys[view].includes(sheet.name));
  }, [sheets, view]);

  const saveExpense = async () => {
    if (!supabase) return;
    const amount = parseSypAmount(expenseAmount);
    if (amount === null || amount <= 0 || !expenseDate || !expenseDescription.trim()) {
      setNotice('أدخل تاريخ المصروف ومبلغاً صحيحاً بالليرة السورية ووصفاً واضحاً.'); return;
    }
    setSavingExpense(true); setNotice('');
    const { error } = await supabase.rpc('admin_record_company_expense', {
      p_expense_date: expenseDate, p_category: expenseCategory, p_amount_syp: amount,
      p_description: expenseDescription.trim(), p_reference: expenseReference.trim() || undefined,
    });
    setSavingExpense(false);
    if (error) { setNotice(`تعذر حفظ المصروف: ${error.message}`); return; }
    setExpenseAmount(''); setExpenseDescription(''); setExpenseReference('');
    setNotice('تم تسجيل المصروف في السجل المالي التاريخي.');
    await loadReports();
  };

  const saveAdjustment = async () => {
    if (!supabase) return;
    const delta = parseSypAmount(adjustmentAmount, { allowNegative: true });
    if (!adjustExpenseId || delta === null || delta === 0 || adjustmentReason.trim().length < 3) {
      setNotice('اختر المصروف الأصلي وأدخل مبلغ تصحيح موجباً أو سالباً وسبباً واضحاً.'); return;
    }
    setSavingExpense(true); setNotice('');
    const { error } = await supabase.rpc('admin_adjust_company_expense', {
      p_expense_id: adjustExpenseId, p_amount_delta_syp: delta, p_correction_reason: adjustmentReason.trim(),
    });
    setSavingExpense(false);
    if (error) { setNotice(`تعذر تسجيل التصحيح: ${error.message}`); return; }
    setAdjustmentAmount(''); setAdjustmentReason('');
    setNotice('تم تسجيل قيد التصحيح دون تعديل المصروف الأصلي.');
    await loadReports();
  };

  const exportExcel = () => {
    if (!report || !sheets.length) { setNotice('حمّل التقارير أولاً قبل التصدير.'); return; }
    const xml = makeWorkbookXml(sheets);
    downloadBlob(new Blob(['\uFEFF', xml], { type: 'application/vnd.ms-excel;charset=utf-8' }), `MenuGo-Reports-${fromDate}-${toDate}.xls`);
    setNotice('تم تجهيز ملف Excel بصيغة XML المتوافقة مع Excel (.xls).');
  };

  const exportPdf = () => {
    if (!report || !sheets.length) { setNotice('حمّل التقارير أولاً قبل التصدير.'); return; }
    const printWindow = window.open('', '_blank');
    if (!printWindow) { setNotice('منع المتصفح فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.'); return; }
    printWindow.document.open();
    printWindow.document.write(printHtml(sheets, fromDate, toDate));
    printWindow.document.close();
    setNotice('اختر «حفظ كملف PDF» من نافذة الطباعة لإتمام التصدير.');
  };

  return <div className="panel reports-center">
    <div className="reports-heading">
      <div><p className="eyebrow">التقارير والإحصائيات</p><h2>مركز التقارير الإدارية والمالية</h2>
        <p className="muted">تقارير الطلبات والمطاعم والسائقين والإيرادات والمصروفات والتسويات. كل القيم النقدية بالليرة السورية حصراً، وفق توقيت دمشق.</p></div>
      <div className="reports-export-actions"><button className="secondary" disabled={!report} onClick={exportExcel}>تصدير Excel</button><button className="secondary" disabled={!report} onClick={exportPdf}>تصدير PDF</button></div>
    </div>
    <form className="reports-filter" onSubmit={(event) => { event.preventDefault(); void loadReports(fromDate, toDate); }}>
      <label>من تاريخ<input type="date" value={fromDate} max={toDate} onChange={(event) => setFromDate(event.target.value)} required /></label>
      <label>إلى تاريخ<input type="date" value={toDate} min={fromDate} onChange={(event) => setToDate(event.target.value)} required /></label>
      <button disabled={loading}>{loading ? 'جارٍ إعداد التقارير...' : 'عرض التقارير'}</button>
      <span className="reports-period-hint">الحد الأقصى للفترة 731 يوماً</span>
    </form>
    {notice && <p className="notice" role="status">{notice}</p>}
    {report && <>
      <div className="reports-meta"><span>الفترة: {report.period_from} إلى {report.period_to}</span><span>آخر تحديث: {formatDate(report.generated_at, true)}</span><span>العملة: الليرة السورية (ل.س)</span></div>
      <div className="reports-summary-grid">
        <article><small>الطلبات المنشأة</small><strong>{numberValue(report.summary.orders_created).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
        <article><small>الطلبات المسلّمة</small><strong>{numberValue(report.summary.orders_delivered).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
        <article><small>الطلبات الملغاة</small><strong>{numberValue(report.summary.orders_cancelled).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
        <article><small>إيرادات الشركة الإجمالية</small><strong>{formatSyp(numberValue(report.summary.company_revenue_syp))}</strong></article>
        <article><small>مصروفات الشركة المسجلة</small><strong>{formatSyp(numberValue(report.summary.expenses_syp))}</strong></article>
        <article><small>الإيراد بعد المصروفات المسجلة</small><strong>{formatSyp(numberValue(report.summary.net_after_expenses_syp))}</strong></article>
      </div>
      <nav className="reports-subtabs" aria-label="أقسام التقارير">
        {([['overview','الملخص'],['orders','الطلبات'],['entities','المطاعم والسائقون'],['finance','الماليات'],['performance','الأداء'],['expenses','المصروفات']] as [ReportView,string][]).map(([key,label]) => <button key={key} type="button" className={view===key?'active':''} onClick={() => setView(key)}>{label}</button>)}
      </nav>
      {currentSheets.map((sheet) => <ReportTable key={sheet.name} title={sheet.title} rows={sheet.rows} columns={sheet.columns} />)}
      {view === 'expenses' && <>
        <section className="reports-expense-tools">
          <div><h3>تسجيل مصروف جديد</h3><p className="muted">يسجل المصروف كقيد تاريخي لا يمكن حذفه أو تعديله. استخدم التصحيح الموثق عند الحاجة.</p></div>
          <div className="reports-expense-form">
            <label>تاريخ المصروف<input type="date" value={expenseDate} max={localDateString(new Date())} onChange={(event) => setExpenseDate(event.target.value)} /></label>
            <label>التصنيف<select value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)}>{Object.entries(CATEGORY_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>المبلغ بالليرة السورية<input inputMode="numeric" value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} placeholder="مثال: 150000" /></label>
            <label>رقم مرجعي (اختياري)<input value={expenseReference} onChange={(event) => setExpenseReference(event.target.value)} maxLength={200} /></label>
            <label className="reports-expense-wide">وصف المصروف<textarea value={expenseDescription} onChange={(event) => setExpenseDescription(event.target.value)} rows={2} maxLength={1000} /></label>
            <button disabled={savingExpense} onClick={() => void saveExpense()}>{savingExpense ? 'جارٍ الحفظ...' : 'تسجيل المصروف'}</button>
          </div>
        </section>
        <section className="reports-expense-tools">
          <div><h3>تصحيح مصروف مسجل</h3><p className="muted">أدخل مبلغاً موجباً لزيادة المصروف أو سالباً لتخفيضه. لا يمكن أن يصبح صافي المصروف الأصلي أقل من صفر.</p></div>
          <div className="reports-expense-form">
            <label className="reports-expense-wide">المصروف الأصلي<select value={adjustExpenseId} onChange={(event) => setAdjustExpenseId(event.target.value)}><option value="">اختر مصروفاً</option>{report.expenses.filter((row) => row.event_type === 'expense').map((row) => <option key={String(row.expense_id)} value={String(row.expense_id)}>{formatDate(row.expense_date)} — {CATEGORY_LABELS[String(row.category)] ?? String(row.category)} — {textValue(row.description)}</option>)}</select></label>
            <label>مبلغ التصحيح (+ / -)<input inputMode="numeric" value={adjustmentAmount} onChange={(event) => setAdjustmentAmount(event.target.value)} placeholder="مثال: -5000" /></label>
            <label className="reports-expense-wide">سبب التصحيح<input value={adjustmentReason} onChange={(event) => setAdjustmentReason(event.target.value)} maxLength={1000} /></label>
            <button disabled={savingExpense} onClick={() => void saveAdjustment()}>{savingExpense ? 'جارٍ الحفظ...' : 'إضافة قيد التصحيح'}</button>
          </div>
        </section>
      </>}
    </>}
    {!report && !loading && <div className="empty">اختر الفترة الزمنية لعرض التقارير، أو تحقق من تطبيق Migration رقم 034.</div>}
    <p className="reports-footnote">إيرادات الشركة هنا هي الإيرادات التشغيلية المحققة من الطلبات المسلّمة: عمولات المطاعم + أجور التوصيل + رسوم الخدمة. يُعرض رسم المنطقة منفصلاً داخل أجرة التوصيل ولا يُضاف مرتين. «الإيراد بعد المصروفات المسجلة» ليس ربحاً محاسبياً نهائياً؛ فهو لا يخصم مستحقات السائقين أو المطاعم أو الضرائب أو أي بنود غير مسجلة. لا يُقاس الالتزام بموعد التسليم على الطريق لأن النظام لا يحفظ تعهداً زمنياً للوصول.</p>
  </div>;
}
