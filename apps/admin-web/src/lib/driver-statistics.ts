import { supabase } from './supabase';

export type AdminDriverOrderStatistic = {
  driver_id: string;
  driver_name: string;
  today_accepted_orders: number;
  month_accepted_orders: number;
  period_accepted_orders: number;
};
export type AdminDriverStatistics = {
  today_accepted_orders: number;
  month_accepted_orders: number;
  period_accepted_orders: number;
  drivers: AdminDriverOrderStatistic[];
};

function nonNegativeCount(value: unknown, field: string): number {
  const number = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isSafeInteger(number) || number < 0) throw new Error(`قيمة إحصائية غير صالحة: ${field}`);
  return number;
}

export function normalizeAdminDriverStatistics(value: unknown): AdminDriverStatistics {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('استجابة إحصائيات الإدارة غير صالحة.');
  const raw = parsed as Record<string, unknown>;
  const driversRaw = Array.isArray(raw.drivers) ? raw.drivers : [];
  const drivers = driversRaw.map((item): AdminDriverOrderStatistic => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('بيانات سائق غير صالحة.');
    const driver = item as Record<string, unknown>;
    if (typeof driver.driver_id !== 'string' || typeof driver.driver_name !== 'string') throw new Error('هوية السائق غير صالحة.');
    return {
      driver_id: driver.driver_id,
      driver_name: driver.driver_name,
      today_accepted_orders: nonNegativeCount(driver.today_accepted_orders, 'today_accepted_orders'),
      month_accepted_orders: nonNegativeCount(driver.month_accepted_orders, 'month_accepted_orders'),
      period_accepted_orders: nonNegativeCount(driver.period_accepted_orders, 'period_accepted_orders'),
    };
  });
  return {
    today_accepted_orders: nonNegativeCount(raw.today_accepted_orders, 'today_accepted_orders'),
    month_accepted_orders: nonNegativeCount(raw.month_accepted_orders, 'month_accepted_orders'),
    period_accepted_orders: nonNegativeCount(raw.period_accepted_orders, 'period_accepted_orders'),
    drivers,
  };
}

export async function getAdminDriverOrderStatistics(fromDate: string, toDate: string): Promise<AdminDriverStatistics> {
  if (!supabase) throw new Error('إعدادات الاتصال بقاعدة البيانات غير مكتملة.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) throw new Error('الفترة الزمنية المحددة غير صحيحة.');
  const { data, error } = await supabase.rpc('get_admin_driver_order_statistics', { p_from: fromDate, p_to: toDate });
  if (error) throw new Error('تعذر تحميل إحصائيات السائقين. تحقق من صلاحيات الإدارة وحاول مجدداً.');
  return normalizeAdminDriverStatistics(data);
}
