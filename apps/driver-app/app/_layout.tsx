import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
// Register background tasks before Expo Router loads routes.
import '../tasks/live-location';
import { Stack } from 'expo-router';
import { supabase } from '../lib/supabase';

export default function RootLayout() {
  useEffect(() => {
    if (!supabase) return;
    const syncRefresh = (state: AppStateStatus) => {
      if (state === 'active') void supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    };
    syncRefresh(AppState.currentState);
    const subscription = AppState.addEventListener('change', syncRefresh);
    return () => { subscription.remove(); supabase.auth.stopAutoRefresh(); };
  }, []);
  return <Stack screenOptions={{ headerShown: false }} />;
}
