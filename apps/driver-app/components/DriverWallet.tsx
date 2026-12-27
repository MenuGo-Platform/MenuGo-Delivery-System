import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { formatSyp } from '@delivery/shared';
import { supabase } from '../lib/supabase';

type WalletEntry = {
  id: string;
  amount_syp: number;
  balance_delta_syp: number;
  entry_type: string;
  note: string | null;
  created_at: string;
};

type WalletData = {
  earnings_balance_syp: number;
  cash_due_syp: number;
  history: WalletEntry[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function parseWallet(value: unknown): WalletData | null {
  const record = asRecord(value);
  if (!record) return null;
  const history = Array.isArray(record.history)
    ? record.history.flatMap((item): WalletEntry[] => {
        const entry = asRecord(item);
        if (!entry || (typeof entry.id !== 'string' && typeof entry.id !== 'number') || typeof entry.entry_type !== 'string' || typeof entry.created_at !== 'string') return [];
        return [{
          id: String(entry.id),
          amount_syp: asNumber(entry.amount_syp),
          balance_delta_syp: asNumber(entry.balance_delta_syp),
          entry_type: entry.entry_type,
          note: typeof entry.note === 'string' ? entry.note : null,
          created_at: entry.created_at,
        }];
      })
    : [];
  return {
    earnings_balance_syp: asNumber(record.earnings_balance_syp),
    cash_due_syp: asNumber(record.cash_due_syp),
    history,
  };
}

function entryLabel(entryType: string): string {
  if (entryType === 'driver_earning') return 'إضافة أرباح';
  if (entryType === 'driver_payment') return 'دفعة أرباح';
  if (entryType === 'driver_cash_collection') return 'تحصيل نقدي';
  if (entryType === 'cash_remittance') return 'تسليم عهدة نقدية';
  return entryType.replace(/_/g, ' ');
}

export default function DriverWallet() {
  const [wallet, setWallet] = useState<WalletData | null>(null);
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
      const { data, error: rpcError } = await supabase.rpc('driver_get_wallet');
      if (rpcError) {
        setWallet(null);
        setError('تعذر تحميل بيانات المحفظة. حاول مرة أخرى.');
      } else {
        const parsed = parseWallet(data);
        if (!parsed) {
          setWallet(null);
          setError('تعذر قراءة بيانات المحفظة.');
        } else {
          setWallet(parsed);
        }
      }
    } catch {
      setWallet(null);
      setError('تعذر الاتصال بالخادم لتحميل المحفظة.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return <View style={{ gap: 14 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <View>
        <Text style={{ fontSize: 20, fontWeight: '800', color: '#102a2a' }}>محفظتي</Text>
        <Text style={{ color: '#64748b', marginTop: 4 }}>ملخص الأرباح والعهدة النقدية</Text>
      </View>
      <TouchableOpacity disabled={refreshing || loading} onPress={() => void load(true)} style={{ backgroundColor: '#e6f4f1', padding: 10, borderRadius: 10 }}>
        <Text style={{ color: '#0f766e', fontWeight: '700' }}>{refreshing ? 'جارٍ التحديث' : 'تحديث'}</Text>
      </TouchableOpacity>
    </View>
    {loading ? <View style={{ padding: 24, alignItems: 'center' }}><ActivityIndicator size="large" color="#0f766e"/><Text style={{ color: '#64748b', marginTop: 10 }}>جارٍ تحميل المحفظة...</Text></View> : error ? <View style={{ padding: 16, backgroundColor: '#fff1f2', borderRadius: 12 }}><Text style={{ color: '#be123c' }}>{error}</Text><TouchableOpacity onPress={() => void load()} style={{ marginTop: 12 }}><Text style={{ color: '#0f766e', fontWeight: '700' }}>إعادة المحاولة</Text></TouchableOpacity></View> : wallet && <>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, backgroundColor: '#e6f4f1', padding: 16, borderRadius: 14 }}>
          <Text style={{ color: '#475569' }}>الأرباح المستحقة</Text>
          <Text style={{ color: '#0f766e', fontSize: 22, fontWeight: '800', marginTop: 7 }}>{formatSyp(wallet.earnings_balance_syp)}</Text>
        </View>
        <View style={{ flex: 1, backgroundColor: '#eff6ff', padding: 16, borderRadius: 14 }}>
          <Text style={{ color: '#475569' }}>العهدة النقدية</Text>
          <Text style={{ color: '#1d4ed8', fontSize: 22, fontWeight: '800', marginTop: 7 }}>{formatSyp(wallet.cash_due_syp)}</Text>
        </View>
      </View>
      <View style={{ backgroundColor: '#fff', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: '#102a2a', marginBottom: 10 }}>آخر الحركات المالية</Text>
        {wallet.history.length === 0 ? <Text style={{ color: '#64748b', paddingVertical: 14, textAlign: 'center' }}>لا توجد حركات مالية مسجلة حتى الآن.</Text> :
          wallet.history.map(entry => <View key={entry.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
              <Text style={{ color: '#334155', fontWeight: '700', flex: 1 }}>{entry.note || entryLabel(entry.entry_type)}</Text>
              <Text style={{ color: entry.balance_delta_syp >= 0 ? '#0f766e' : '#b91c1c', fontWeight: '800' }}>{formatSyp(entry.balance_delta_syp)}</Text>
            </View>
            <Text style={{ color: '#94a3b8', fontSize: 12 }}>{new Date(entry.created_at).toLocaleString()}</Text>
          </View>)}
      </View>
      <Text style={{ color: '#64748b', fontSize: 12 }}>المحفظة للعرض فقط. طلب السحب غير متاح من تطبيق السائق حالياً.</Text>
    </>}
  </View>;
}
