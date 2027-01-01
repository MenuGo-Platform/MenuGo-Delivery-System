import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import type { Region } from 'react-native-maps';
import Constants from 'expo-constants';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  KeyboardAvoidingView,
  SafeAreaView,
  ScrollView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { formatSyp, parseSypAmount, normalizeDigits } from '@delivery/shared';
import { supabase } from '../lib/supabase';
import { LIVE_LOCATION_TASK } from '../tasks/live-location';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

import DriverStatistics from '../components/DriverStatistics';

type DriverRecord = {
  id: string;
  vehicle_id?: string | null;
  approval_status: string;
  employment_status: string;
  availability_status: string;
  vehicles?: {
    vehicle_type?: string;
    make?: string | null;
    model?: string | null;
    color?: string | null;
    plate_number?: string | null;
  } | null;
};

type OrderSummary = {
  id: string;
  order_number: number;
  status: string;
  delivery_address_snapshot: Record<string, unknown> | string | null;
  delivery_fee_minor: number;
  driver_notes: string | null;
  general_order_notes?: string | null;
  restaurant_id: string | null;
  order_channel?: string;
  pickup_address_snapshot?: Record<string, unknown> | string | null;
  created_at: string;
};

type ActiveOrderContact = { available: boolean; customer?: { name: string | null; phone: string | null } };
type DriverNotification = { id: string; title: string; body: string; read_at: string | null; created_at: string; event_key: string | null; data: Record<string, unknown> | null };

function asRpcObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

type AssignmentCard = {
  id: string;
  status: 'offered' | 'accepted';
  offered_at: string;
  response_deadline: string | null;
  order: OrderSummary;
  restaurant: { name: string; address_line: string; city: string; phone?: string | null } | null;
  phoneDetails?: { contact_mode: string; request_description: string; expected_restaurant_amount_syp: number; quoted_restaurant_amount_syp: number | null; approval_status: string; workflow_status: string; restaurant_availability: string } | null;
  directDetails?: { item_description: string; purchase_required: boolean; purchase_amount_syp: number | null; purchase_status: string } | null;
  items: Array<{ product_name_snapshot: string; quantity: number }>;
};

const statusLabel: Record<string, string> = {
  pending: 'بانتظار مراجعة الإدارة',
  under_review: 'طلبك قيد المراجعة',
  approved: 'تم اعتماد حسابك',
  rejected: 'تم رفض الطلب',
  suspended: 'الحساب موقوف',
  offline: 'متوقف عن استقبال الطلبات',
  paused: 'متوقف مؤقتاً',
  available: 'متاح لاستقبال الطلبات',
  busy: 'لديك مهمة توصيل نشطة',
  placed: 'تم إنشاء الطلب',
  confirmed: 'أكد المطعم الطلب',
  preparing: 'قيد التحضير',
  ready: 'الطلب جاهز للاستلام',
  assigned: 'تم إسناد الطلب إليك',
  accepted: 'تم قبول مهمة التوصيل',
  heading_to_pickup: 'في الطريق إلى موقع الاستلام',
  arrived_at_pickup: 'وصلت إلى موقع الاستلام',
  picked_up: 'تم استلام الطلب من المطعم',
  heading_to_customer: 'في الطريق إلى العميل',
  arrived_at_customer: 'وصلت إلى موقع العميل',
  on_the_way: 'في الطريق إلى العميل',
  delivered: 'تم التسليم',
  delivery_failed: 'تعذر إتمام التسليم',
};

function addressText(value: OrderSummary['delivery_address_snapshot']): string {
  if (!value) return 'لم يُسجل عنوان التسليم';
  let data: Record<string, unknown> = {};
  if (typeof value === 'string') {
    try { data = JSON.parse(value) as Record<string, unknown>; } catch { return value; }
  } else data = value;
  const parts = [
    data.label,
    data.address_line,
    data.street,
    data.building,
    data.floor,
    data.apartment,
    data.city,
    data.area,
    data.delivery_notes,
    data.notes,
  ].filter((part) => typeof part === 'string' && part.trim());
  return parts.length ? parts.join('، ') : 'العنوان محفوظ ضمن تفاصيل الطلب';
}

function contactText(value: OrderSummary['delivery_address_snapshot']): string {
  if (!value) return 'بيانات الاتصال غير متاحة';
  let data: Record<string, unknown> = {};
  if (typeof value === 'string') { try { data = JSON.parse(value) as Record<string, unknown>; } catch { return ''; } }
  else data = value;
  return [data.contact_name, data.contact_phone].filter((part) => typeof part === 'string' && part.trim()).join(' · ');
}

function vehicleText(vehicle: DriverRecord['vehicles']): string {
  if (!vehicle) return 'لم تُسجل مركبة';
  return [vehicle.vehicle_type, vehicle.model, vehicle.color, vehicle.plate_number]
    .filter(Boolean).join(' · ');
}

function snapshotCoordinates(value: OrderSummary['delivery_address_snapshot']): { latitude: number; longitude: number } | null {
  if (!value) return null;
  let data: Record<string, unknown> = {};
  if (typeof value === 'string') { try { data = JSON.parse(value) as Record<string, unknown>; } catch { return null; } }
  else data = value;
  const lat = Number(data.latitude ?? data.lat ?? data.latitud);
  const lng = Number(data.longitude ?? data.lng ?? data.lon ?? data.long);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? { latitude: lat, longitude: lng } : null;
}

export default function HomeScreen() {
  const [session, setSession] = useState<Session | null>(null);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('');
  const [governorate, setGovernorate] = useState('');
  const [governorates, setGovernorates] = useState<Array<{ name_ar: string }>>([]);
  const [recoveryStep, setRecoveryStep] = useState<'phone' | 'otp' | 'new_password'>('phone');
  const [recoverySessionId, setRecoverySessionId] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryProof, setRecoveryProof] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [registrationStep, setRegistrationStep] = useState<'details' | 'otp'>('details');
  const [registrationSessionId, setRegistrationSessionId] = useState('');
  const [registrationCode, setRegistrationCode] = useState('');
  const [vehicleType, setVehicleType] = useState<'bicycle'|'motorcycle'|'car'|'van'|'other'>('car');
  const [plateNumber, setPlateNumber] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'recover'>('login');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [driver, setDriver] = useState<DriverRecord | null>(null);
  const [applicationStatus, setApplicationStatus] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<AssignmentCard[]>([]);
  const [secondsNow, setSecondsNow] = useState(Date.now());
  const [phoneQuoteAmount, setPhoneQuoteAmount] = useState('');
  const [directPurchaseAmount, setDirectPurchaseAmount] = useState('');
  const [pushRegistrationStatus, setPushRegistrationStatus] = useState('يتم إعداد إشعارات الهاتف تلقائياً بعد تسجيل الدخول.');
  const [pushPermissionGranted, setPushPermissionGranted] = useState<boolean | null>(null);
  const [systemAdminMessages, setSystemAdminMessages] = useState<DriverNotification[]>([]);
  const [messagesVisible, setMessagesVisible] = useState(false);
  const [highlightedMessageEventKey, setHighlightedMessageEventKey] = useState<string | null>(null);
  const [governoratePickerVisible, setGovernoratePickerVisible] = useState(false);
  const [profileGovernoratePickerVisible, setProfileGovernoratePickerVisible] = useState(false);
  const [dashboardLoadError, setDashboardLoadError] = useState<string | null>(null);
  const pushRegistrationInFlight = useRef(false);
  const [profileVisible, setProfileVisible] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileCity, setProfileCity] = useState('');
  const [profileGovernorate, setProfileGovernorate] = useState('');
  const [profileOriginal, setProfileOriginal] = useState<Record<string, string>>({});
  const [profileChangeStatus, setProfileChangeStatus] = useState<'pending' | 'approved' | 'rejected' | null>(null);
