import { supabase } from './supabase';

export type DriverDailyOrderStatistic = {
  stat_date: string;
  accepted_orders: number;
};

export async function getDriverOrderStatistics(
  fromDate?: string,
  toDate?: string,
): Promise<DriverDailyOrderStatistic[]> {
  if (!supabase) {
    throw new Error('إعدادات الاتصال بقاعدة البيانات غير مكتملة.');
  }

  const { data, error } = await supabase.rpc('get_driver_order_statistics', {
    p_from_date: fromDate ?? null,
    p_to_date: toDate ?? null,
  });

  if (error) {
    throw new Error(`تعذر تحميل إحصائيات الطلبات: ${error.message}`);
  }

  return (data ?? []) as DriverDailyOrderStatistic[];
}
