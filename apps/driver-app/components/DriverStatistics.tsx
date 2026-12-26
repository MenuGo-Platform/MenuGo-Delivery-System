import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { getDriverOrderStatistics, type DriverOrderStatistics } from '../lib/driver-statistics';

const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dateOffset = (days: number) => { const value = new Date(); value.setDate(value.getDate() - days); return localDate(value); };
const todayDate = () => localDate(new Date());
const number = (value: number) => value.toLocaleString('ar-SY-u-nu-latn');

export default function DriverStatistics() {
  const [statistics, setStatistics] = useState<DriverOrderStatistics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async (pull = false) => {
    if (pull) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const result = await getDriverOrderStatistics(dateOffset(89), todayDate());
      setStatistics(result);
    } catch (cause) {
      setStatistics(null);
      setError(cause instanceof Error ? cause.message : 'تعذر تحميل الإحصائيات. حاول مرة أخرى.');
    } finally { setLoading(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return <View style={{ gap: 14 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <View><Text style={{ fontSize: 20, fontWeight: '800', color: '#102a2a' }}>إحصائيات طلباتي</Text><Text style={{ color: '#64748b', marginTop: 4 }}>الطلبات المقبولة خلال آخر 90 يوماً</Text></View>
      <TouchableOpacity disabled={refreshing || loading} onPress={() => void load(true)} style={{ backgroundColor: '#e6f4f1', padding: 10, borderRadius: 10 }}><Text style={{ color: '#0f766e', fontWeight: '700' }}>{refreshing ? 'جارٍ التحديث' : 'تحديث'}</Text></TouchableOpacity>
    </View>
    {loading ? <View style={{ padding: 28, alignItems: 'center' }}><ActivityIndicator size="large" color="#0f766e"/><Text style={{ color: '#64748b', marginTop: 10 }}>جارٍ تحميل الإحصائيات...</Text></View> : error ? <View style={{ padding: 16, backgroundColor: '#fff1f2', borderRadius: 12 }}><Text style={{ color: '#be123c' }}>{error}</Text><TouchableOpacity onPress={() => void load()} style={{ marginTop: 12 }}><Text style={{ color: '#0f766e', fontWeight: '700' }}>إعادة المحاولة</Text></TouchableOpacity></View> : statistics && <>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, backgroundColor: '#e6f4f1', padding: 16, borderRadius: 14 }}><Text style={{ color: '#475569' }}>طلبات اليوم</Text><Text style={{ color: '#0f766e', fontSize: 30, fontWeight: '800', marginTop: 5 }}>{number(statistics.today_accepted_orders)}</Text></View>
        <View style={{ flex: 1, backgroundColor: '#eff6ff', padding: 16, borderRadius: 14 }}><Text style={{ color: '#475569' }}>طلبات هذا الشهر</Text><Text style={{ color: '#1d4ed8', fontSize: 30, fontWeight: '800', marginTop: 5 }}>{number(statistics.month_accepted_orders)}</Text></View>
      </View>
      <View style={{ backgroundColor: '#fff', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: '#102a2a', marginBottom: 12 }}>السجل اليومي</Text>
        {statistics.daily_history.length === 0 ? <Text style={{ color: '#64748b', paddingVertical: 16, textAlign: 'center' }}>لا توجد طلبات مسجلة خلال هذه الفترة.</Text> :
          [...statistics.daily_history].sort((a, b) => b.date.localeCompare(a.date)).map(row => <View key={row.date} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
            <Text style={{ color: '#334155' }}>{row.date}</Text><Text style={{ color: '#0f766e', fontWeight: '800' }}>{number(row.accepted_orders)}</Text>
          </View>)}
      </View>
    </>}
  </View>;
}
