import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
// Register background tasks before Expo Router loads routes.
import '../tasks/live-location';
import { Stack } from 'expo-router';
import { supabase } from '../lib/supabase';

export default function RootLayout() {
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const syncRefresh = (state: AppStateStatus | null | undefined) => {
      if (state === 'active') void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    };
    syncRefresh(AppState.currentState);
    const subscription = AppState.addEventListener('change', syncRefresh);
    return () => { subscription.remove(); void client.auth.stopAutoRefresh(); };
  }, []);
  return <Stack screenOptions={{ headerShown: false }} />;
}
