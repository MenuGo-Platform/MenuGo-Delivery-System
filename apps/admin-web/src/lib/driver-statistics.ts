import { supabase } from './supabase';

export type StaffDriverDailyOrderStatistic = {
  driver_id: string;
  driver_name: string;
  stat_date: string;
  accepted_orders: number;
};

export async function getStaffDriverOrderStatistics(
  fromDate?: string,
  toDate?: string,
): Promise<StaffDriverDailyOrderStatistic[]> {
  if (!supabase) {
    throw new Error('إعدادات الاتصال بقاعدة البيانات غير مكتملة.');
  }

  const { data, error } = await supabase.rpc('get_staff_driver_order_statistics', {
    p_from_date: fromDate ?? null,
    p_to_date: toDate ?? null,
  });

  if (error) {
    throw new Error(`تعذر تحميل إحصائيات السائقين: ${error.message}`);
  }

  return (data ?? []) as StaffDriverDailyOrderStatistic[];
}
