// Register background tasks and notification handling before Expo Router loads routes.
import '../tasks/live-location';

import { Stack } from 'expo-router';

export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
