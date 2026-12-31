import { supabase } from './supabase';

export type DriverDailyOrderStatistic = { date: string; accepted_orders: number };
export type DriverOrderStatistics = {
  today_accepted_orders: number;
  month_accepted_orders: number;
  daily_history: DriverDailyOrderStatistic[];
};

const count = (value: unknown, field: string): number => {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`قيمة إحصائية غير صالحة: ${field}`);
  return parsed;
};

export function normalizeDateOnly(value: unknown): string {
  if (typeof value !== 'string') throw new Error('تاريخ إحصائي غير صالح.');
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|T.*$)/.exec(value);
  if (!match) throw new Error('تاريخ إحصائي غير صالح.');
  const date = match[1];
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('تاريخ إحصائي غير صالح.');
  }
  return date;
}

export function normalizeDriverOrderStatistics(value: unknown): DriverOrderStatistics {
  const raw = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('استجابة الإحصائيات غير صالحة.');
  const data = raw as Record<string, unknown>;
  const history = Array.isArray(data.daily_history) ? data.daily_history : [];
  const daily_history = history.map((entry): DriverDailyOrderStatistic => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('سجل يومي غير صالح.');
    const row = entry as Record<string, unknown>;
    return { date: normalizeDateOnly(row.date), accepted_orders: count(row.accepted_orders, 'accepted_orders') };

  });
  return {
    today_accepted_orders: count(data.today_accepted_orders, 'today_accepted_orders'),
    month_accepted_orders: count(data.month_accepted_orders, 'month_accepted_orders'),
    daily_history,
  };
}

export async function getDriverOrderStatistics(fromDate: string, toDate: string): Promise<DriverOrderStatistics> {
  if (!supabase) throw new Error('إعدادات الاتصال بقاعدة البيانات غير مكتملة.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) {
    throw new Error('الفترة الزمنية المحددة غير صحيحة.');
  }
  const { data, error } = await supabase.rpc('get_my_driver_order_statistics', {
    p_from: fromDate,
    p_to: toDate,
  });
  if (error) throw new Error('تعذر تحميل إحصائيات الطلبات. حاول مرة أخرى.');
  return normalizeDriverOrderStatistics(data);
}