remove profile password and manufacturer state  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleColor, setVehicleColor] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarSelectionNotice, setAvatarSelectionNotice] = useState('');

  const loadDashboard = useCallback(async (userId: string) => {
    if (!supabase) return;
    const { data: driverData, error: driverError } = await supabase
      .from('drivers')
      .select('id,vehicle_id,approval_status,employment_status,availability_status,vehicles(vehicle_type,make,model,color,plate_number)')
      .eq('user_id', userId)
      .maybeSingle();

    if (driverError) {
      setDashboardLoadError('تعذر تحميل ملف السائق من الخادم. تحقق من الاتصال ثم أعد المحاولة.');
      setMessage(driverError.message);
      return;
    }
    setDashboardLoadError(null);

    if (!driverData) {
      setDriver(null);
      setAssignments([]);
      const { data: application } = await supabase
        .from('driver_applications')
        .select('status')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      setApplicationStatus(application?.status ?? null);
      return;
    }

    setDriver(driverData as DriverRecord);
    setApplicationStatus(null);

    const { data: assignmentRows, error: assignmentError } = await supabase
      .from('delivery_assignments')
      .select('id,status,offered_at,response_deadline,order_id')
      .eq('driver_id', driverData.id)
      .in('status', ['offered', 'accepted'])
      .order('created_at', { ascending: false });

    if (assignmentError) {
      setMessage(assignmentError.message);
      return;
    }

    const cards: AssignmentCard[] = [];
    for (const assignment of assignmentRows ?? []) {
      const { data: order, error: orderError } = await supabase
        .from('orders')
        .select('id,order_number,status,delivery_address_snapshot,pickup_address_snapshot,delivery_fee_minor,driver_notes,general_order_notes,restaurant_id,created_at,order_channel')
        .eq('id', assignment.order_id)
        .maybeSingle();

      if (orderError || !order) continue;

      const [{ data: restaurant }, { data: items }, { data: phoneDetails }, { data: directDetails }] = await Promise.all([
        order.restaurant_id ? supabase.from('restaurants').select('name,address_line,city,phone').eq('id', order.restaurant_id).maybeSingle() : Promise.resolve({ data: null }),
        supabase.from('order_items').select('product_name_snapshot,quantity').eq('order_id', order.id),
        supabase.from('phone_order_details').select('contact_mode,request_description,expected_restaurant_amount_syp,quoted_restaurant_amount_syp,approval_status,workflow_status,restaurant_availability').eq('order_id', order.id).maybeSingle(),
        supabase.from('direct_delivery_details').select('item_description,purchase_required,purchase_amount_syp,purchase_status').eq('order_id', order.id).maybeSingle(),
      ]);

      cards.push({
        id: assignment.id,
        status: assignment.status as 'offered' | 'accepted',
        offered_at: assignment.offered_at,
        response_deadline: assignment.response_deadline,
        order: order as OrderSummary,
        restaurant,
        phoneDetails: phoneDetails ?? null,
        directDetails: directDetails ?? null,
        items: items ?? [],
      });
    }
    setAssignments(cards);
  }, []);


  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void (async () => {
      const { data, error } = await supabase.from('governorates' as any).select('name_ar').eq('is_active', true).order('sort_order');
      if (!active) return;
      if (error) setMessage('تعذر تحميل قائمة المحافظات. حاول تحديث التطبيق.');
      else setGovernorates((data ?? []) as unknown as Array<{ name_ar: string }>);
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const applyRegistrationIntent = (url: string | null | undefined) => {
      if (!url) return;
      try {
        const parsed = new URL(url);
        if (parsed.searchParams.get('mode') === 'register' || parsed.pathname.toLowerCase().includes('register')) {
          setAuthMode('register');
        }
      } catch { /* Ignore malformed external links. */ }
    };
    void Linking.getInitialURL().then(applyRegistrationIntent);
    const subscription = Linking.addEventListener('url', event => applyRegistrationIntent(event.url));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setDriver(null);
        setAssignments([]);
        setApplicationStatus(null);
        setMessagesVisible(false);
        setDashboardLoadError(null);
        setLoading(false);
      } else if (event === 'SIGNED_IN') {
        setLoading(true);
        setDriver(null);
        setAssignments([]);
        setApplicationStatus(null);
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (data.session) setLoading(true);
      else setLoading(false);
    }).catch(() => {
      if (!active) return;
      setLoading(false);
      setMessage('تعذر استعادة جلسة تسجيل الدخول. حاول تسجيل الدخول مجدداً.');
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user.id) {
      setProfileName(''); setProfilePhone(''); setProfileCity(''); setProfileGovernorate(''); setProfileOriginal({}); setProfileChangeStatus(null);
      setVehicleModel(''); setVehicleColor('');
      setProfileVisible(false);
      return;
    }
    let active = true;
    const loadProfile = async () => {
      const { data } = await supabase!.from('profiles').select('full_name,phone,avatar_url').eq('id', session.user.id).maybeSingle();
      if (!active) return;
      const { data: vehicle } = await supabase!.from('drivers').select('vehicles(vehicle_type,plate_number,model,color)').eq('user_id', session.user.id).maybeSingle();
      if (!active) return;
      const { data: application } = await supabase!.from('driver_applications') .select('city,governorate,vehicle_type,vehicle_plate_number,vehicle_model,vehicle_color').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
      const { data: pendingRequest } = await supabase!.from('driver_profile_change_requests').select('status').eq('user_id', session.user.id).eq('status', 'pending').order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!active) return;
      const currentVehicle = vehicle?.vehicles as { vehicle_type?: 'bicycle'|'motorcycle'|'car'|'van'|'other'; plate_number?: string | null; make?: string | null; model?: string | null; color?: string | null } | null;
      const values = {
        full_name: data?.full_name ?? String(session.user.user_metadata?.full_name ?? ''),
        phone: data?.phone ?? session.user.phone ?? '', city: application?.city ?? '', governorate: application?.governorate ?? '',
        vehicle_type: currentVehicle?.vehicle_type ?? application?.vehicle_type ?? 'car', plate_number: currentVehicle?.plate_number ?? application?.vehicle_plate_number ?? '',
        model: currentVehicle?.model ?? application?.vehicle_model ?? '', color: currentVehicle?.color ?? application?.vehicle_color ?? '',
      };
      setProfileOriginal(values);
      setProfileName(values.full_name); setProfilePhone(values.phone); setProfileCity(values.city); setProfileGovernorate(values.governorate);
      setAvatarPreview(data?.avatar_url ?? null);
      setVehicleType(values.vehicle_type as 'bicycle'|'motorcycle'|'car'|'van'|'other');
      setPlateNumber(values.plate_number); setVehicleModel(values.model); setVehicleColor(values.color);
      setProfileChangeStatus(pendingRequest?.status === 'pending' ? 'pending' : null);
    };
    void loadProfile();
    return () => { active = false; };
  }, [session?.user.id]);

  useEffect(() => {
    if (!supabase || !session?.user.id) {
      setSystemAdminMessages([]);
      setDriverNotificationPreferences({ push: false });
      return;
    }
    const userId = session.user.id;
    let active = true;
    const refreshNotifications = async () => {
      const { data, error } = await supabase!.from('notifications')
        .select('id,title,body,read_at,created_at,event_key,data')
        .eq('user_id', userId).eq('channel', 'in_app')
        .order('created_at', { ascending: false }).limit(100);
      if (!active) return;
      if (error) {
        setMessage('تعذر تحديث صندوق الرسائل. تحقق من الاتصال ثم أعد المحاولة.');
        return;
      }
      setSystemAdminMessages((data ?? []) as DriverNotification[]);
    };
    void refreshNotifications();
    const notificationChannel = supabase.channel(`driver-notifications-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => { void refreshNotifications(); })
      .subscribe();
    return () => { active = false; void supabase!.removeChannel(notificationChannel); };
  }, [session?.user.id]);

  useEffect(() => {
    let active = true;
    const openNotificationTarget = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const data = response.notification.request.content.data as Record<string, unknown> | undefined;
      if (!data) return;
      const eventKey = typeof data.event_key === 'string' ? data.event_key : null;
      const isMessage = Boolean(eventKey?.startsWith('admin_message:') || eventKey?.startsWith('system_message:')
        || data.audience === 'all_drivers' || data.audience === 'single_driver'
        || typeof data.notification_id === 'string');
      if (!isMessage) return;
      setHighlightedMessageEventKey(eventKey);
      setMessagesVisible(true);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(openNotificationTarget);
    void Notifications.getLastNotificationResponseAsync()
      .then(response => { if (active) openNotificationTarget(response); })
      .catch(() => undefined);
    return () => { active = false; subscription.remove(); };
  }, []);

remove scroll-to-inline-inbox effect  async function markDriverNotificationRead(notificationId: string) {
    if (!supabase || !session?.user.id) return;
    const readAt = new Date().toISOString();
    const { error } = await supabase.from('notifications').update({ read_at: readAt })
      .eq('id', notificationId).eq('user_id', session.user.id).eq('channel', 'in_app');
    if (!error) setSystemAdminMessages(items => items.map(item => item.id === notificationId ? { ...item, read_at: readAt } : item));
  }

remove push opt-in RPC  useEffect(() => {
    if (!session?.user.id) return;
    let active = true;
    const refresh = async (initial = false) => {
      if (!active) return;
      if (initial) setLoading(true);
      try {
        await loadDashboard(session.user.id);
      } catch (error) {
        if (active) setDashboardLoadError(error instanceof Error
          ? 'تعذر تحميل بيانات الحساب من الخادم.' : 'حدث خطأ غير متوقع أثناء تحميل بيانات الحساب.');
      } finally {
        if (active && initial) setLoading(false);
      }
    };
    void refresh(true);
    // Polling keeps offers refreshed even when a device temporarily misses realtime events.
    const poll = setInterval(() => { void refresh(false); }, 10000);
    const clock = setInterval(() => setSecondsNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [session?.user.id, loadDashboard]);

  useEffect(() => {
    if (!supabase || !session?.user.id) {
      setPushPermissionGranted(null);
      return;
    }
    let active = true;
    const register = async () => {
      if (active) await enablePushNotifications();
    };
    void register();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void register();
    });
    return () => { active = false; subscription.remove(); };
  }, [session?.user.id]);

  // The location lifecycle below keeps an available driver visible to operations
  // and shares assignment-specific coordinates with the customer only during delivery.

  const activeAssignment = useMemo(
    () => assignments.find((item) => item.status === 'accepted') ?? null,
    [assignments],
  );
  const offeredAssignments = useMemo(
    () => assignments.filter((item) => item.status === 'offered'),
    [assignments],
  );

  useEffect(() => {
    setDeliveryProof(null);
    setDeliveryOtp('');
  }, [activeAssignment?.id]);

  const [liveTrackingStatus, setLiveTrackingStatus] = useState('بانتظار مهمة توصيل نشطة');
  const [activeOrderContact, setActiveOrderContact] = useState<ActiveOrderContact | null>(null);
  const [driverMapPosition, setDriverMapPosition] = useState<{ latitude: number; longitude: number } | null>(null);
  const driverMapRef = useRef<MapView | null>(null);
  const [failureReason, setFailureReason] = useState('تعذر الوصول إلى العميل');
  const [deliveryOtp, setDeliveryOtp] = useState('');
  const [deliveryProof, setDeliveryProof] = useState<{ uri: string; mimeType: string } | null>(null);

  useEffect(() => {
    setDeliveryProof(null);
    setDeliveryOtp('');
  }, [activeAssignment?.id]);

  useEffect(() => {
    if (!supabase || !activeAssignment?.id) { setActiveOrderContact(null); return; }
    let active = true;
    const refreshContact = async () => {
      const { data, error } = await supabase!.rpc('get_active_order_contact', {
        p_order_id: activeAssignment.order.id,
      });
      if (!active) return;
      if (error) { setActiveOrderContact(null); return; }
      setActiveOrderContact((data ?? null) as ActiveOrderContact | null);
    };
    void refreshContact();
    const timer = setInterval(() => { void refreshContact(); }, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [activeAssignment?.id, activeAssignment?.order.id]);


  // While available, publish the driver's work location for the manager.
  // After accepting an assignment, publish to the assignment-specific customer feed.
  // The background task makes the same distinction when the app is not foregrounded.
  useEffect(() => {
    const client = supabase;
    const availableForDispatch = driver?.approval_status === 'approved'
      && driver?.employment_status === 'active'
      && driver?.availability_status === 'available';
    const assignmentId = activeAssignment?.id ?? null;
    if (!client || !session?.user.id || (!assignmentId && !availableForDispatch)) {
      void Location.stopLocationUpdatesAsync(LIVE_LOCATION_TASK).catch(() => undefined);
      setLiveTrackingStatus('التتبع متوقف — لست في الدوام ولا توجد مهمة نشطة');
      return;
    }
    let cancelled = false;
    let watcher: Location.LocationSubscription | null = null;
    const start = async () => {
      try {
        const servicesEnabled = await Location.hasServicesEnabledAsync();
        if (!servicesEnabled) {
          setLiveTrackingStatus('خدمة GPS مغلقة في الهاتف — فعّل الموقع من إعدادات الجهاز');
          return;
        }
        let foreground = await Location.getForegroundPermissionsAsync();
        if (foreground.status !== 'granted') foreground = await Location.requestForegroundPermissionsAsync();
        if (foreground.status !== 'granted') {
          setLiveTrackingStatus('تعذر تحديث الموقع: إذن الموقع أثناء الاستخدام غير ممنوح');
          return;
        }
        const publish = async (position: Location.LocationObject) => {
          if (cancelled || !client) return;
          if (assignmentId) {
            setDriverMapPosition({ latitude: position.coords.latitude, longitude: position.coords.longitude });
            const { data, error } = await client.rpc('driver_publish_live_location', {
              p_assignment_id: assignmentId,
              p_latitude: position.coords.latitude,
              p_longitude: position.coords.longitude,
              p_accuracy_meters: position.coords.accuracy ?? undefined,
              p_heading_degrees: position.coords.heading !== null && position.coords.heading >= 0 ? position.coords.heading : undefined,
              p_speed_mps: position.coords.speed !== null && position.coords.speed >= 0 ? position.coords.speed : undefined,
              p_recorded_at: new Date(position.timestamp).toISOString(),
            });
            if (!cancelled) {
              const result = asRpcObject(data);
              if (error) setLiveTrackingStatus(`تعذر إرسال موقع الطلب إلى Supabase: ${error.message}`);
              else if (result?.ok === false && result.reason === 'location_rate_limited') setLiveTrackingStatus('الموقع حديث بالفعل — جارٍ انتظار التحديث التالي');
              else if (result?.ok === false) setLiveTrackingStatus(`لم يُحفظ موقع الطلب: ${String(result.reason || 'سبب غير معروف')}`);
              else setLiveTrackingStatus(`موقع الطلب يُحدّث · آخر إرسال ${new Date().toLocaleTimeString('ar-u-nu-latn')}`);
            }
          } else {
            const { error } = await client.rpc('driver_record_dispatch_location', {
              p_latitude: position.coords.latitude,
              p_longitude: position.coords.longitude,
              p_accuracy_meters: position.coords.accuracy ?? undefined,
              p_heading_degrees: position.coords.heading !== null && position.coords.heading >= 0 && position.coords.heading < 360 ? position.coords.heading : undefined,
              p_speed_mps: position.coords.speed !== null && position.coords.speed >= 0 ? position.coords.speed : undefined,
            });
            if (!cancelled) {
              if (error) setLiveTrackingStatus(`تعذر مشاركة موقع الدوام مع الإدارة: ${error.message}`);
              else setLiveTrackingStatus(`موقعك ظاهر للإدارة أثناء الدوام · آخر إرسال ${new Date().toLocaleTimeString('ar-u-nu-latn')}`);
            }
          }
        };
        const trackingAccuracy = assignmentId ? Location.Accuracy.High : Location.Accuracy.Balanced;
        const initial = await Location.getCurrentPositionAsync({ accuracy: trackingAccuracy });
        await publish(initial);
        let background = await Location.getBackgroundPermissionsAsync();
        if (background.status !== 'granted') background = await Location.requestBackgroundPermissionsAsync();
        if (background.status === 'granted') {
          const running = await Location.hasStartedLocationUpdatesAsync(LIVE_LOCATION_TASK);
          if (!running) await Location.startLocationUpdatesAsync(LIVE_LOCATION_TASK, {
            accuracy: trackingAccuracy,
            timeInterval: assignmentId ? 15000 : 30000,
            distanceInterval: assignmentId ? 20 : 50,
            pausesUpdatesAutomatically: false,
            showsBackgroundLocationIndicator: true,
            foregroundService: {
              notificationTitle: assignmentId ? 'تتبع مهمة التوصيل' : 'مشاركة موقعك أثناء الدوام',
              notificationBody: assignmentId
                ? 'يتم تحديث موقعك بدقة أعلى للعميل أثناء تنفيذ هذه المهمة، وللإدارة ضمن خريطة السائقين.'
                : 'يتم تحديث موقعك للإدارة ما دمت في حالة استقبال الطلبات.',
              notificationColor: '#0f766e',
            },
          });
          if (!cancelled) setLiveTrackingStatus(assignmentId
            ? 'التتبع الدقيق نشط للعميل والإدارة في الواجهة والخلفية'
            : 'موقعك ظاهر للإدارة في الواجهة والخلفية أثناء الدوام');
        } else {
          watcher = await Location.watchPositionAsync({
            accuracy: trackingAccuracy,
            timeInterval: assignmentId ? 10000 : 15000,
            distanceInterval: assignmentId ? 15 : 25,
          }, (position) => { void publish(position); });
          if (!cancelled) setLiveTrackingStatus(assignmentId
            ? 'التتبع نشط أثناء استخدام التطبيق فقط — إذن الخلفية غير ممنوح'
            : 'موقعك ظاهر للإدارة أثناء استخدام التطبيق فقط — إذن الخلفية غير ممنوح');
        }
      } catch {
        if (!cancelled) setLiveTrackingStatus('تعذر تحديث الموقع حالياً — تحقق من GPS والإنترنت');
      }
    };
    void start();
    return () => {
      cancelled = true;
      watcher?.remove();
      void Location.stopLocationUpdatesAsync(LIVE_LOCATION_TASK).catch(() => undefined);
    };
  }, [session?.user.id, driver?.approval_status, driver?.employment_status, driver?.availability_status, activeAssignment?.id]);

  const expiryRequests = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!supabase || !session?.user.id) return;
    const expired = offeredAssignments.filter((item) =>
      item.response_deadline
      && new Date(item.response_deadline).getTime() <= Date.now()
      && !expiryRequests.current.has(item.id)
    );
    for (const item of expired) {
      expiryRequests.current.add(item.id);
      void supabase.rpc('driver_respond_to_assignment', {
        p_assignment_id: item.id,
        p_accept: false,
      }).then(async ({ error }) => {
        if (error) expiryRequests.current.delete(item.id);
        else await loadDashboard(session.user.id);
      });
    }
  }, [offeredAssignments, session?.user.id, loadDashboard]);

remove separate admin push test flow  async function enablePushNotifications(): Promise<boolean> {
    if (!supabase || !session?.user.id || pushRegistrationInFlight.current) return false;
    pushRegistrationInFlight.current = true;
    try {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('driver-tasks', {
          name: 'إشعارات MenuGo للطلبات والرسائل',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          vibrationPattern: [0, 250, 250, 250],
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        });
      }
      let permission = await Notifications.getPermissionsAsync();
      if (permission.status !== 'granted' && permission.canAskAgain) {
        permission = await Notifications.requestPermissionsAsync();
      }
      if (permission.status !== 'granted') {
        setPushPermissionGranted(false);
        setPushRegistrationStatus(permission.canAskAgain
          ? 'إذن الإشعارات لم يُمنح بعد. سيطلبه النظام حتى تصلك الطلبات والرسائل.'
          : 'إشعارات التطبيق محظورة من إعدادات الهاتف. افتح إعدادات التطبيق وفعّل السماح بالإشعارات.');
        return false;
      }
      setPushPermissionGranted(true);
      const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID
        || Constants.easConfig?.projectId
        || Constants.expoConfig?.extra?.eas?.projectId;
      if (!projectId) {
        setPushRegistrationStatus('معرّف مشروع الإشعارات غير مضبوط في إعدادات التطبيق.');
        return false;
      }
      const token = await Notifications.getExpoPushTokenAsync({ projectId });
      if (!token.data || !/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token.data)) {
        setPushRegistrationStatus('لم يُرجع مزود الإشعارات رمز جهاز صالحاً. تحقق من إعدادات Expo/Firebase.');
        return false;
      }
      const { error } = await supabase.rpc('register_my_push_token', {
        p_token: token.data,
        p_platform: Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : 'other',
      });
      if (error) {
        setPushRegistrationStatus(`تعذر تسجيل جهاز الإشعارات لدى الخادم: ${error.message}`);
        return false;
      }
      setPushRegistrationStatus('إشعارات الهاتف مهيأة ومسجلة تلقائياً لهذا الجهاز.');
      return true;
    } catch (error) {
      setPushRegistrationStatus(error instanceof Error ? error.message : 'تعذر إعداد إشعارات الهاتف. أعد المحاولة من الملف الشخصي.');
      return false;
    } finally {
      pushRegistrationInFlight.current = false;
    }
  }

  async function authenticateDriver() {
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة.'); return; }
    if (!/^\+[1-9]\d{7,14}$/.test(phone.trim())) { setMessage('أدخل رقم الهاتف مع رمز الدولة، مثل +963...'); return; }
    if (authMode === 'recover') {
      if (recoveryStep === 'phone') {
        setBusy(true); setMessage('جارٍ إرسال رمز استعادة كلمة المرور إلى واتساب...');
        const { data, error } = await supabase.functions.invoke('driver-whatsapp-otp', {
          body: { action: 'send', purpose: 'password_recovery', phone: phone.trim() },
        });
        setBusy(false);
        if (error || data?.sent !== true || typeof data?.session_id !== 'string') {
          setMessage(data?.error || error?.message || 'تعذر إرسال رمز واتساب. حاول لاحقاً.'); return;
        }
        setRecoverySessionId(data.session_id); setRecoveryCode(''); setRecoveryStep('otp');
        setMessage('أرسلنا رمز التحقق إلى واتساب. أدخله للمتابعة.'); return;
      }
      if (recoveryStep === 'otp') {
        if (!recoverySessionId || !/^\d{4,8}$/.test(recoveryCode.trim())) {
          setMessage('أدخل رمز واتساب المكوّن من 4 إلى 8 أرقام.'); return;
        }
        setBusy(true); setMessage('جارٍ التحقق من الرمز...');
        const { data, error } = await supabase.functions.invoke('driver-whatsapp-otp', {
          body: { action: 'verify', session_id: recoverySessionId, code: recoveryCode.trim() },
        });
        setBusy(false);
        if (error || data?.verified !== true || typeof data?.proof !== 'string') {
          setMessage(data?.error || data?.reason || error?.message || 'رمز التحقق غير صحيح أو انتهت صلاحيته.'); return;
        }
        setRecoveryProof(data.proof); setRecoveryStep('new_password');
        setMessage('تم التحقق من رقم الهاتف. أدخل كلمة المرور الجديدة.'); return;
      }
      if (newPassword.length < 8 || newPassword !== confirmPassword) {
        setMessage('أدخل كلمة مرور جديدة من 8 أحرف على الأقل وأعد كتابتها بشكل مطابق.'); return;
      }
      if (!recoveryProof) { setMessage('انتهت جلسة التحقق. ابدأ الاستعادة من جديد.'); setRecoveryStep('phone'); return; }
      setBusy(true); setMessage('جارٍ تحديث كلمة المرور...');
      const { data, error } = await supabase.functions.invoke('driver-whatsapp-otp', {
        body: { action: 'reset_password', proof: recoveryProof, new_password: newPassword },
      });
      setBusy(false);
      if (error || data?.reset !== true) { setMessage(data?.error || error?.message || 'تعذر تحديث كلمة المرور.'); return; }
      setPassword(''); setNewPassword(''); setConfirmPassword(''); setRecoveryProof('');
      setRecoverySessionId(''); setRecoveryCode(''); setRecoveryStep('phone'); setAuthMode('login');
      setMessage('تم تحديث كلمة المرور. يمكنك تسجيل الدخول الآن برقم هاتفك وكلمة المرور الجديدة.');
      return;
    }
    if (password.length < 8) { setMessage('كلمة المرور يجب ألا تقل عن 8 أحرف.'); return; }
    if (authMode === 'register') {
      if (registrationStep === 'otp') {
        setMessage('أدخل رمز واتساب في الخانة المخصصة ثم اضغط تأكيد الرمز.');
        return;
      }
      if (!fullName.trim() || !governorate.trim() || !city.trim() || !plateNumber.trim() || !vehicleModel.trim() || !vehicleColor.trim()) { setMessage('أدخل الاسم والمحافظة والبلدة ورقم المركبة وطرازها ولونها.'); return; }
      if (password !== confirmPassword) { setMessage('كلمتا المرور غير متطابقتين.'); return; }
      setBusy(true); setMessage('');
      const { data, error } = await supabase.functions.invoke('driver-whatsapp-otp', {
        body: { action: 'send', purpose: 'driver_registration', phone: phone.trim() },
      });
      setBusy(false);
      if (error || !data?.sent || typeof data?.session_id !== 'string') {
        setMessage(data?.error || error?.message || 'تعذر إرسال رمز واتساب. حاول لاحقاً.');
        return;
      }
      setRegistrationSessionId(data.session_id);
      setRegistrationCode('');
      setRegistrationStep('otp');
      setMessage('أرسلنا رمز التحقق إلى واتساب. أدخل الرمز الذي وصلك لإكمال التسجيل.');
      return;
    }
    setBusy(true); setMessage('');
    const { error } = await supabase.auth.signInWithPassword({ phone: phone.trim(), password });
    setBusy(false); setMessage(error ? error.message : 'تم تسجيل الدخول. يبقى استقبال المهام مشروطاً بموافقة الإدارة.');
  }

  async function resendDriverRegistrationCode() {
    if (!supabase) return;
    setBusy(true); setMessage('جارٍ إرسال رمز واتساب جديد...');
    const { data, error } = await supabase.functions.invoke('driver-whatsapp-otp', {
      body: { action: 'send', purpose: 'driver_registration', phone: phone.trim() },
    });
    setBusy(false);
    if (error || !data?.sent || typeof data?.session_id !== 'string') {
      setMessage(data?.error || error?.message || 'تعذر إرسال رمز جديد. انتظر قليلاً ثم حاول مجدداً.');
      return;
    }
    setRegistrationSessionId(data.session_id);
    setRegistrationCode('');
    setMessage('تم إرسال رمز جديد إلى واتساب. استخدم أحدث رمز وصلك.');
  }

  async function verifyDriverRegistration() {
    if (!supabase || !registrationSessionId) { setMessage('اطلب رمز تحقق جديداً أولاً.'); return; }
    if (!/^\d{4,8}$/.test(registrationCode.trim())) { setMessage('أدخل رمز واتساب المكوّن من 4 إلى 8 أرقام.'); return; }
    if (!fullName.trim() || !governorate.trim() || !city.trim() || !plateNumber.trim()
      || !vehicleModel.trim() || !vehicleColor.trim() || password.length < 8 || password !== confirmPassword) {
      setMessage('راجع بيانات التسجيل والمركبة وكلمتي المرور قبل المتابعة.'); return;
    }
    setBusy(true); setMessage('جارٍ التحقق من الرمز...');
    const verification = await supabase.functions.invoke('driver-whatsapp-otp', {
      body: { action: 'verify', session_id: registrationSessionId, code: registrationCode.trim() },
    });
    if (verification.error || verification.data?.verified !== true || typeof verification.data?.proof !== 'string') {
      setBusy(false);
      setMessage(verification.data?.error || verification.data?.reason || verification.error?.message || 'رمز التحقق غير صحيح أو انتهت صلاحيته.');
      return;
    }
    setMessage('تم التحقق من الرقم. جارٍ إنشاء حساب السائق...');
    const registration = await supabase.functions.invoke('driver-whatsapp-otp', {
      body: {
        action: 'register', proof: verification.data.proof, phone: phone.trim(),
        full_name: fullName.trim(), governorate: governorate.trim(), city: city.trim(), password,
        vehicle_type: vehicleType, vehicle_plate_number: plateNumber.trim(),
        vehicle_model: vehicleModel.trim(), vehicle_color: vehicleColor.trim(),
      },
    });
    if (registration.error || registration.data?.registered !== true) {
      setBusy(false);
      setMessage(registration.data?.error || registration.error?.message || 'تم التحقق لكن تعذر إنشاء الحساب. اطلب رمزاً جديداً وحاول مجدداً.');
      return;
    }
    const login = await supabase.auth.signInWithPassword({ phone: phone.trim(), password });
    setBusy(false);
    setRegistrationSessionId(''); setRegistrationCode(''); setRegistrationStep('details');
    setConfirmPassword(''); setPassword(''); setAuthMode('login');
    setMessage(login.error
      ? 'تم إنشاء طلب تسجيلك بنجاح. سجّل الدخول الآن برقم الهاتف وكلمة المرور بعد اعتماد الحساب حسب إعدادات الإدارة.'
      : 'تم التحقق من رقمك وإرسال طلب انضمامك بنجاح. استقبال المهام متاح بعد موافقة الإدارة.');
  }

  async function chooseDriverPhoto() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setMessage('يرجى السماح بالوصول إلى الصور لاختيار صورة الملف الشخصي.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    setAvatarPreview(result.assets[0].uri);
    setAvatarSelectionNotice('تم اختيار الصورة للمعاينة. حفظها بشكل دائم يحتاج إضافة صلاحية آمنة لرفع صور الملفات الشخصية في التخزين.');
  }

  async function saveProfile() {
    if (!supabase || !session?.user.id) return;
    if (!profileName.trim()) { setMessage('أدخل الاسم الكامل.'); return; }
    if (!vehicleModel.trim() || !vehicleColor.trim()) { setMessage('أدخل طراز المركبة ولونها.'); return; }
    // Phone is immutable in profile requests until a verified Auth-phone change flow exists.
    const changes: Record<string, string> = {};
    const proposed: Record<string, string> = {
      full_name: profileName.trim(), governorate: profileGovernorate.trim(), city: profileCity.trim(),
      vehicle_type: vehicleType, plate_number: plateNumber.trim(),
      model: vehicleModel.trim(), color: vehicleColor.trim(),
    };
    for (const [key, value] of Object.entries(proposed)) {
      if (value !== (profileOriginal[key] ?? '')) changes[key] = value;
    }
    if (profileChangeStatus === 'pending' && Object.keys(changes).length) {
      setMessage('لديك طلب تعديل قيد المراجعة. انتظر قرار المدير قبل إرسال طلب جديد.'); return;
    }
    if (!Object.keys(changes).length) { setMessage('لا توجد تعديلات جديدة.'); return; }
    setProfileSaving(true); setMessage('');
    let notice = '';
    {
      const { error } = await supabase.rpc('submit_driver_profile_change_request', { p_changes: changes });
      if (error) { setProfileSaving(false); setMessage(`${notice}تعذر إرسال طلب التعديل: ${error.message}`); return; }
      setProfileChangeStatus('pending');
      notice += 'تم إرسال طلب تعديل بياناتك إلى الإدارة. ستبقى البيانات الحالية كما هي حتى موافقة المدير.';
    }
    setProfileSaving(false); setMessage(notice || 'تم حفظ التغييرات.');
  }


  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    if (driver && !activeAssignment) {
      // Prevent new offers from being sent to a driver who has signed out.
      await supabase.rpc('driver_set_availability', { p_available: false });
    }
    const { error } = await supabase.auth.signOut();
    setBusy(false);
    if (error) setMessage(error.message);
    else {
      setMessage('تم تسجيل الخروج.');
    }
  }

  async function focusDriverMapOnCurrentLocation() {
    try {
      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) { setMessage('فعّل GPS من إعدادات الهاتف ثم حاول مجدداً.'); return; }
      let permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== 'granted') permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') { setMessage('اسمح للتطبيق باستخدام الموقع أثناء الاستخدام.'); return; }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setDriverMapPosition(point);
      driverMapRef.current?.animateToRegion({ ...point, latitudeDelta: 0.012, longitudeDelta: 0.012 }, 500);
      setMessage('تم تحديد موقعك الحالي على الخريطة.');
    } catch (error) {
      setMessage(error instanceof Error ? `تعذر تحديد موقعك: ${error.message}` : 'تعذر تحديد موقعك. تحقق من GPS.');
    }
  }

  async function setAvailability(available: boolean) {
    if (!supabase) return;
    setBusy(true);
    setMessage('');
    if (available) {
      // Push is registered automatically at sign-in; shift changes only check location permission.
      try {
        const servicesEnabled = await Location.hasServicesEnabledAsync();
        if (!servicesEnabled) {
          setBusy(false);
          setMessage('فعّل خدمة الموقع GPS من إعدادات الهاتف أولاً، ثم اضغط بدء الدوام مرة أخرى.');
          return;
        }
        let permission = await Location.getForegroundPermissionsAsync();
        if (permission.status !== 'granted') permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status !== 'granted') {
          setBusy(false);
          setMessage('يجب السماح للتطبيق باستخدام الموقع أثناء الاستخدام حتى تتمكن من استقبال الطلبات.');
          return;
        }
        let backgroundPermission = await Location.getBackgroundPermissionsAsync();
        if (backgroundPermission.status !== 'granted') {
          backgroundPermission = await Location.requestBackgroundPermissionsAsync();
        }
        if (backgroundPermission.status !== 'granted') {
          setBusy(false);
          setMessage('لتظهر على خريطة الإدارة أثناء عمل التطبيق بالخلفية، يجب السماح بمشاركة الموقع دائماً أثناء الدوام.');
          return;
        }
      } catch (error) {
        setBusy(false);
        setMessage(error instanceof Error ? `تعذر فحص إعدادات الموقع: ${error.message}` : 'تعذر فحص إعدادات الموقع.');
        return;
      }
    }
    const { error } = await supabase.rpc('driver_set_availability', { p_available: available });
    setBusy(false);
    if (error) setMessage(error.message);
    else {
      if (session) await loadDashboard(session.user.id);
      setMessage(available ? 'أنت الآن متاح لاستقبال الطلبات.' : 'تم إيقاف استقبال الطلبات.');
    }
  }

  async function respondToOffer(assignmentId: string, accept: boolean) {
    if (!supabase || !session) return;
    setBusy(true);
    setMessage('');
    const { data, error } = await supabase.rpc('driver_respond_to_assignment', {
      p_assignment_id: assignmentId,
      p_accept: accept,
    });
    if (error) {
      setBusy(false);
      setMessage(error.message);
      return;
    }
    const result = asRpcObject(data);
    if (result?.status === 'accepted') {
      // Record acceptance immediately so the milestone timeline starts with the actual RPC transition.
      const { error: milestoneError } = await supabase.rpc('driver_record_delivery_milestone', {
        p_assignment_id: assignmentId, p_milestone: 'accepted', p_failure_reason: undefined,
      });
      setMessage(milestoneError
        ? `تم قبول المهمة، لكن تعذر حفظ مرحلة القبول: ${milestoneError.message}`
        : 'تم قبول مهمة التوصيل وتسجيل وقت القبول.');
    } else if (result?.status === 'expired') setMessage('انتهت مهلة قبول هذا الطلب.');
    else setMessage('تم رفض عرض التوصيل.');
    setBusy(false);
    await loadDashboard(session.user.id);
  }

  async function markPhoneRestaurantUnavailable(orderId: string) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.rpc('driver_mark_phone_restaurant_unavailable', { p_order_id: orderId });
    setBusy(false);
    if (error) setMessage(error.message);
    else setMessage('تم تسجيل أن المطعم غير متاح وإبلاغ العميل.');
    if (session) await loadDashboard(session.user.id);
  }

  async function submitPhoneQuote(orderId: string) {
    if (!supabase) return;
    const amount = parseSypAmount(phoneQuoteAmount);
    if (amount === null) { setMessage('أدخل السعر الذي أكده المطعم بالليرة السورية كعدد صحيح دون كسور.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('driver_submit_phone_order_quote', { p_order_id: orderId, p_quoted_amount_syp: amount });
    setBusy(false);
    if (error) setMessage(error.message);
    else { setMessage('تم إرسال السعر إلى العميل. انتظر موافقته قبل الشراء إذا كان السعر مختلفاً.'); setPhoneQuoteAmount(''); }
    if (session) await loadDashboard(session.user.id);
  }

  async function markPhonePurchased(orderId: string) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.rpc('driver_mark_phone_order_purchased', { p_order_id: orderId });
    setBusy(false);
    if (error) setMessage(error.message);
    else setMessage('تم تسجيل شراء الطعام. يمكنك الآن تأكيد استلامه ومتابعة التوصيل.');
    if (session) await loadDashboard(session.user.id);
  }

  async function submitDirectPurchaseQuote(orderId: string) {
    if (!supabase) return;
    const amount = parseSypAmount(directPurchaseAmount);
    if (amount === null) { setMessage('أدخل قيمة شراء صحيحة بالليرة السورية كعدد صحيح دون كسور.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('driver_submit_direct_purchase_quote', { p_order_id: orderId, p_amount_syp: amount, p_notes: undefined });
    setBusy(false);
    if (error) setMessage(error.message);
    else { setMessage('تم إرسال قيمة الشراء للعميل، وانتظر موافقته قبل الشراء.'); setDirectPurchaseAmount(''); }
    if (session) await loadDashboard(session.user.id);
  }

  async function confirmDirectPurchase(orderId: string) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.rpc('driver_confirm_direct_purchase', { p_order_id: orderId, p_notes: undefined });
    setBusy(false);
    if (error) setMessage(error.message);
    else setMessage('تم تسجيل إتمام الشراء.');
    if (session) await loadDashboard(session.user.id);
  }

  async function openMapDirections(destination: string) {
    const target = destination.trim();
    if (!target) { setMessage('عنوان الوجهة غير متوفر.'); return; }
    const travelMode = driver?.vehicles?.vehicle_type === 'bicycle' ? 'bicycling' : 'driving';
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}&travelmode=${travelMode}`;
    try {
      await Linking.openURL(url);
    } catch {
      setMessage('تعذر فتح تطبيق الخرائط على هذا الجهاز.');
    }
  }

  async function recordMilestone(assignmentId: string, milestone: string, reason: string | null = null) {
    if (!supabase || !session) return;
    setBusy(true);
    const { error } = await supabase.rpc('driver_record_delivery_milestone', {
      p_assignment_id: assignmentId, p_milestone: milestone, p_failure_reason: reason ?? undefined,
    });
    setBusy(false);
    setMessage(error ? `تعذر حفظ المرحلة: ${error.message}` : 'تم حفظ مرحلة التوصيل ووقتها.');
  }

  async function captureDeliveryProof() {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setMessage('يرجى السماح باستخدام الكاميرا لالتقاط صورة إثبات التسليم.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.65,
      exif: false,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    setDeliveryProof({ uri: result.assets[0].uri, mimeType: result.assets[0].mimeType || 'image/jpeg' });
    setMessage('تم اختيار صورة إثبات التسليم. ستُرفع بشكل خاص عند تأكيد الرمز.');
  }

  async function uploadDeliveryProof(assignmentId: string): Promise<string | null> {
    if (!supabase || !deliveryProof) return null;
    const response = await fetch(deliveryProof.uri);
    if (!response.ok) throw new Error('تعذرت قراءة صورة إثبات التسليم.');
    const blob = await response.blob();
    const mimeType = deliveryProof.mimeType;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) throw new Error('صيغة صورة إثبات التسليم غير مدعومة.');
    if (blob.size > 5 * 1024 * 1024) throw new Error('حجم الصورة أكبر من 5 ميغابايت. أعد التقاطها بجودة أقل.');
    const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const path = `${assignmentId}/${Date.now()}.${extension}`;
    const { error } = await supabase.storage.from('delivery-proofs').upload(path, blob, {
      contentType: mimeType,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) throw error;
    return path;
  }

  async function updateDeliveryStatus(assignmentId: string, nextStatus: string) {
    if (!supabase || !session) return;
    setBusy(true);
    setMessage('');
    if (nextStatus === 'delivered') {
      if (!/^\d{6}$/.test(deliveryOtp)) {
        setBusy(false); setMessage('أدخل رمز التسليم المكوّن من 6 أرقام الذي يقدمه العميل.'); return;
      }
      let proofPath: string | null = null;
      try {
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        if (position.coords.accuracy === null) throw new Error('تعذر تحديد دقة GPS اللازمة لتأكيد التسليم.');
        proofPath = await uploadDeliveryProof(assignmentId);
        const { data, error } = await supabase.rpc('driver_confirm_delivery', {
          p_assignment_id: assignmentId, p_code: deliveryOtp,
          p_latitude: position.coords.latitude, p_longitude: position.coords.longitude,
          p_accuracy_meters: position.coords.accuracy,
          p_proof_storage_path: proofPath ?? undefined,
        });
        if (error) throw error;
        const result = asRpcObject(data);
        if (result?.ok === false) throw new Error(String(result.message || 'تعذر تأكيد التسليم.'));
      } catch (error) {
        if (proofPath && supabase) {
          await supabase.storage.from('delivery-proofs').remove([proofPath]).catch(() => undefined);
        }
        setBusy(false);
        setMessage(error instanceof Error ? error.message : 'تعذر تأكيد التسليم. تحقق من GPS والاتصال.');
        return;
      }
      const { error: milestoneError } = await supabase.rpc('driver_record_delivery_milestone', {
        p_assignment_id: assignmentId, p_milestone: 'delivered', p_failure_reason: undefined,
      });
      setBusy(false);
      setDeliveryOtp('');
      setDeliveryProof(null);
      setMessage(milestoneError ? `تم تأكيد التسليم، لكن تعذر حفظ سجل المرحلة: ${milestoneError.message}` : 'تم تأكيد التسليم برمز العميل وموقع GPS.');
      await loadDashboard(session.user.id);
      return;
    }
    const { error } = await supabase.rpc('driver_update_delivery_status', {
      p_assignment_id: assignmentId,
      p_new_status: nextStatus,
    });
    if (error) {
      setBusy(false);
      setMessage(error.message);
      return;
    }
    const milestone = nextStatus === 'picked_up' ? 'picked_up'
      : nextStatus === 'on_the_way' ? 'heading_to_customer'
      : nextStatus === 'delivered' ? 'delivered' : null;
    if (milestone) {
      const { error: milestoneError } = await supabase.rpc('driver_record_delivery_milestone', {
        p_assignment_id: assignmentId, p_milestone: milestone, p_failure_reason: undefined,
      });
      if (milestoneError) setMessage(`تم تحديث حالة الطلب، لكن تعذر حفظ سجل المرحلة: ${milestoneError.message}`);
      else setMessage(`تم تحديث حالة التوصيل: ${statusLabel[nextStatus] ?? nextStatus}`);
    } else setMessage(`تم تحديث حالة التوصيل: ${statusLabel[nextStatus] ?? nextStatus}`);
    setBusy(false);
    await loadDashboard(session.user.id);
  }

  const unreadNotificationsCount = systemAdminMessages.filter(item => !item.read_at).length;

  if (loading) {
    return <SafeAreaView style={styles.page}><ActivityIndicator size="large" color="#0f766e" /></SafeAreaView>;
  }

  if (!supabase) {
    return <SafeAreaView style={styles.page}><View style={styles.card}>
      <Text style={styles.title}>تطبيق السائقين</Text>
      <Text style={styles.body}>إعدادات Supabase غير مكتملة. أضف عنوان المشروع ومفتاح anon إلى متغيرات البيئة قبل التشغيل.</Text>
    </View></SafeAreaView>;
  }

  if (!session) {
    return <SafeAreaView style={styles.page}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.keyboardArea}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
      >
      <ScrollView
        contentContainerStyle={styles.loginScroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
      <View style={styles.loginCard}>
        <Text style={styles.kicker}>منصة شركة التوصيل</Text>
        <Text style={styles.title}>تطبيق السائقين</Text>
        <Text style={styles.body}>سجّل الدخول برقم هاتفك. لا يمكن استقبال عروض التوصيل قبل اعتماد حسابك من الإدارة.</Text>
        {authMode === 'register' && <>
          <Text style={styles.label}>الاسم الكامل</Text>
          <TextInput style={styles.input} value={fullName} onChangeText={setFullName} placeholder="الاسم الكامل" />
          <Text style={styles.label}>المحافظة</Text>
          {governorates.length > 0 ? <>
            <TouchableOpacity style={styles.selectButton} onPress={() => setGovernoratePickerVisible(value => !value)}>
              <Text style={styles.selectButtonText}>{governorate || 'اختر المحافظة'}</Text><Text style={styles.selectChevron}>{governoratePickerVisible ? '−' : '⌄'}</Text>
            </TouchableOpacity>
            {governoratePickerVisible && <View style={styles.pickerList}>{governorates.map(item =>
              <TouchableOpacity key={item.name_ar} onPress={() => { setGovernorate(item.name_ar); setGovernoratePickerVisible(false); }} style={[styles.pickerOption, governorate === item.name_ar && styles.pickerOptionSelected]}>
                <Text style={[styles.vehicleChoiceText, governorate === item.name_ar && styles.vehicleChoiceTextSelected]}>{item.name_ar}</Text>
              </TouchableOpacity>)}</View>}
          </> : <Text style={styles.body}>لا توجد محافظات مفعّلة حالياً. يرجى مراجعة إعدادات المحافظات في لوحة الإدارة.</Text>}
          <Text style={styles.label}>البلدة</Text>
          <TextInput style={styles.input} value={city} onChangeText={setCity} placeholder="البلدة" />
          <Text style={styles.label}>نوع المركبة</Text>
          <View style={styles.vehicleChoices}>{([['car','سيارة'],['motorcycle','دراجة نارية'],['bicycle','دراجة هوائية'],['van','فان'],['other','أخرى']] as const).map(([value,label]) => <TouchableOpacity key={value} onPress={() => setVehicleType(value)} style={[styles.vehicleChoice, vehicleType === value && styles.vehicleChoiceSelected]}><Text style={[styles.vehicleChoiceText, vehicleType === value && styles.vehicleChoiceTextSelected]}>{label}</Text></TouchableOpacity>)}</View>
          <Text style={styles.label}>رقم المركبة / اللوحة (أدخل «غير متوفر» للدراجة الهوائية)</Text>
          <TextInput style={styles.input} value={plateNumber} onChangeText={setPlateNumber} placeholder="رقم المركبة" />
          <Text style={styles.label}>طراز المركبة *</Text>
          <TextInput style={styles.input} value={vehicleModel} onChangeText={setVehicleModel} placeholder="مثال: كورولا 2022 أو سكوتر" />
          <Text style={styles.label}>لون المركبة *</Text>
          <TextInput style={styles.input} value={vehicleColor} onChangeText={setVehicleColor} placeholder="مثال: أبيض" />
          <Text style={styles.label}>كلمة المرور</Text>
          <TextInput style={styles.input} value={password} onChangeText={setPassword} placeholder="8 أحرف على الأقل" secureTextEntry autoCapitalize="none" />
          <Text style={styles.label}>إعادة كلمة المرور</Text>
          <TextInput style={styles.input} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="أعد كتابة كلمة المرور" secureTextEntry autoCapitalize="none" />
          {registrationStep === 'otp' && <>
            <Text style={styles.body}>سيصل رمز التحقق إلى رقمك عبر WhatsApp. أدخل الرمز الذي وصلك لإكمال إنشاء الحساب.</Text>
            <Text style={styles.label}>رمز التحقق من واتساب</Text>
            <TextInput style={styles.input} value={registrationCode} onChangeText={(value) => setRegistrationCode(value.replace(/\D/g, '').slice(0, 8))} placeholder="أدخل الرمز" keyboardType="number-pad" maxLength={8} textAlign="center" />
            <TouchableOpacity style={styles.primaryButton} disabled={busy} onPress={verifyDriverRegistration}>
              <Text style={styles.primaryButtonText}>{busy ? 'يرجى الانتظار...' : 'تأكيد الرمز وإكمال التسجيل'}</Text>
            </TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={resendDriverRegistrationCode}>
              <Text style={styles.link}>إعادة إرسال رمز واتساب</Text>
            </TouchableOpacity>
          </>}
        </>}
        {authMode === 'recover' && <>
          {recoveryStep === 'phone' && <Text style={styles.body}>سنرسل رمز التحقق إلى رقم هاتفك عبر WhatsApp لاستعادة كلمة المرور.</Text>}
          {recoveryStep === 'otp' && <>
            <Text style={styles.body}>أدخل رمز التحقق الذي وصلك عبر واتساب.</Text>
            <Text style={styles.label}>رمز واتساب</Text>
            <TextInput style={styles.input} value={recoveryCode} onChangeText={(value) => setRecoveryCode(value.replace(/\D/g, '').slice(0, 8))} placeholder="أدخل الرمز" keyboardType="number-pad" maxLength={8} textAlign="center" />
            <TouchableOpacity disabled={busy} onPress={() => { setRecoveryStep('phone'); setRecoverySessionId(''); setRecoveryCode(''); setRecoveryProof(''); setMessage('اطلب رمزاً جديداً عند الحاجة. انتبه إلى مهلة إعادة الإرسال.'); }}><Text style={styles.link}>إعادة طلب رمز واتساب</Text></TouchableOpacity>
          </>}
          {recoveryStep === 'new_password' && <>
            <Text style={styles.label}>كلمة المرور الجديدة</Text>
            <TextInput style={styles.input} value={newPassword} onChangeText={setNewPassword} placeholder="8 أحرف على الأقل" secureTextEntry autoCapitalize="none" />
            <Text style={styles.label}>تأكيد كلمة المرور الجديدة</Text>
            <TextInput style={styles.input} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="أعد كتابة كلمة المرور" secureTextEntry autoCapitalize="none" />
          </>}
        </>}
        <Text style={styles.label}>رقم الهاتف مع رمز الدولة</Text>
        <TextInput style={styles.input} value={phone} onChangeText={(value) => setPhone(normalizeDigits(value))} placeholder="+963..." keyboardType="phone-pad" textAlign="left" autoCapitalize="none" editable={authMode === 'recover' ? recoveryStep === 'phone' : authMode !== 'register' || registrationStep === 'details'} />
        {authMode === 'login' && <>
          <Text style={styles.label}>كلمة المرور</Text>
          <TextInput style={styles.input} value={password} onChangeText={setPassword} placeholder="كلمة المرور" secureTextEntry autoCapitalize="none" />
        </>}
        {(authMode !== 'register' || registrationStep === 'details') && <TouchableOpacity style={styles.primaryButton} disabled={busy} onPress={authenticateDriver}>
          <Text style={styles.primaryButtonText}>{busy ? 'يرجى الانتظار...' : authMode === 'register' ? 'إرسال رمز واتساب' : authMode === 'recover' ? (recoveryStep === 'phone' ? 'إرسال رمز واتساب' : recoveryStep === 'otp' ? 'تأكيد الرمز' : 'حفظ كلمة المرور الجديدة') : 'تسجيل الدخول'}</Text>
        </TouchableOpacity>}
        {authMode === 'login' && <TouchableOpacity onPress={() => { setRecoveryStep('phone'); setRecoverySessionId(''); setRecoveryCode(''); setRecoveryProof(''); setNewPassword(''); setConfirmPassword(''); setAuthMode('recover'); setMessage(''); }}><Text style={styles.link}>نسيت كلمة المرور؟</Text></TouchableOpacity>}
        {authMode === 'recover' ? (
          <TouchableOpacity onPress={() => { setAuthMode('login'); setRecoveryStep('phone'); setRecoverySessionId(''); setRecoveryCode(''); setRecoveryProof(''); setNewPassword(''); setConfirmPassword(''); setMessage(''); }}>
            <Text style={styles.link}>العودة إلى تسجيل الدخول</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={() => { setAuthMode(authMode === 'register' ? 'login' : 'register'); setRegistrationStep('details'); setRegistrationSessionId(''); setRegistrationCode(''); setConfirmPassword(''); setMessage(''); }}>
            <Text style={styles.link}>{authMode === 'register' ? 'لدي حساب بالفعل' : 'التسجيل كسائق جديد'}</Text>
          </TouchableOpacity>
        )}
        {!!message && <Text style={styles.message}>{message}</Text>}
      </View>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>;
  }

  if (messagesVisible && session) {
    return <SafeAreaView style={styles.page}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View><Text style={styles.kicker}>صندوق الوارد</Text><Text style={styles.title}>الرسائل والإشعارات</Text></View>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => setMessagesVisible(false)}><Text style={styles.secondaryButtonText}>إغلاق</Text></TouchableOpacity>
        </View>
        <View style={styles.inboxSummary}>
          <Text style={styles.inboxSummaryTitle}>{systemAdminMessages.length} رسالة</Text>
          <Text style={styles.small}>{unreadNotificationsCount ? `${unreadNotificationsCount} غير مقروءة` : 'جميع الرسائل مقروءة'}</Text>
        </View>
        {systemAdminMessages.length === 0
          ? <View style={styles.emptyCard}><Text style={styles.sectionTitle}>لا توجد رسائل حالياً</Text><Text style={styles.body}>ستصل رسائل النظام والإدارة وعروض الطلبات هنا.</Text></View>
          : systemAdminMessages.map(item => {
            const unread = !item.read_at;
            const highlighted = Boolean(item.event_key && highlightedMessageEventKey === item.event_key);
            return <TouchableOpacity key={item.id} activeOpacity={0.85}
              onPress={() => { setHighlightedMessageEventKey(item.event_key); if (unread) void markDriverNotificationRead(item.id); }}
              style={[styles.inboxMessage, unread && styles.inboxMessageUnread, highlighted && styles.inboxMessageHighlighted]}>
              <View style={styles.inboxMessageHeading}>
                <Text style={styles.inboxMessageTitle}>{item.title}</Text>
                <Text style={[styles.inboxMessageStatus, unread && styles.inboxMessageStatusUnread]}>{unread ? 'جديدة' : 'مقروءة'}</Text>
              </View>
              <Text style={styles.body}>{item.body}</Text>
              <Text style={styles.small}>{new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</Text>
              {unread && <Text style={styles.inboxTapHint}>اضغط لتمييز الرسالة كمقروءة</Text>}
            </TouchableOpacity>;
          })}
      </ScrollView>
    </SafeAreaView>;
  }

  if (profileVisible && session) {
    return <SafeAreaView style={styles.page}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View><Text style={styles.kicker}>حساب السائق</Text><Text style={styles.title}>ملفي الشخصي</Text></View>
          <TouchableOpacity onPress={() => setProfileVisible(false)}><Text style={styles.link}>إغلاق</Text></TouchableOpacity>
        </View>
        <View style={styles.card}>
          <View style={{alignItems:'center', gap:10, marginBottom:12}}>
            {avatarPreview ? <Image source={{uri:avatarPreview}} style={{width:104,height:104,borderRadius:52}} /> : <View style={{width:104,height:104,borderRadius:52,backgroundColor:'#e6f4f1',alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:34,color:'#0f766e'}}>👤</Text></View>}
            <TouchableOpacity style={styles.secondaryButton} onPress={() => void chooseDriverPhoto()}><Text style={styles.secondaryButtonText}>اختيار صورة السائق (اختياري)</Text></TouchableOpacity>
            {!!avatarSelectionNotice && <Text style={styles.small}>{avatarSelectionNotice}</Text>}
          </View>
          <Text style={styles.label}>الاسم الكامل</Text>
          <TextInput style={styles.input} value={profileName} onChangeText={setProfileName} placeholder="الاسم الكامل" />
          <Text style={styles.label}>رقم الهاتف</Text>
          <TextInput style={[styles.input, { opacity: 0.7 }]} value={profilePhone} editable={false} selectTextOnFocus={false} placeholder="+963..." keyboardType="phone-pad" textAlign="left" />
          <Text style={styles.small}>رقم الهاتف للقراءة فقط حالياً، ولا يمكن تغييره من الملف الشخصي.</Text>
          <Text style={styles.label}>المحافظة</Text>
          <TouchableOpacity style={styles.selectButton} onPress={() => setProfileGovernoratePickerVisible(value => !value)}>
            <Text style={styles.selectButtonText}>{profileGovernorate || 'اختر المحافظة'}</Text><Text style={styles.selectChevron}>{profileGovernoratePickerVisible ? '−' : '⌄'}</Text>
          </TouchableOpacity>
          {profileGovernoratePickerVisible && <View style={styles.pickerList}>{governorates.map(item =>
            <TouchableOpacity key={item.name_ar} onPress={() => { setProfileGovernorate(item.name_ar); setProfileGovernoratePickerVisible(false); }} style={[styles.pickerOption, profileGovernorate === item.name_ar && styles.pickerOptionSelected]}>
              <Text style={[styles.vehicleChoiceText, profileGovernorate === item.name_ar && styles.vehicleChoiceTextSelected]}>{item.name_ar}</Text>
            </TouchableOpacity>)}</View>}
          <Text style={styles.label}>البلدة</Text>
          <TextInput style={styles.input} value={profileCity} onChangeText={setProfileCity} placeholder="البلدة" />
          <Text style={styles.preferenceTitle}>بيانات المركبة</Text>
          <Text style={styles.label}>نوع المركبة</Text>
          <View style={styles.vehicleChoices}>{([['car','سيارة'],['motorcycle','دراجة نارية'],['bicycle','دراجة هوائية'],['van','فان'],['other','أخرى']] as const).map(([value,label]) => <TouchableOpacity key={value} onPress={() => setVehicleType(value)} style={[styles.vehicleChoice, vehicleType === value && styles.vehicleChoiceSelected]}><Text style={[styles.vehicleChoiceText, vehicleType === value && styles.vehicleChoiceTextSelected]}>{label}</Text></TouchableOpacity>)}</View>
          <Text style={styles.label}>رقم المركبة / اللوحة</Text>
          <TextInput style={styles.input} value={plateNumber} onChangeText={setPlateNumber} placeholder="رقم المركبة" />
          <Text style={styles.label}>طراز المركبة *</Text>
          <TextInput style={styles.input} value={vehicleModel} onChangeText={setVehicleModel} placeholder="طراز المركبة" />
          <Text style={styles.label}>لون المركبة *</Text>
          <TextInput style={styles.input} value={vehicleColor} onChangeText={setVehicleColor} placeholder="لون المركبة" />
          <Text style={styles.small}>تعديل بيانات الملف والمركبة يُرسل للمدير للموافقة، ولا تتغير البيانات المعتمدة قبل الموافقة.</Text>
          {profileChangeStatus === 'pending' && <Text style={styles.small}>بانتظار موافقة المدير</Text>}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>إعدادات الإشعارات</Text>
            <Text style={styles.body}>يتم إعداد إشعارات الطلبات ورسائل الإدارة تلقائياً عند تسجيل الدخول. لا تحتاج إلى تفعيل خيار داخل التطبيق.</Text>
            <Text style={styles.small}>{pushRegistrationStatus}</Text>
            {pushPermissionGranted === false && <TouchableOpacity style={styles.secondaryButton} onPress={() => void Linking.openSettings()}>
              <Text style={styles.secondaryButtonText}>فتح إعدادات الهاتف والسماح بالإشعارات</Text>
            </TouchableOpacity>}
            <TouchableOpacity style={styles.secondaryButton} onPress={() => void enablePushNotifications()}>
              <Text style={styles.secondaryButtonText}>إعادة فحص إشعارات هذا الجهاز</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.primaryButton} disabled={profileSaving} onPress={() => void saveProfile()}><Text style={styles.primaryButtonText}>{profileSaving ? 'جارٍ الإرسال...' : 'إرسال التعديلات للموافقة'}</Text></TouchableOpacity>
          {!!message && <Text style={styles.message}>{message}</Text>}
          <TouchableOpacity style={styles.secondaryButton} onPress={() => setProfileVisible(false)}><Text style={styles.secondaryButtonText}>إغلاق الملف الشخصي</Text></TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>;
  }

  if (!driver) {
    return <SafeAreaView style={styles.page}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View><Text style={styles.kicker}>تطبيق السائقين</Text><Text style={styles.title}>حالة الحساب</Text></View>
          <View style={styles.headerActions}>
          <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="فتح الرسائل" onPress={() => setMessagesVisible(true)}>
            <Text style={styles.messageIcon}>✉</Text>
            {unreadNotificationsCount > 0 && <View style={styles.unreadBadge}><Text style={styles.unreadBadgeText}>{unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}</Text></View>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setProfileVisible(value => !value)}><Text style={styles.link}>ملفي الشخصي</Text></TouchableOpacity>
          <TouchableOpacity onPress={signOut}><Text style={styles.link}>تسجيل الخروج</Text></TouchableOpacity>
        </View>
        </View>

        <View style={styles.card}>
          {dashboardLoadError
            ? <>
                <Text style={styles.sectionTitle}>تعذر تحميل حالة الحساب</Text>
                <Text style={styles.body}>{dashboardLoadError}</Text>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => { if (session) { setLoading(true); void loadDashboard(session.user.id).finally(() => setLoading(false)); } }}>
                  <Text style={styles.secondaryButtonText}>إعادة المحاولة</Text>
                </TouchableOpacity>
              </>
            : <>
                <Text style={styles.sectionTitle}>{applicationStatus ? statusLabel[applicationStatus] ?? 'طلب انضمام قيد المتابعة' : 'لا يوجد ملف سائق مرتبط بحسابك'}</Text>
                <Text style={styles.body}>{applicationStatus
                  ? 'لا يمكنك استقبال الطلبات قبل اعتماد الإدارة وإنشاء حساب السائق.'
                  : 'تم تسجيل الدخول، لكن لا يوجد طلب انضمام أو حساب سائق مرتبط بهذا الرقم. يرجى التواصل مع إدارة الشركة.'}</Text>
              </>}
        </View>
      </ScrollView>
    </SafeAreaView>;
  }

  if (driver.approval_status !== 'approved') {
    return <SafeAreaView style={styles.page}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View><Text style={styles.kicker}>تطبيق السائقين</Text><Text style={styles.title}>حالة الاعتماد</Text></View>
          <View style={styles.headerActions}>
          <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="فتح الرسائل" onPress={() => setMessagesVisible(true)}>
            <Text style={styles.messageIcon}>✉</Text>
            {unreadNotificationsCount > 0 && <View style={styles.unreadBadge}><Text style={styles.unreadBadgeText}>{unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}</Text></View>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setProfileVisible(value => !value)}><Text style={styles.link}>ملفي الشخصي</Text></TouchableOpacity>
          <TouchableOpacity onPress={signOut}><Text style={styles.link}>تسجيل الخروج</Text></TouchableOpacity>
        </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{statusLabel[driver.approval_status] ?? 'حسابك غير معتمد'}</Text>
          <Text style={styles.body}>لن تظهر لك عروض التوصيل ولن تتمكن من تفعيل استقبال الطلبات قبل موافقة الإدارة.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>;
  }

  const availability = driver.availability_status;
  const canToggle = !activeAssignment;
  return <SafeAreaView style={styles.page}>
    <StatusBar style="dark" />
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View>
          <Text style={styles.kicker}>منصة شركة التوصيل</Text>
          <Text style={styles.title}>مرحباً بك</Text>
          <Text style={styles.small}>{vehicleText(driver.vehicles)}</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="فتح الرسائل" onPress={() => setMessagesVisible(true)}>
            <Text style={styles.messageIcon}>✉</Text>
            {unreadNotificationsCount > 0 && <View style={styles.unreadBadge}><Text style={styles.unreadBadgeText}>{unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}</Text></View>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setProfileVisible(value => !value)}><Text style={styles.link}>ملفي الشخصي</Text></TouchableOpacity>
          <TouchableOpacity onPress={signOut}><Text style={styles.link}>خروج</Text></TouchableOpacity>
        </View>
      </View>



      <View style={styles.statusCard}>
        <Text style={styles.label}>حالة استقبال الطلبات</Text>
        <Text style={styles.statusValue}>{statusLabel[availability] ?? availability}</Text>
        {canToggle ? (
          <TouchableOpacity
            style={[styles.primaryButton, availability === 'available' && styles.pauseButton]}
            disabled={busy}
            onPress={() => setAvailability(availability !== 'available')}
          >
            <Text style={styles.primaryButtonText}>
              {busy ? 'يرجى الانتظار...' : availability === 'available' ? 'إنهاء الدوام وإيقاف استقبال الطلبات' : 'بدء الدوام واستقبال الطلبات'}
            </Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.small}>سيبقى حسابك مشغولاً حتى إتمام المهمة الحالية.</Text>
        )}
      </View>

      {!!message && <Text style={styles.message}>{message}</Text>}

      {activeAssignment && <View style={styles.card}>
        <Text style={styles.sectionTitle}>مهمتك النشطة</Text>
        <Text style={styles.small}>{liveTrackingStatus}</Text>
        <Text style={styles.orderNumber}>طلب رقم #{activeAssignment.order.order_number}</Text>
        <Text style={styles.detail}>المطعم: {activeAssignment.restaurant?.name ?? 'غير متاح'}</Text>
        <Text style={styles.detail}>عنوان المطعم: {activeAssignment.restaurant?.address_line ?? 'غير متاح'}، {activeAssignment.restaurant?.city ?? ''}</Text>
        {activeAssignment.phoneDetails && <View style={styles.contactCard}>
          <Text style={styles.label}>طلب عبر الهاتف</Text>
          <Text style={styles.detail}>{activeAssignment.phoneDetails.request_description}</Text>
          {activeAssignment.phoneDetails.contact_mode === 'driver_calls' && <>
            <Text style={styles.small}>اتصل بالمطعم لتأكيد توفر الطلب وسعره.</Text>
            {activeAssignment.restaurant?.phone && <TouchableOpacity style={styles.acceptButton} onPress={() => void Linking.openURL(`tel:${activeAssignment.restaurant?.phone}`)}>
              <Text style={styles.actionText}>اتصال بالمطعم · {activeAssignment.restaurant.phone}</Text>
            </TouchableOpacity>}
            {activeAssignment.phoneDetails.workflow_status === 'awaiting_driver_call' && <>
              <ActionButton label="المطعم غير متاح" disabled={busy} onPress={() => void markPhoneRestaurantUnavailable(activeAssignment.order.id)} />
              <Text style={styles.label}>السعر الذي أكده المطعم (ل.س)</Text>
              <TextInput style={styles.input} value={phoneQuoteAmount} onChangeText={(value) => setPhoneQuoteAmount(normalizeDigits(value))} keyboardType="number-pad" placeholder="مثال: 75000"/>
              <ActionButton label="إرسال السعر للعميل" disabled={busy || phoneQuoteAmount.trim()===''} onPress={() => void submitPhoneQuote(activeAssignment.order.id)} />
            </>}
            {activeAssignment.phoneDetails.workflow_status === 'awaiting_customer_approval' && <Text style={styles.note}>تم إرسال السعر للعميل. انتظر موافقته ولا تشترِ الطعام بعد.</Text>}
            {activeAssignment.phoneDetails.workflow_status === 'approved_to_purchase' && <ActionButton label="تأكيد شراء الطعام" disabled={busy} onPress={() => void markPhonePurchased(activeAssignment.order.id)} />}
            {activeAssignment.phoneDetails.workflow_status === 'purchased' && <Text style={styles.small}>تم تسجيل شراء الطعام.</Text>}
          </>}
        </View>}
        {(() => {
          const pickup = snapshotCoordinates(activeAssignment.order.order_channel === 'direct'
            ? activeAssignment.order.pickup_address_snapshot ?? null : null);
          const dropoff = snapshotCoordinates(activeAssignment.order.delivery_address_snapshot);
          const points = [driverMapPosition, pickup, dropoff].filter(Boolean) as Array<{ latitude: number; longitude: number }>;
          const initial = driverMapPosition ?? pickup ?? dropoff;
          if (!initial) return <View style={styles.mapFallback}><Text style={styles.detail}>لا تتوفر إحداثيات محفوظة لنقاط الرحلة. حدّد موقعك الحالي لفتح الخريطة.</Text><TouchableOpacity style={styles.secondaryButton} onPress={() => void focusDriverMapOnCurrentLocation()}><Text style={styles.secondaryButtonText}>تحديد موقعي على الخريطة</Text></TouchableOpacity></View>;
          const region: Region = { ...initial, latitudeDelta: 0.035, longitudeDelta: 0.035 };
          return <View style={styles.mapWrap}>
            <Text style={styles.sectionTitle}>خريطة المهمة</Text>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => void focusDriverMapOnCurrentLocation()}><Text style={styles.secondaryButtonText}>تحديد موقعي على الخريطة</Text></TouchableOpacity>
            <MapView ref={driverMapRef} provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined} style={styles.driverMap} initialRegion={region} showsUserLocation showsMyLocationButton>
              {driverMapPosition && <Marker coordinate={driverMapPosition} title="موقعي الحالي" pinColor="#0f766e" />}
              {pickup && <Marker coordinate={pickup} title="نقطة الاستلام" pinColor="#2563eb" />}
              {dropoff && <Marker coordinate={dropoff} title="نقطة التسليم" pinColor="#dc2626" />}
              {points.length > 1 && <Polyline coordinates={points} strokeColor="#0f766e" strokeWidth={4} lineDashPattern={[8, 5]} />}
            </MapView>
            <Text style={styles.small}>الخط الظاهر يربط النقاط تقريبياً، وليس توجيهاً آلياً على الطرق.</Text>
          </View>;
        })()}
        <TouchableOpacity style={styles.acceptButton} onPress={() => void openMapDirections(
          activeAssignment.order.status === 'assigned'
            ? (activeAssignment.order.order_channel === 'direct'
              ? addressText(activeAssignment.order.pickup_address_snapshot ?? null)
              : [activeAssignment.restaurant?.address_line, activeAssignment.restaurant?.city].filter(Boolean).join('، '))
            : addressText(activeAssignment.order.delivery_address_snapshot)
        )}>
          <Text style={styles.actionText}>{activeAssignment.order.status === 'assigned' ? 'الملاحة إلى موقع الاستلام' : 'الملاحة إلى العميل'}</Text>
        </TouchableOpacity>
        <Text style={styles.detail}>عنوان العميل: {addressText(activeAssignment.order.delivery_address_snapshot)}</Text>
        {activeOrderContact?.available && activeOrderContact.customer && (
          <View style={styles.contactCard}>
            <Text style={styles.label}>التواصل مع العميل</Text>
            <Text style={styles.detail}>{activeOrderContact.customer.name || 'العميل'}</Text>
            {activeOrderContact.customer.phone ? (
              <TouchableOpacity
                style={styles.acceptButton}
                onPress={() => void Linking.openURL(`tel:${activeOrderContact.customer?.phone}`)}
              >
                <Text style={styles.actionText}>اتصال بالعميل · {activeOrderContact.customer.phone}</Text>
              </TouchableOpacity>
            ) : <Text style={styles.small}>رقم هاتف العميل غير متوفر.</Text>}
          </View>
        )}
        {activeAssignment.order.order_channel === 'direct' && <>
          <Text style={styles.label}>الدليفري المباشر</Text>
          <Text style={styles.detail}>موقع الاستلام: {addressText(activeAssignment.order.pickup_address_snapshot ?? null)}</Text>
          <Text style={styles.detail}>جهة الاستلام: {contactText(activeAssignment.order.pickup_address_snapshot ?? null)}</Text>
          <Text style={styles.detail}>الغرض: {activeAssignment.directDetails?.item_description ?? 'تفاصيل الطلب غير متاحة'}</Text>
          <Text style={styles.detail}>المستلم: {contactText(activeAssignment.order.delivery_address_snapshot)}</Text>
          {activeAssignment.directDetails?.purchase_required && <>
            <Text style={styles.detail}>حالة الشراء: {activeAssignment.directDetails.purchase_status}</Text>
            {activeAssignment.directDetails.purchase_status === 'awaiting_quote' && <>
              <TextInput style={styles.input} value={directPurchaseAmount} onChangeText={setDirectPurchaseAmount} placeholder="قيمة الشراء بالليرة السورية" keyboardType="numeric"/>
              <ActionButton label="إرسال سعر الشراء للعميل" disabled={busy} onPress={() => submitDirectPurchaseQuote(activeAssignment.order.id)} />
            </>}
            {activeAssignment.directDetails.purchase_status === 'approved_to_buy' && <ActionButton label="تأكيد إتمام الشراء" disabled={busy} onPress={() => confirmDirectPurchase(activeAssignment.order.id)} />}
          </>}
        </>}
        <Text style={styles.detail}>أجرة التوصيل: {formatSyp(Number(activeAssignment.order.delivery_fee_minor ?? 0))}</Text>
        {!!activeAssignment.order.general_order_notes && <Text style={styles.note}>ملاحظة عامة للطلب: {activeAssignment.order.general_order_notes}</Text>}
         {!!activeAssignment.order.driver_notes && <Text style={styles.note}>ملاحظات السائق: {activeAssignment.order.driver_notes}</Text>}
        <Text style={styles.label}>المنتجات</Text>
        {activeAssignment.items.map((item, index) => (
          <Text style={styles.item} key={`${activeAssignment.id}-${index}`}>• {item.product_name_snapshot} × {item.quantity}</Text>
        ))}
        <View style={styles.progress}>
          <Text style={styles.progressText}>الحالة: {statusLabel[activeAssignment.order.status] ?? activeAssignment.order.status}</Text>
        </View>
        {activeAssignment.order.status === 'assigned' && <View style={styles.milestoneBox}>
          <Text style={styles.label}>مراحل الوصول إلى الاستلام</Text>
          <ActionButton label="انطلقت إلى نقطة الاستلام" disabled={busy} onPress={() => recordMilestone(activeAssignment.id, 'heading_to_pickup')} />
          <ActionButton label="وصلت إلى نقطة الاستلام" disabled={busy} onPress={() => recordMilestone(activeAssignment.id, 'arrived_at_pickup')} />
        </View>}
        {activeAssignment.order.status === 'assigned' && (!activeAssignment.directDetails?.purchase_required || activeAssignment.directDetails.purchase_status === 'purchased') && (
          <ActionButton label={activeAssignment.order.order_channel === 'direct' ? 'استلمت الغرض من موقع الاستلام' : 'استلمت الطلب من المطعم'} disabled={busy} onPress={() => updateDeliveryStatus(activeAssignment.id, 'picked_up')} />
        )}
        {activeAssignment.order.status === 'assigned' && activeAssignment.directDetails?.purchase_required && activeAssignment.directDetails.purchase_status !== 'purchased' && (
          <Text style={styles.note}>يجب انتظار موافقة العميل وإتمام الشراء قبل تأكيد استلام الغرض.</Text>
        )}
        {activeAssignment.order.status === 'picked_up' && (
          <ActionButton label="انطلقت إلى العميل" disabled={busy} onPress={() => updateDeliveryStatus(activeAssignment.id, 'on_the_way')} />
        )}
        {activeAssignment.order.status === 'on_the_way' && <View style={styles.milestoneBox}>
          <ActionButton label="وصلت إلى العميل" disabled={busy} onPress={() => recordMilestone(activeAssignment.id, 'arrived_at_customer')} />
          <Text style={styles.label}>رمز التأكيد من العميل (6 أرقام)</Text>
          <TextInput style={styles.input} value={deliveryOtp} onChangeText={(value) => setDeliveryOtp(value.replace(/\D/g, '').slice(0, 6))} placeholder="أدخل رمز العميل" keyboardType="number-pad" maxLength={6} textAlign="center" />
          <ActionButton label={deliveryProof ? 'إعادة تصوير إثبات التسليم' : 'التقاط صورة إثبات التسليم (اختياري)'} disabled={busy} onPress={captureDeliveryProof} />
          {deliveryProof ? <View style={styles.proofPreview}>
            <Image source={{ uri: deliveryProof.uri }} style={styles.proofImage} resizeMode="cover" />
            <Text style={styles.small}>الصورة جاهزة للرفع بشكل خاص مع تأكيد التسليم.</Text>
            <TouchableOpacity onPress={() => setDeliveryProof(null)} disabled={busy}><Text style={styles.link}>إزالة الصورة</Text></TouchableOpacity>
          </View> : <Text style={styles.small}>يمكنك إرفاق صورة عند الحاجة. لن تُرفع إلا عند تأكيد التسليم.</Text>}
          <ActionButton label="تأكيد تسليم الطلب" disabled={busy} onPress={() => updateDeliveryStatus(activeAssignment.id, 'delivered')} />
          <Text style={styles.label}>إذا تعذّر التسليم، اختر السبب:</Text>
          {['تعذر الوصول إلى العميل','العميل لا يجيب','العنوان غير صحيح','رفض العميل استلام الطلب','تعذر الوصول إلى الموقع','سبب آخر'].map(reason => <TouchableOpacity key={reason} style={[styles.reasonChoice, failureReason === reason && styles.reasonSelected]} onPress={() => setFailureReason(reason)}><Text style={styles.reasonText}>{reason}</Text></TouchableOpacity>)}
          <ActionButton label="تسجيل تعذّر التسليم" disabled={busy} onPress={() => recordMilestone(activeAssignment.id, 'delivery_failed', failureReason)} />
          <Text style={styles.small}>تسجيل التعذّر يحفظ السبب والوقت كسجل إداري؛ ولا يغلق الطلب تلقائياً في هذه النسخة.</Text>
        </View>}
      </View>}

      {!activeAssignment && offeredAssignments.length === 0 && (
        <View style={styles.emptyCard}>
          <Text style={styles.sectionTitle}>لا توجد عروض توصيل حالياً</Text>
          <Text style={styles.body}>ستظهر هنا عروض التوصيل الجديدة عندما تكون متاحاً لاستقبال الطلبات.</Text>
        </View>
      )}

      {!activeAssignment && offeredAssignments.map((assignment) => {
        const deadline = assignment.response_deadline ? new Date(assignment.response_deadline).getTime() : null;
        const remaining = deadline === null ? null : Math.max(0, Math.ceil((deadline - secondsNow) / 1000));
        return <View style={styles.offerCard} key={assignment.id}>
          <Text style={styles.offerTag}>عرض توصيل جديد</Text>
          <Text style={styles.orderNumber}>طلب رقم #{assignment.order.order_number}</Text>
          {assignment.order.order_channel === 'direct' ? <>
            <Text style={styles.detail}>دليفري مباشر — موقع الاستلام: {addressText(assignment.order.pickup_address_snapshot ?? null)}</Text>
            <Text style={styles.detail}>جهة الاستلام: {contactText(assignment.order.pickup_address_snapshot ?? null)}</Text>
            <Text style={styles.detail}>الغرض: {assignment.directDetails?.item_description ?? 'غير متاح'}</Text>
            <Text style={styles.detail}>المستلم: {contactText(assignment.order.delivery_address_snapshot)}</Text>
          </> : <>
            <Text style={styles.detail}>المطعم: {assignment.restaurant?.name ?? 'غير متاح'}</Text>
            <Text style={styles.detail}>عنوان المطعم: {assignment.restaurant?.address_line ?? 'غير متاح'}، {assignment.restaurant?.city ?? ''}</Text>
          </>}
          <Text style={styles.detail}>عنوان العميل: {addressText(assignment.order.delivery_address_snapshot)}</Text>
          <Text style={styles.detail}>أجرة التوصيل: {formatSyp(Number(assignment.order.delivery_fee_minor ?? 0))}</Text>
          {!!assignment.order.general_order_notes && <Text style={styles.note}>ملاحظة عامة للطلب: {assignment.order.general_order_notes}</Text>}
           {!!assignment.order.driver_notes && <Text style={styles.note}>ملاحظات السائق: {assignment.order.driver_notes}</Text>}
          <Text style={styles.deadline}>
            {remaining === null ? 'مهلة الرد: غير محددة' : remaining > 0 ? `الوقت المتبقي للقبول: ${remaining} ثانية` : 'انتهت المهلة — يجري تحديث العرض'}
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity style={styles.acceptButton} disabled={busy || (remaining !== null && remaining <= 0)} onPress={() => respondToOffer(assignment.id, true)}>
              <Text style={styles.actionText}>قبول الطلب</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.rejectButton} disabled={busy} onPress={() => respondToOffer(assignment.id, false)}>
              <Text style={styles.rejectText}>رفض</Text>
            </TouchableOpacity>
          </View>
        </View>;
      })}
      <View style={styles.card}>
        <DriverStatistics />
      </View>
    </ScrollView>
  </SafeAreaView>;
}

function ActionButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return <TouchableOpacity style={styles.primaryButton} disabled={disabled} onPress={onPress}>
    <Text style={styles.primaryButtonText}>{label}</Text>
  </TouchableOpacity>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f3f7f4' },
  mapWrap: { gap: 8, marginTop: 8 },
  driverMap: { height: 260, borderRadius: 14 },
  mapFallback: { backgroundColor: '#fff7ed', padding: 12, borderRadius: 10 },
  milestoneBox: { backgroundColor: '#f8fafc', borderRadius: 12, padding: 12, gap: 8 },
  reasonChoice: { borderWidth: 1, borderColor: '#cbd5e1', padding: 10, borderRadius: 9 },
  proofPreview: { gap: 8, marginVertical: 8, alignItems: 'flex-start' },
  proofImage: { width: 180, height: 130, borderRadius: 10, backgroundColor: '#e5e7eb' },
  reasonSelected: { backgroundColor: '#ccfbf1', borderColor: '#0f766e' },
  reasonText: { color: '#334155', textAlign: 'right', fontWeight: '700' },
  content: { padding: 18, paddingBottom: 36, gap: 14 },
  keyboardArea: { flex: 1 },
  loginScroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  loginCard: { margin: 20, backgroundColor: '#fff', padding: 24, borderRadius: 20, gap: 10 },
  card: { backgroundColor: '#fff', padding: 18, borderRadius: 20, gap: 12, borderWidth: 1, borderColor: '#e2eee6', shadowColor: '#123b2b', shadowOpacity: 0.035, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconButton: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#e9f5ed', alignItems: 'center', justifyContent: 'center', position: 'relative' },
  messageIcon: { color: '#145c3d', fontSize: 23, fontWeight: '700' },
  unreadBadge: { position: 'absolute', top: -5, right: -5, minWidth: 19, height: 19, paddingHorizontal: 4, borderRadius: 10, backgroundColor: '#d94841', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#fff' },
  unreadBadgeText: { color: '#fff', fontWeight: '800', fontSize: 10 },
  selectButton: { minHeight: 48, borderWidth: 1, borderColor: '#d4e3d9', borderRadius: 12, backgroundColor: '#fbfdfb', paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  selectButtonText: { color: '#183a2a', fontWeight: '700', textAlign: 'right' },
  selectChevron: { color: '#2d7952', fontSize: 22, fontWeight: '800' },
  pickerList: { borderWidth: 1, borderColor: '#d9e8df', borderRadius: 13, backgroundColor: '#fff', padding: 6, gap: 4, marginBottom: 12 },
  pickerOption: { paddingVertical: 11, paddingHorizontal: 12, borderRadius: 9, alignItems: 'flex-end' },
  pickerOptionSelected: { backgroundColor: '#206c49' },
  inboxSummary: { backgroundColor: '#eaf5ee', borderRadius: 15, padding: 16, gap: 5 },
  inboxSummaryTitle: { color: '#164f35', fontSize: 18, fontWeight: '800', textAlign: 'right' },
  inboxMessage: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e1ebe5', borderRadius: 16, padding: 16, gap: 9 },
  inboxMessageUnread: { borderColor: '#8dbfa2', backgroundColor: '#fbfefc' },
  inboxMessageHighlighted: { borderColor: '#2a8053', borderWidth: 2 },
  inboxMessageHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  inboxMessageTitle: { color: '#173a2a', fontSize: 16, fontWeight: '800', flex: 1, textAlign: 'right' },
  inboxMessageStatus: { color: '#718579', fontSize: 11, fontWeight: '700', backgroundColor: '#eff4f0', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  inboxMessageStatusUnread: { color: '#165b3b', backgroundColor: '#e2f3e8' },
  inboxTapHint: { color: '#287249', textAlign: 'right', fontSize: 12, fontWeight: '700' },
  kicker: { color: '#0f766e', fontWeight: '800', textAlign: 'right', marginBottom: 6 },
  title: { fontSize: 26, fontWeight: '800', color: '#152238', textAlign: 'right' },
  body: { color: '#64748b', fontSize: 14, lineHeight: 24, textAlign: 'right' },
  label: { color: '#334155', fontWeight: '700', textAlign: 'right', fontSize: 13 },
  input: { borderWidth: 1, borderColor: '#d8e0ea', borderRadius: 11, padding: 13, fontSize: 16, color: '#152238', marginBottom: 8 },
  primaryButton: { backgroundColor: '#0f766e', padding: 14, borderRadius: 11, alignItems: 'center', marginTop: 6 },
  primaryButtonText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  secondaryButton: { backgroundColor: '#eef2f7', borderRadius: 10, padding: 12, marginTop: 8 },
  secondaryButtonText: { color: '#172033', fontWeight: '800', textAlign: 'center' },
  preferenceTitle: { color: '#334155', fontWeight: '800', textAlign: 'right', marginTop: 10 },
  vehicleChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  vehicleChoice: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 12 },
  vehicleChoiceSelected: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  vehicleChoiceText: { color: '#334155', fontWeight: '600' },
  vehicleChoiceTextSelected: { color: '#ffffff' },
  preferenceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: '#edf0f4', paddingTop: 8 },
  preferenceLabel: { color: '#243247', fontWeight: '700', textAlign: 'right', flex: 1 },
  driverNotificationRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: '#edf0f4', paddingTop: 10 },
  driverNotificationContent: { flex: 1, gap: 4 },
  pauseButton: { backgroundColor: '#475569' },
  message: { color: '#b45309', textAlign: 'right', lineHeight: 22, backgroundColor: '#fff7ed', padding: 10, borderRadius: 10 },
  sectionTitle: { color: '#152238', fontSize: 18, fontWeight: '800', textAlign: 'right' },
  statusCard: { backgroundColor: '#fff', padding: 18, borderRadius: 18, gap: 10, borderWidth: 1, borderColor: '#dce7e7' },
  statusValue: { color: '#0f766e', fontSize: 20, fontWeight: '800', textAlign: 'right' },
  small: { color: '#64748b', fontSize: 12, textAlign: 'right', marginTop: 4 },
  link: { color: '#0f766e', fontWeight: '800', padding: 8 },
  orderNumber: { color: '#0f766e', fontSize: 19, fontWeight: '800', textAlign: 'right' },
  detail: { color: '#334155', textAlign: 'right', lineHeight: 23, fontSize: 14 },
  note: { color: '#7c2d12', backgroundColor: '#fff7ed', padding: 11, borderRadius: 10, textAlign: 'right', lineHeight: 22 },
  item: { color: '#475569', textAlign: 'right', lineHeight: 22 },
  progress: { backgroundColor: '#ecfeff', padding: 12, borderRadius: 10 },
  progressText: { color: '#155e75', textAlign: 'right', fontWeight: '700' },
  emptyCard: { backgroundColor: '#fff', padding: 20, borderRadius: 18, alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#e5eaf1' },
  contactCard: { backgroundColor: '#ecfdf5', borderRadius: 12, padding: 12, marginVertical: 10, gap: 8 },
  offerCard: { backgroundColor: '#fff', padding: 18, borderRadius: 18, gap: 10, borderWidth: 1, borderColor: '#99d6cf' },
  offerTag: { color: '#0f766e', fontWeight: '800', textAlign: 'right' },
  deadline: { color: '#b45309', fontWeight: '800', textAlign: 'right', backgroundColor: '#fffbeb', padding: 10, borderRadius: 9 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  acceptButton: { flex: 1, backgroundColor: '#0f766e', padding: 13, borderRadius: 10, alignItems: 'center' },
  rejectButton: { minWidth: 92, backgroundColor: '#f1f5f9', padding: 13, borderRadius: 10, alignItems: 'center' },
  actionText: { color: '#fff', fontWeight: '800' },
  rejectText: { color: '#334155', fontWeight: '800' },
});
