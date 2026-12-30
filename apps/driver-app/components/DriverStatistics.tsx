import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { formatSyp } from '@delivery/shared';
import { supabase } from '../lib/supabase';
import { getDriverOrderStatistics, type DriverOrderStatistics } from '../lib/driver-statistics';

type DailyOrder = {
  assignment_id: string;
  order_number: number;
  accepted_at: string;
  driver_fee_syp: number;
};
type DailyRow = {
  date: string;
  accepted_orders: number;
  orders: DailyOrder[];
};

function parseHistory(value: unknown): DailyRow[] {
  const raw = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('استجابة سجل الطلبات غير صالحة.');
  const rows = (raw as Record<string, unknown>).daily_history;
  if (!Array.isArray(rows)) throw new Error('لم يتم العثور على سجل الأيام.');
  return rows.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('سجل يومي غير صالح.');
    const row = item as Record<string, unknown>;
    if (typeof row.date !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(row.date)) throw new Error('تاريخ يومي غير صالح.');
    const orders = Array.isArray(row.orders) ? row.orders.map((order) => {
      if (!order || typeof order !== 'object' || Array.isArray(order)) throw new Error('تفاصيل طلب غير صالحة.');
      const detail = order as Record<string, unknown>;
      return {
        assignment_id: String(detail.assignment_id),
        order_number: Number(detail.order_number),
        accepted_at: String(detail.accepted_at),
        driver_fee_syp: Number(detail.driver_fee_syp ?? 0),
      };
    }) : [];
    return { date: row.date, accepted_orders: Number(row.accepted_orders ?? orders.length), orders };
  });
}

