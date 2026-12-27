import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { supabase } from '../lib/supabase';

/** Must stay registered from the app entry/layout, not only from a route screen. */
export const LIVE_LOCATION_TASK = 'delivery-driver-live-location';

type LiveLocationTaskData = {
  locations?: Location.LocationObject[];
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

if (!TaskManager.isTaskDefined(LIVE_LOCATION_TASK)) {
  TaskManager.defineTask<LiveLocationTaskData>(LIVE_LOCATION_TASK, async ({ data, error }) => {
    if (error || !supabase) return;

    const locations = (data as LiveLocationTaskData | undefined)?.locations ?? [];
    const latest = locations[locations.length - 1];
    if (!latest) return;

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) return;

      const { data: driverData, error: driverError } = await supabase
        .from('drivers')
        .select('id')
        .eq('user_id', userData.user.id)
        .maybeSingle();
      if (driverError || !driverData) return;

      const { data: assignment, error: assignmentError } = await supabase
        .from('delivery_assignments')
        .select('id')
        .eq('driver_id', driverData.id)
        .eq('status', 'accepted')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (assignmentError || !assignment) return;

      await supabase.rpc('driver_publish_live_location', {
        p_assignment_id: assignment.id,
        p_latitude: latest.coords.latitude,
        p_longitude: latest.coords.longitude,
        p_accuracy_meters: latest.coords.accuracy ?? undefined,
        p_heading_degrees: latest.coords.heading !== null && latest.coords.heading >= 0
          ? latest.coords.heading
          : undefined,
        p_speed_mps: latest.coords.speed !== null && latest.coords.speed >= 0
          ? latest.coords.speed
          : undefined,
        p_recorded_at: new Date(latest.timestamp).toISOString(),
      });
    } catch {
      // Background location is best-effort; the server expires stale driver positions.
    }
  });
}
