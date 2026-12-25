import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { getDriverOrderStatistics, type DriverDailyOrderStatistic } from '../lib/driver-statistics';

const todayUtc = () => new Date().toISOString().slice(0, 10);
const dateOffset = (days: number) => {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() - days);
  return value.toISOString().slice(0, 10);
};
const monthStart = () => `${todayUtc().slice(0, 7)}-01`;
const number = (value: number) => value.toLocaleString('ar-SY-u-nu-latn');

export default function DriverStatistics() {
  const [rows, setRows] = useState<DriverDailyOrderStatistic[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async (pull = false) => {
    if (pull) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const result = await getDriverOrderStatistics(dateOffset(89), todayUtc());
      setRows(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر تحميل الإحصائيات. حاول مرة أخرى.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const today = todayUtc();
  const month = today.slice(0, 7);
  const todayCount = rows.find(row => row.stat_date === today)?.accepted_orders ?? 0;
  const monthCount = useMemo(() => rows.filter(row => row.stat_date.startsWith(month)).reduce((sum, row) => sum + row.accepted_orders, 0), [rows, month]);

  return <View style={{ gap: 14 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <View><Text style={{ fontSize: 20, fontWeight: '800', color: '#102a2a' }}>إحصائيات طلباتي</Text><Text style={{ color: '#64748b', marginTop: 4 }}>الطلبات المقبولة خلال آخر 90 يوماً</Text></View>
      <TouchableOpacity onPress={() => void load(true)} style={{ backgroundColor: '#e6f4f1', padding: 10, borderRadius: 10 }}><Text style={{ color: '#0f766e', fontWeight: '700' }}>تحديث</Text></TouchableOpacity>
    </View>
    {loading ? <View style={{ padding: 28, alignItems: 'center' }}><ActivityIndicator size="large" color="#0f766e"/><Text style={{ color: '#64748b', marginTop: 10 }}>جارٍ تحميل الإحصائيات...</Text></View> : error ? <View style={{ padding: 16, backgroundColor: '#fff1f2', borderRadius: 12 }}><Text style={{ color: '#be123c' }}>{error}</Text><TouchableOpacity onPress={() => void load()} style={{ marginTop: 12 }}><Text style={{ color: '#0f766e', fontWeight: '700' }}>إعادة المحاولة</Text></TouchableOpacity></View> : <>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, backgroundColor: '#e6f4f1', padding: 16, borderRadius: 14 }}><Text style={{ color: '#475569' }}>طلبات اليوم</Text><Text style={{ color: '#0f766e', fontSize: 30, fontWeight: '800', marginTop: 5 }}>{number(todayCount)}</Text></View>
        <View style={{ flex: 1, backgroundColor: '#eff6ff', padding: 16, borderRadius: 14 }}><Text style={{ color: '#475569' }}>طلبات هذا الشهر</Text><Text style={{ color: '#1d4ed8', fontSize: 30, fontWeight: '800', marginTop: 5 }}>{number(monthCount)}</Text></View>
      </View>
      <View style={{ backgroundColor: '#fff', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: '#102a2a', marginBottom: 12 }}>السجل اليومي</Text>
        {rows.length === 0 || rows.every(row => row.accepted_orders === 0) ? <Text style={{ color: '#64748b', paddingVertical: 16, textAlign: 'center' }}>لا توجد طلبات مسجلة خلال هذه الفترة.</Text> :
          [...rows].reverse().map(row => <View key={row.stat_date} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
            <Text style={{ color: '#334155' }}>{row.stat_date}</Text><Text style={{ color: '#0f766e', fontWeight: '800' }}>{number(row.accepted_orders)}</Text>
          </View>)}
      </View>
    </>}
    {refreshing && <Text style={{ color: '#64748b', textAlign: 'center' }}>جارٍ تحديث البيانات...</Text>}
  </View>;
}