const dayLabel = (date: string) => {
  const parts = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(date);
  if (!parts) return date;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return date;
  return new Date(year, month - 1, day).toLocaleDateString('ar-SY-u-nu-latn', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
};
const timeLabel = (value: string) => new Date(value).toLocaleTimeString('ar-SY-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
const number = (value: number) => value.toLocaleString('ar-SY-u-nu-latn');
const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dateOffset = (days: number) => { const value = new Date(); value.setDate(value.getDate() - days); return localDate(value); };
const todayDate = () => localDate(new Date());

export default function DriverStatistics() {
  const [statistics, setStatistics] = useState<DriverOrderStatistics | null>(null);
  const [history, setHistory] = useState<DailyRow[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (pull = false) => {
    if (!supabase) {
      setError('إعدادات الاتصال غير مكتملة.');
      setLoading(false);
      return;
    }
    if (pull) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      // Preserve the established authenticated, self-only statistics RPC contract.
      const [summary, detailResult] = await Promise.all([
        getDriverOrderStatistics(dateOffset(89), todayDate()),
        supabase.rpc('get_my_driver_daily_earnings_history'),
      ]);
      if (detailResult.error) throw new Error('تعذر تحميل تفاصيل أجور الطلبات. حاول مرة أخرى.');
      setStatistics(summary);
      setHistory(parseHistory(detailResult.data));
    } catch (cause) {
      setStatistics(null);
      setHistory([]);
      setError(cause instanceof Error ? cause.message : 'تعذر تحميل الإحصائيات. حاول مرة أخرى.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return <View style={{ gap: 14 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 20, fontWeight: '800', color: '#102a2a' }}>سجل طلباتي اليومي</Text>
        <Text style={{ color: '#64748b', marginTop: 4 }}>تفاصيل الطلبات وأجرتها خلال آخر 30 يوماً</Text>
      </View>
      <TouchableOpacity disabled={refreshing || loading} onPress={() => void load(true)} style={{ backgroundColor: '#e6f4f1', padding: 10, borderRadius: 10 }}>
        <Text style={{ color: '#0f766e', fontWeight: '700' }}>{refreshing ? 'جارٍ التحديث' : 'تحديث'}</Text>
      </TouchableOpacity>
    </View>
    {loading ? <View style={{ padding: 28, alignItems: 'center' }}><ActivityIndicator size="large" color="#0f766e"/><Text accessibilityRole="text" style={{ color: '#64748b', marginTop: 10 }}>جارٍ تحميل الإحصائيات...</Text></View>
      : error ? <View style={{ padding: 16, backgroundColor: '#fff1f2', borderRadius: 12 }}><Text accessibilityRole="alert" style={{ color: '#be123c' }}>تعذر تحميل الإحصائيات: {error}</Text><TouchableOpacity onPress={() => void load()} style={{ marginTop: 12 }}><Text style={{ color: '#0f766e', fontWeight: '700' }}>إعادة المحاولة</Text></TouchableOpacity></View>
      : statistics && <>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, backgroundColor: '#e6f4f1', padding: 16, borderRadius: 14 }}><Text style={{ color: '#475569' }}>طلبات اليوم</Text><Text style={{ color: '#0f766e', fontSize: 30, fontWeight: '800', marginTop: 5 }}>{number(statistics.today_accepted_orders)}</Text></View>
          <View style={{ flex: 1, backgroundColor: '#eff6ff', padding: 16, borderRadius: 14 }}><Text style={{ color: '#475569' }}>طلبات هذا الشهر</Text><Text style={{ color: '#1d4ed8', fontSize: 30, fontWeight: '800', marginTop: 5 }}>{number(statistics.month_accepted_orders)}</Text></View>
        </View>
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#102a2a' }}>السجل اليومي</Text>
          {statistics.daily_history.length === 0 ? <Text style={{ color: '#64748b', paddingVertical: 16, textAlign: 'center' }}>لا توجد طلبات مسجلة خلال هذه الفترة.</Text> :
            [...statistics.daily_history].sort((a, b) => b.date.localeCompare(a.date)).map(row => <View key={row.date} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
              <Text style={{ color: '#334155' }}>{row.date}</Text><Text style={{ color: '#0f766e', fontWeight: '800' }}>{number(row.accepted_orders)}</Text>
            </View>)}
        </View>
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#102a2a' }}>تفاصيل أجور الطلبات</Text>
          {history.length === 0 ? <Text style={{ color: '#64748b', paddingVertical: 12 }}>لا توجد طلبات مقبولة خلال آخر 30 يوماً.</Text> : history.map((row) => {
            const isOpen = expanded === row.date;
            const dailyTotal = row.orders.reduce((sum, order) => sum + order.driver_fee_syp, 0);
            return <View key={row.date} style={{ borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 13, overflow: 'hidden' }}>
              <TouchableOpacity onPress={() => setExpanded(isOpen ? null : row.date)} style={{ padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: isOpen ? '#f0fdfa' : '#fff' }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: '#102a2a', fontWeight: '800' }}>{dayLabel(row.date)}</Text>
                  <Text style={{ color: '#64748b', fontSize: 12 }}>اضغط لعرض الطلبات وأجرة كل طلب</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={{ color: '#0f766e', fontWeight: '800' }}>{number(row.accepted_orders)} طلب</Text>
                  <Text style={{ color: '#334155', fontSize: 12 }}>{formatSyp(dailyTotal)}</Text>
                </View>
                <Text style={{ color: '#0f766e', fontSize: 18 }}>{isOpen ? '−' : '+'}</Text>
              </TouchableOpacity>
              {isOpen && <View style={{ paddingHorizontal: 14, paddingBottom: 8, backgroundColor: '#fff' }}>
                {row.orders.length === 0 ? <Text style={{ color: '#64748b', paddingVertical: 12 }}>لا تتوفر تفاصيل الطلبات لهذا اليوم.</Text> : row.orders.map((order) => <View key={order.assignment_id} style={{ paddingVertical: 11, borderTopWidth: 1, borderTopColor: '#f1f5f9', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <View style={{ gap: 4, flex: 1 }}>
                    <Text style={{ color: '#334155', fontWeight: '700' }}>طلب رقم #{number(order.order_number)}</Text>
                    <Text style={{ color: '#94a3b8', fontSize: 12 }}>وقت القبول: {timeLabel(order.accepted_at)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Text style={{ color: '#0f766e', fontWeight: '800' }}>{formatSyp(order.driver_fee_syp)}</Text>
                    <Text style={{ color: '#94a3b8', fontSize: 11 }}>أجرة التوصيل</Text>
                  </View>
                </View>)}
              </View>}
            </View>;
          })}
        </View>
        <Text style={{ color: '#94a3b8', fontSize: 11 }}>يُحتفظ بتفاصيل الأجور لمدة 30 يوماً ثم تُحذف تلقائياً، دون حذف الطلبات الأصلية.</Text>
      </>}
  </View>;
}
