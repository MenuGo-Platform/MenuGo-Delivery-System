import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_NAME, formatSyp, parseSypAmount, PLATFORM_CURRENCY_LABEL, normalizeDigits } from '@delivery/shared';
import { supabase } from './lib/supabase';
import MapPicker from './components/MapPicker';
import DualLocationMapPicker from './components/DualLocationMapPicker';
import LiveDriverMap from './components/LiveDriverMap';
import PwaInstallButton from './PwaInstallButton';
import { getAnalyticsTrackingContext, readAnalyticsConsent, saveAnalyticsConsent, trackCustomerAnalytics, trackCustomerOrderConversion, type AnalyticsConsent } from './lib/analytics';

// Supabase's generated RPC types model UUID arguments as string even when the SQL function accepts NULL.
function asNullableRpcUuid(value: string | null): string {
  return value as unknown as string;
}

type Restaurant = { id: string; name: string; slug: string; description: string | null; city: string; address_line: string; phone: string | null; logo_path: string | null; cover_path: string | null; estimated_prep_minutes: number; online_orders_enabled: boolean; whatsapp_orders_enabled: boolean; phone_orders_enabled: boolean };
type NearbyRestaurant = { restaurant_id: string; distance_meters: number; is_open_now: boolean | null; is_deliverable: boolean; delivery_zone_name: string | null };
type Category = { id: string; name: string; sort_order: number };
type Product = { id: string; restaurant_id: string; category_id: string | null; name: string; description: string | null; image_path: string | null; price_minor: number; sort_order: number };
type Option = { id: string; product_id: string; name: string; option_type: string; is_required: boolean; min_selections: number; max_selections: number };
type OptionValue = { id: string; option_id: string; name: string; price_delta_minor: number };
type CartLine = { key: string; product: Product; quantity: number; selectedOptions: OptionValue[] };
type DirectDeliveryQuote = { quote_id: string; distance_meters: number; duration_seconds: number; delivery_fee_syp: number; service_fee_syp: number; total_delivery_charges_syp: number; provider: string; expires_at: string };
type DeliveryQuote = { quote_id: string; distance_meters: number; duration_seconds: number; delivery_fee_syp: number; service_fee_syp: number; total_delivery_charges_syp: number; currency: 'SYP'; provider: string; expires_at: string };
type LiveLocation = { assignment_id: string; driver_name: string; latitude: number; longitude: number; accuracy_meters: number | null; heading_degrees: number | null; recorded_at: string; received_at: string; is_fresh: boolean };
type ActiveOrderContact = { available: boolean; reason?: string; driver?: { name: string | null; phone: string | null; avatar_url: string | null; vehicle_type: string | null; vehicle_make: string | null; vehicle_model: string | null; vehicle_color: string | null } };
type OrderTracking = {
  id: string; fulfillment_type: 'delivery' | 'pickup'; order_channel?: 'platform' | 'whatsapp' | 'phone' | 'direct'; whatsapp_status?: string | null; whatsapp_opened_at?: string | null; order_number: number; status: string; payment_method: string; payment_status: string;
  currency_code: string; subtotal_syp: number; discount_syp: number; delivery_fee_syp: number;
  service_fee_syp: number; total_syp: number; customer_notes: string | null; general_order_notes?: string | null; restaurant_notes: string | null;
  driver_notes: string | null; delivery_address: Record<string, string | null> | null;
  placed_at: string; confirmed_at: string | null; ready_at: string | null; delivered_at: string | null;
  cancelled_at: string | null; updated_at: string;
  restaurant: { id: string; name: string; phone: string | null; address_line: string; city: string } | null;
  items: Array<{ id: string; product_name: string; quantity: number; unit_price_syp: number; line_total_syp: number; selected_options: Array<{ name: string; price_syp?: number }> }>;
  status_history: Array<{ id: number; old_status: string | null; new_status: string; note: string | null; created_at: string }>;
  note_history?: Array<{ id: number; note_type: 'general' | 'restaurant' | 'driver'; note_text: string; created_at: string }>;
  direct_delivery?: { pickup_address: Record<string,string|null> | null; details: { item_description: string; purchase_required: boolean; purchase_amount_syp: number | null; purchase_approval_status: string; purchase_status: string; pickup_contact_name: string | null; pickup_contact_phone: string | null; dropoff_contact_name: string | null; dropoff_contact_phone: string | null } } | null;
  delivery_assignment: { assignment_status: string; assigned_at: string | null; accepted_at: string | null; completed_at: string | null } | null;
};
type AppNotification = { id: string; title: string; body: string; data: Record<string, unknown>; read_at: string | null; created_at: string };
type SiteAdvertisingCampaign = { id: string; title: string; body: string; image_url: string | null; action_url: string | null; action_label: string | null };
type PhoneOrderState = { contact_mode: 'customer_called' | 'driver_calls'; request_description: string; expected_restaurant_amount_syp: number; quoted_restaurant_amount_syp: number | null; customer_approved_amount_syp: number | null; approval_status: string; workflow_status: string; restaurant_availability: string; restaurant_phone_snapshot: string | null };
type Address = { id: string; label: string; recipient_name: string | null; recipient_phone: string | null; address_line: string; building: string | null; floor: string | null; apartment: string | null; delivery_notes: string | null; is_default: boolean };
type CustomerHistoryOrder = {
  id: string; restaurant_id: string | null; restaurant_name: string | null; order_number: number; status: string;
  assigned_driver?: { driver_id: string; assignment_status: string } | null;
  order_channel: string; fulfillment_type: 'delivery' | 'pickup'; payment_status: string; currency_code: string;
  subtotal_syp: number; discount_syp: number; delivery_fee_syp: number; service_fee_syp: number; total_syp: number;
  placed_at: string; delivered_at: string | null;
  items: Array<{ id: string; product_id: string | null; product_name: string; quantity: number; unit_price_syp: number; line_total_syp: number; selected_options: Array<{id?: string; name?: string; price_syp?: number}> }>;
};
type CustomerOrderRatings = { restaurant?: number; driver?: number; delivery?: number };
type CustomerRatingDraft = { restaurant: string; driver: string; delivery: string; comment: string };
type CustomerSupportEvent = { id: number; ticket_id?: string; event_type: string; message: string | null; actor_name?: string | null; created_at: string };
type CustomerSupportTicket = { id: string; order_id: string | null; subject: string; description: string; category: string; priority: string; status: string; created_at: string; updated_at: string; events: CustomerSupportEvent[] };

const ORDER_STATUS_LABELS: Record<string, string> = {
  placed: 'تم تسجيل الطلب', confirmed: 'قبول المطعم', preparing: 'بدأ تحضير الطعام',
  ready: 'الطعام جاهز', assigned: 'تم تعيين السائق', picked_up: 'استلم السائق الطعام',
  on_the_way: 'السائق في الطريق إليك', delivered: 'تم تسليم الطلب',
  cancelled: 'تم إلغاء الطلب', failed: 'تعذر إكمال الطلب',
};
function restaurantProgress(status: string) {
  if (status === 'placed') return 'بانتظار قبول المطعم';
  if (status === 'confirmed') return 'المطعم أكد الطلب';
  if (status === 'preparing') return 'الطعام قيد التحضير';
  if (['ready','assigned','picked_up','on_the_way','delivered'].includes(status)) return 'الطعام جاهز';
  if (status === 'cancelled') return 'الطلب ملغى';
  if (status === 'failed') return 'تعذر إكمال الطلب';
  return 'حالة المطعم غير متاحة';
}
function deliveryProgress(status: string) {
  if (['placed','confirmed','preparing','ready'].includes(status)) return 'بانتظار بدء التوصيل';
  if (status === 'assigned') return 'تم تعيين السائق';
  if (status === 'picked_up') return 'السائق استلم الطعام';
  if (status === 'on_the_way') return 'السائق في الطريق إليك';
  if (status === 'delivered') return 'تم التسليم';
  if (status === 'cancelled') return 'التوصيل ملغى';
  if (status === 'failed') return 'تعذر إكمال التوصيل';
  return 'حالة التوصيل غير متاحة';
}

const CHANNEL_LABEL_FOR_CUSTOMER: Record<string, string> = { platform: 'طلب إلكتروني', whatsapp: 'واتساب', phone: 'طلب هاتفي', direct: 'دليفري مباشر' };
const recentQrScanReservations = new Map<string, number>();

function reserveQrScan(key: string) {
  const now = Date.now();
  const memoryLast = recentQrScanReservations.get(key) ?? 0;
  if (memoryLast && now - memoryLast <= 1500) return false;
  try {
    const storageLast = Number(window.sessionStorage.getItem(key) ?? 0);
    if (storageLast && now - storageLast <= 1500) {
      recentQrScanReservations.set(key, storageLast);
      return false;
    }
    window.sessionStorage.setItem(key, String(now));
  } catch {
    // QR counting must still work when storage is blocked; memory still debounces this page load.
  }
  // Reserve synchronously before awaiting the RPC so React StrictMode cannot double count.
  recentQrScanReservations.set(key, now);
  return true;
}

function releaseQrScan(key: string) {
  recentQrScanReservations.delete(key);
  try { window.sessionStorage.removeItem(key); } catch { /* Storage may be unavailable. */ }
}

function isManagerPortalReturnVisible() {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(window.location.search).get('fromAdmin') === '1') return true;
  try {
    return window.sessionStorage.getItem('menugo_manager_portal_return') === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const backgroundJobsEnabled = import.meta.env.VITE_BACKGROUND_JOBS_ENABLED === 'true';
  const directDeliveryApiUrl = import.meta.env.VITE_DIRECT_DELIVERY_API_URL as string | undefined;
  const [notifications, setNotifications] = useState<AppNotification[]>([]); const [notificationUnread, setNotificationUnread] = useState(0);
  const [siteAdvertisingCampaigns, setSiteAdvertisingCampaigns] = useState<SiteAdvertisingCampaign[]>([]);
  const [dismissedSiteCampaigns, setDismissedSiteCampaigns] = useState<string[]>([]);
  const [customerSignedIn, setCustomerSignedIn] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [customerOrderHistory, setCustomerOrderHistory] = useState<CustomerHistoryOrder[]>([]);
  const [customerHistoryLoading, setCustomerHistoryLoading] = useState(false);
  const [customerOrderRatings, setCustomerOrderRatings] = useState<Record<string, CustomerOrderRatings>>({});
  const [customerRatingDrafts, setCustomerRatingDrafts] = useState<Record<string, CustomerRatingDraft>>({});
  const [customerSupportTickets, setCustomerSupportTickets] = useState<CustomerSupportTicket[]>([]);
  const [supportTicketLoading, setSupportTicketLoading] = useState(false);
  const [supportOrderId, setSupportOrderId] = useState('');
  const [supportCategory, setSupportCategory] = useState('order_issue');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDescription, setSupportDescription] = useState('');
  const [supportReplyDrafts, setSupportReplyDrafts] = useState<Record<string, string>>({});
  const customerDataRequestIds = useRef({ addresses: 0, history: 0, tickets: 0 });
  const pageViewTracked = useRef(false);
  const [analyticsConsent, setAnalyticsConsent] = useState<AnalyticsConsent>(() => readAnalyticsConsent());
  const [nearbyRestaurants, setNearbyRestaurants] = useState<Record<string, NearbyRestaurant>>({});
  const [nearbyMode, setNearbyMode] = useState(false);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyMessage, setNearbyMessage] = useState('');
  const [phone, setPhone] = useState(''); const [name, setName] = useState(''); const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login'); const [registrationChoice, setRegistrationChoice] = useState(false); const [showNotificationPanel, setShowNotificationPanel] = useState(false); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]); const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [categories, setCategories] = useState<Category[]>([]); const [products, setProducts] = useState<Product[]>([]); const [options, setOptions] = useState<Option[]>([]); const [optionValues, setOptionValues] = useState<OptionValue[]>([]);
  const [activeCategory, setActiveCategory] = useState('all'); const [cart, setCart] = useState<CartLine[]>([]);
  const [optionSelections, setOptionSelections] = useState<Record<string, Record<string, string[]>>>({});
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [enabledServices, setEnabledServices] = useState({ restaurant_online_order: false, whatsapp_order: false, phone_order: false, direct_delivery: false, self_pickup: false, driver_order_restaurant: false });
  const [addresses, setAddresses] = useState<Address[]>([]); const [selectedAddressId, setSelectedAddressId] = useState('');
  const [addressLabel, setAddressLabel] = useState('المنزل'); const [addressLine, setAddressLine] = useState(''); const [recipientName, setRecipientName] = useState(''); const [recipientPhone, setRecipientPhone] = useState('');
  const [building, setBuilding] = useState(''); const [floor, setFloor] = useState(''); const [apartment, setApartment] = useState(''); const [deliveryNotes, setDeliveryNotes] = useState('');
  const [currentOrderId, setCurrentOrderId] = useState(''); const [currentOrderNumber, setCurrentOrderNumber] = useState<number | null>(null); const [orderTracking, setOrderTracking] = useState<OrderTracking | null>(null); const [trackingLoading, setTrackingLoading] = useState(false); const [liveLocation, setLiveLocation] = useState<LiveLocation | null>(null); const [orderContact, setOrderContact] = useState<ActiveOrderContact | null>(null); const [trackingNow, setTrackingNow] = useState(Date.now());
  const [deliveryOtp, setDeliveryOtp] = useState<string | null>(null); const [deliveryOtpExpiresAt, setDeliveryOtpExpiresAt] = useState<string | null>(null); const [deliveryOtpBusy, setDeliveryOtpBusy] = useState(false);
  const [latitude, setLatitude] = useState(''); const [longitude, setLongitude] = useState(''); const [fulfillmentType, setFulfillmentType] = useState<'delivery' | 'pickup'>('delivery'); const [deliveryQuote, setDeliveryQuote] = useState<DeliveryQuote | null>(null); const [restaurantNotes, setRestaurantNotes] = useState(''); const [driverOrderNotes, setDriverOrderNotes] = useState(''); const [generalOrderNotes, setGeneralOrderNotes] = useState('');
  const [phoneOrderMode, setPhoneOrderMode] = useState<'customer_called' | 'driver_calls'>('customer_called');
  const [phoneRequestDescription, setPhoneRequestDescription] = useState('');
  const [phoneExpectedAmount, setPhoneExpectedAmount] = useState('');
  const [phoneOrderState, setPhoneOrderState] = useState<PhoneOrderState | null>(null);
  const [directDeliveryOpen, setDirectDeliveryOpen] = useState(false);
  const [directPickupLatitude, setDirectPickupLatitude] = useState('');
  const [directPickupLongitude, setDirectPickupLongitude] = useState('');
  const [directPickupAddress, setDirectPickupAddress] = useState('');
  const [directDropoffLatitude, setDirectDropoffLatitude] = useState('');
  const [directDropoffLongitude, setDirectDropoffLongitude] = useState('');
  const [directDropoffAddress, setDirectDropoffAddress] = useState('');
  const [directItemDescription, setDirectItemDescription] = useState('');
  const [directPickupContactName, setDirectPickupContactName] = useState('');
  const [directPickupContactPhone, setDirectPickupContactPhone] = useState('');
  const [directDropoffContactName, setDirectDropoffContactName] = useState('');
  const [directDropoffContactPhone, setDirectDropoffContactPhone] = useState('');
  const [directPurchaseRequired, setDirectPurchaseRequired] = useState(false);
  const [directCustomerNotes, setDirectCustomerNotes] = useState('');
  const [directDriverNotes, setDirectDriverNotes] = useState('');
  const [directDeliveryQuote, setDirectDeliveryQuote] = useState<DirectDeliveryQuote | null>(null);


  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const loadPublicCampaigns = async () => {
      const { data, error } = await supabase!.rpc('get_active_public_advertising_campaigns');
      if (!active || error) return;
      setSiteAdvertisingCampaigns(Array.isArray(data) ? data as SiteAdvertisingCampaign[] : []);
    };
    void loadPublicCampaigns();
    const refresh = window.setInterval(() => void loadPublicCampaigns(), 60000);
    return () => { active = false; window.clearInterval(refresh); };
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    const connect = async (userId: string | null) => {
      if (channel) { await supabase!.removeChannel(channel); channel = null; }
      if (!userId) { if (active) { setNotifications([]); setNotificationUnread(0); } return; }
      const refresh = async () => {
        const { data } = await supabase!.from('notifications')
          .select('id,title,body,data,read_at,created_at')
          .eq('user_id', userId).eq('channel', 'in_app')
          .order('created_at', { ascending: false }).limit(30);
        if (active) {
          const rows = (data || []) as AppNotification[];
          setNotifications(rows);
          setNotificationUnread(rows.filter(item => !item.read_at).length);
        }
      };
      await refresh();
      if (!active) return;
      channel = supabase!.channel(`customer-notifications-${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => { void refresh(); })
        .subscribe();
    };
    void supabase.auth.getSession().then(({ data }) => connect(data.session?.user.id || null));
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => { void connect(session?.user.id || null); });
    return () => { active = false; authListener.subscription.unsubscribe(); if (channel) void supabase!.removeChannel(channel); };
  }, []);

  async function markNotificationRead(notificationId: string) {
    if (!supabase) return;
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return;
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() })
      .eq('id', notificationId).eq('user_id', sessionData.session.user.id);
    if (!error) {
      const wasUnread = notifications.some(item => item.id === notificationId && !item.read_at);
      setNotifications(items => items.map(item => item.id === notificationId ? { ...item, read_at: new Date().toISOString() } : item));
      if (wasUnread) setNotificationUnread(count => Math.max(0, count - 1));
    }
  }

  async function trackAdvertisingCampaignClick(campaignId: string) {
    if (!supabase) return;
    const { error } = await supabase.rpc('record_advertising_campaign_click', { p_campaign_id: campaignId });
    if (error) console.warn('تعذر تسجيل فتح رابط الإعلان.');
  }

  useEffect(() => {
    if (!supabase || typeof window === 'undefined') return;
    const consumePushCampaignClick = async (userId: string | null) => {
      if (!userId) return;
      const currentUrl = new URL(window.location.href);
      const campaignId = currentUrl.searchParams.get('mg_campaign');
      if (!campaignId) return;
      const target = currentUrl.searchParams.get('mg_target');
      const { error } = await supabase!.rpc('record_advertising_campaign_click', { p_campaign_id: campaignId });
      currentUrl.searchParams.delete('mg_campaign');
      currentUrl.searchParams.delete('mg_target');
      window.history.replaceState({}, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
      if (!error && target) {
        try {
          const destination = new URL(target, window.location.origin);
          if (destination.protocol === 'https:' || destination.origin === window.location.origin) {
            window.location.assign(destination.href);
          }
        } catch { /* Stay on the landing page if the stored target is malformed. */ }
      }
    };
    void supabase.auth.getSession().then(({ data }) => consumePushCampaignClick(data.session?.user.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      void consumePushCampaignClick(session?.user.id ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase) { setMessage('إعدادات Supabase غير مكتملة؛ خدمات الطلب متوقفة حتى استعادة الاتصال.'); return; }
    let active = true;
    const loadServices = async () => {
      const { data, error } = await supabase!.rpc('get_enabled_order_services');
      if (!active) return;
      if (error || !data) {
        setEnabledServices({ restaurant_online_order: false, whatsapp_order: false, phone_order: false, direct_delivery: false, self_pickup: false, driver_order_restaurant: false });
        setMessage('تعذر تحميل إعدادات خدمات الطلب؛ أوقفنا خيارات الطلب مؤقتاً لحماية العميل من بدء طلب غير متاح.');
        return;
      }
      setEnabledServices(current => ({ ...current, ...(data as Partial<typeof current>) }));
      setMessage(current => current === 'تعذر تحميل إعدادات خدمات الطلب؛ أوقفنا خيارات الطلب مؤقتاً لحماية العميل من بدء طلب غير متاح.' ? '' : current);
      if (!backgroundJobsEnabled && (data as { self_pickup?: boolean }).self_pickup) setFulfillmentType('pickup');
      else if (!(data as { self_pickup?: boolean }).self_pickup) setFulfillmentType('delivery');
      if (!(data as { driver_order_restaurant?: boolean }).driver_order_restaurant) setPhoneOrderMode('customer_called');
      if (!(data as { restaurant_online_order?: boolean }).restaurant_online_order && !(data as { whatsapp_order?: boolean }).whatsapp_order) setCart([]);
    };
    void loadServices();
    const poll = window.setInterval(() => { void loadServices(); }, 30000);
    return () => { active = false; window.clearInterval(poll); };
  }, []);

  useEffect(() => {
    if (analyticsConsent !== 'accepted' || pageViewTracked.current) return;
    pageViewTracked.current = true;
    void trackCustomerAnalytics('page_view');
    void trackCustomerAnalytics('restaurant_list_view');
  }, [analyticsConsent]);

  useEffect(() => {
    void loadRestaurants();
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        setCustomerSignedIn(true);
        void loadAddresses(data.session.user.id); void loadLatestActiveOrder(); void loadCustomerOrderHistory(data.session.user.id); void loadCustomerSupportTickets(data.session.user.id);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setCustomerSignedIn(true);
        void loadAddresses(session.user.id); void loadLatestActiveOrder(); void loadCustomerOrderHistory(session.user.id); void loadCustomerSupportTickets(session.user.id);
      } else {
        customerDataRequestIds.current.addresses += 1;
        customerDataRequestIds.current.history += 1; customerDataRequestIds.current.tickets += 1;
        setCustomerSignedIn(false); setCustomerOrderHistory([]); setCustomerHistoryLoading(false);
        setCustomerOrderRatings({}); setCustomerRatingDrafts({}); setCustomerSupportTickets([]); setSupportTicketLoading(false); setSupportReplyDrafts({});
        setAddresses([]); setSelectedAddressId(''); setCurrentOrderId(''); setOrderTracking(null); setPhoneOrderState(null);
      }
    });
    return () => listener.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!supabase || !customerSignedIn) return;
    let active = true;
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    const connect = async () => {
      const { data } = await supabase!.auth.getSession();
      const userId = data.session?.user.id;
      if (!active || !userId) return;
      channel = supabase!.channel(`customer-support-${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets', filter: `opened_by=eq.${userId}` }, () => { void loadCustomerSupportTickets(userId); })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_ticket_events' }, () => { void loadCustomerSupportTickets(userId); })
        .subscribe();
    };
    void connect();
    const poll = window.setInterval(() => { void loadCustomerSupportTickets(); }, 30000);
    return () => { active = false; window.clearInterval(poll); if (channel) void supabase!.removeChannel(channel); };
  }, [customerSignedIn]);
  useEffect(() => {
    if (!supabase || !currentOrderId) { setLiveLocation(null); return; }
    let active = true;
    const refresh = async () => {
      const { data, error } = await supabase!.rpc('get_customer_live_driver_location', { p_order_id: currentOrderId });
      if (!active || error) return;
      const row = Array.isArray(data) ? data[0] : data;
      setLiveLocation(row ? row as LiveLocation : null);
      setTrackingNow(Date.now());
    };
    void refresh();
    const channel = supabase.channel(`customer-live-driver-${currentOrderId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_live_locations', filter: `order_id=eq.${currentOrderId}` }, () => { void refresh(); })
      .subscribe();
    const poll = window.setInterval(() => { void refresh(); }, 20000);
    const clock = window.setInterval(() => setTrackingNow(Date.now()), 5000);
    return () => { active = false; window.clearInterval(poll); window.clearInterval(clock); void supabase!.removeChannel(channel); };
  }, [currentOrderId]);

  useEffect(() => {
    if (!supabase || !currentOrderId) { setOrderContact(null); return; }
    let active = true;
    const refreshContact = async () => {
      const { data, error } = await supabase!.rpc('get_active_order_contact', { p_order_id: currentOrderId });
      if (!active) return;
      if (error) { setOrderContact(null); return; }
      setOrderContact((data ?? null) as ActiveOrderContact | null);
    };
    void refreshContact();
    const timer = window.setInterval(() => { void refreshContact(); }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [currentOrderId]);

  useEffect(() => {
    setDeliveryOtp(null); setDeliveryOtpExpiresAt(null);
    if (!supabase || !currentOrderId) { setOrderTracking(null); return; }
    let active = true;
    const refreshTracking = async () => {
      setTrackingLoading(true);
      const { data, error } = await supabase!.rpc('get_customer_order_tracking', { p_order_id: currentOrderId });
      const { data: channelData } = await supabase!.from('orders').select('order_channel,whatsapp_status,whatsapp_opened_at,general_order_notes').eq('id', currentOrderId).maybeSingle();
      const { data: phoneData } = await supabase!.rpc('get_customer_phone_order_state', { p_order_id: currentOrderId });
       const { data: noteHistory } = await supabase!.from('order_note_history')
         .select('id,note_type,note_text,created_at').eq('order_id', currentOrderId).order('created_at', { ascending: true });
      if (!active) return;
      setPhoneOrderState((phoneData ?? null) as PhoneOrderState | null);
      if (!error && data) {
        const row = { ...(data as OrderTracking), ...(channelData || {}), note_history: noteHistory ?? [] } as OrderTracking;
        setOrderTracking(row);
        setCurrentOrderNumber(Number(row.order_number) || null);
      }
      setTrackingLoading(false);
    };
    void refreshTracking();
    const channel = supabase.channel(`customer-order-tracking-${currentOrderId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `id=eq.${currentOrderId}` }, () => { void refreshTracking(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_status_history', filter: `order_id=eq.${currentOrderId}` }, () => { void refreshTracking(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_note_history', filter: `order_id=eq.${currentOrderId}` }, () => { void refreshTracking(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items', filter: `order_id=eq.${currentOrderId}` }, () => { void refreshTracking(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_delivery_details', filter: `order_id=eq.${currentOrderId}` }, () => { void refreshTracking(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_delivery_events', filter: `order_id=eq.${currentOrderId}` }, () => { void refreshTracking(); })
      .subscribe();
    const poll = window.setInterval(() => { void refreshTracking(); }, 15000);
    return () => { active = false; window.clearInterval(poll); void supabase!.removeChannel(channel); };
  }, [currentOrderId]);

  async function loadLatestActiveOrder() {
    if (!supabase) return;
    const { data, error } = await supabase.from('orders')
      .select('id,order_number')
      .in('status', ['placed','confirmed','preparing','ready','assigned','picked_up','on_the_way'])
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!error && data?.id) {
      setCurrentOrderId(data.id);
      setCurrentOrderNumber(Number(data.order_number) || null);
    }
  }

  async function loadAddresses(expectedUserId?: string) {
    if (!supabase) return;
    const requestId = ++customerDataRequestIds.current.addresses;
    let userId = expectedUserId;
    if (!userId) {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData.session?.user.id;
    }
    if (!userId) return;
    const { data, error } = await supabase.from('customer_addresses')
      .select('id,label,recipient_name,recipient_phone,address_line,building,floor,apartment,delivery_notes,is_default')
      .eq('is_active', true).order('is_default', { ascending: false }).order('created_at', { ascending: false });
    const { data: latestSessionData } = await supabase.auth.getSession();
    if (requestId !== customerDataRequestIds.current.addresses || latestSessionData.session?.user.id !== userId) return;
    if (!error) {
      const rows = (data ?? []) as Address[];
      setAddresses(rows);
      if ((!selectedAddressId || !rows.some(row => row.id === selectedAddressId)) && rows.length && rows[0]) setSelectedAddressId(rows[0].id);
    } else setMessage(`تعذر تحميل العناوين: ${error.message}`);
  }

  async function loadCustomerOrderHistory(expectedUserId?: string) {
    if (!supabase) return;
    const requestId = ++customerDataRequestIds.current.history;
    let userId = expectedUserId;
    if (!userId) {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData.session?.user.id;
    }
    if (!userId) return;
    setCustomerHistoryLoading(true);
    const { data, error } = await supabase.rpc('get_customer_order_history', { p_limit: 30 });
    const { data: latestSessionData } = await supabase.auth.getSession();
    if (requestId !== customerDataRequestIds.current.history || latestSessionData.session?.user.id !== userId) return;
    setCustomerHistoryLoading(false);
    if (error) { setMessage(`تعذر تحميل سجل طلباتك: ${error.message}`); return; }
    const historyRows = Array.isArray(data) ? data as CustomerHistoryOrder[] : [];
    setCustomerOrderHistory(historyRows);
    const orderIds = historyRows.map(order => order.id);
    if (!orderIds.length) { setCustomerOrderRatings({}); return; }
    const [restaurantRatings, driverRatings, deliveryRatings] = await Promise.all([
      supabase.from('restaurant_ratings').select('order_id,rating').in('order_id', orderIds),
      supabase.from('driver_ratings').select('order_id,rating').in('order_id', orderIds),
      supabase.from('delivery_experience_ratings').select('order_id,rating').in('order_id', orderIds),
    ]);
    const { data: finalSession } = await supabase.auth.getSession();
    if (requestId !== customerDataRequestIds.current.history || finalSession.session?.user.id !== userId) return;
    const ratingMap: Record<string, CustomerOrderRatings> = {};
    for (const row of restaurantRatings.data ?? []) ratingMap[row.order_id] = { ...ratingMap[row.order_id], restaurant: Number(row.rating) };
    for (const row of driverRatings.data ?? []) ratingMap[row.order_id] = { ...ratingMap[row.order_id], driver: Number(row.rating) };
    for (const row of deliveryRatings.data ?? []) ratingMap[row.order_id] = { ...ratingMap[row.order_id], delivery: Number(row.rating) };
    setCustomerOrderRatings(ratingMap);
  }

  async function loadCustomerSupportTickets(expectedUserId?: string) {
    if (!supabase) return;
    const requestId = ++customerDataRequestIds.current.tickets;
    let userId = expectedUserId;
    if (!userId) {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData.session?.user.id;
    }
    if (!userId) return;
    setSupportTicketLoading(true);
    const { data, error } = await supabase.from('support_tickets')
      .select('id,order_id,subject,description,category,priority,status,created_at,updated_at')
      .eq('opened_by', userId).order('created_at', { ascending: false }).limit(50);
    if (requestId !== customerDataRequestIds.current.tickets) return;
    if (error) { setSupportTicketLoading(false); setMessage(`تعذر تحميل الشكاوى: ${error.message}`); return; }
    const rows = (data ?? []) as Omit<CustomerSupportTicket, 'events'>[];
    let events: CustomerSupportEvent[] = [];
    if (rows.length) {
      const result = await supabase.from('support_ticket_events')
        .select('id,ticket_id,event_type,message,created_at')
        .in('ticket_id', rows.map(row => row.id)).eq('is_internal', false).order('created_at', { ascending: true });
      if (!result.error) events = (result.data ?? []) as CustomerSupportEvent[];
    }
    const { data: latestSession } = await supabase.auth.getSession();
    if (requestId !== customerDataRequestIds.current.tickets || latestSession.session?.user.id !== userId) return;
    setCustomerSupportTickets(rows.map(ticket => ({ ...ticket, events: events.filter(event => event.ticket_id === ticket.id) })));
    setSupportTicketLoading(false);
  }

  async function submitOrderRatings(order: CustomerHistoryOrder) {
    if (!supabase) return;
    const draft = customerRatingDrafts[order.id] ?? { restaurant: '', driver: '', delivery: '', comment: '' };
    const current = customerOrderRatings[order.id] ?? {};
    const restaurant = draft.restaurant && current.restaurant === undefined ? Number(draft.restaurant) : null;
    const driver = draft.driver && current.driver === undefined ? Number(draft.driver) : null;
    const delivery = draft.delivery && current.delivery === undefined ? Number(draft.delivery) : null;
    if (restaurant === null && driver === null && delivery === null) return setMessage('اختر تقييماً واحداً على الأقل قبل الإرسال.');
    setBusy(true);
    const { data, error } = await supabase.rpc('customer_submit_order_ratings', {
      p_order_id: order.id, p_restaurant_rating: restaurant ?? undefined, p_driver_rating: driver ?? undefined,
      p_delivery_rating: delivery ?? undefined, p_comment: draft.comment.trim() || undefined,
    });
    setBusy(false);
    if (error) return setMessage(`تعذر حفظ التقييم: ${error.message}`);
    setCustomerOrderRatings(currentRatings => ({ ...currentRatings, [order.id]: { ...currentRatings[order.id], ...(restaurant !== null ? { restaurant } : {}), ...(driver !== null ? { driver } : {}), ...(delivery !== null ? { delivery } : {}) } }));
    setCustomerRatingDrafts(currentDrafts => ({ ...currentDrafts, [order.id]: { restaurant: '', driver: '', delivery: '', comment: '' } }));
    setMessage('شكراً لتقييمك. تم حفظ تقييماتك للطلب.');
    void data;
  }

  async function createCustomerSupportTicket() {
    if (!supabase) return;
    if (supportSubject.trim().length < 4 || supportDescription.trim().length < 10) return setMessage('أدخل عنواناً ووصفاً واضحاً للمشكلة.');
    setBusy(true);
    const { data, error } = await supabase.rpc('customer_create_support_ticket', {
      p_order_id: asNullableRpcUuid(supportOrderId || null), p_category: supportCategory,
      p_subject: supportSubject.trim(), p_description: supportDescription.trim(),
    });
    setBusy(false);
    if (error) return setMessage(`تعذر إرسال الشكوى: ${error.message}`);
    setSupportSubject(''); setSupportDescription(''); setSupportOrderId('');
    setMessage(`تم إرسال الشكوى. رقم المتابعة: ${String(data).slice(0, 8)}`);
    await loadCustomerSupportTickets();
  }

  async function replyToCustomerSupportTicket(ticketId: string) {
    if (!supabase) return;
    const reply = (supportReplyDrafts[ticketId] ?? '').trim();
    if (reply.length < 2) return setMessage('اكتب رسالة قبل الإرسال.');
    setBusy(true);
    const { error } = await supabase.rpc('customer_reply_support_ticket', { p_ticket_id: ticketId, p_message: reply });
    setBusy(false);
    if (error) return setMessage(`تعذر إرسال الرد: ${error.message}`);
    setSupportReplyDrafts(currentReplies => ({ ...currentReplies, [ticketId]: '' }));
    setMessage('تم إرسال ردك إلى فريق الدعم.');
    await loadCustomerSupportTickets();
  }

  async function reorderPreviousOrder(order: CustomerHistoryOrder) {
    if (!supabase) return setMessage('إعدادات الاتصال غير مكتملة.');
    if (!order.restaurant_id || order.order_channel === 'direct' || order.items.length === 0) {
      return setMessage('هذا الطلب لا يحتوي على قائمة مطعم قابلة لإعادة الطلب من الكتالوج.');
    }
    setBusy(true); setMessage('جارٍ التحقق من توفر المطعم والمنتجات والخيارات الحالية...');
    const { data: restaurantData, error: restaurantError } = await supabase.from('restaurants')
      .select('id,name,slug,description,city,address_line,phone,logo_path,cover_path,estimated_prep_minutes,online_orders_enabled,whatsapp_orders_enabled,phone_orders_enabled')
      .eq('id', order.restaurant_id).eq('status', 'active').maybeSingle();
    if (restaurantError || !restaurantData) { setBusy(false); return setMessage('المطعم غير متاح حالياً، لذلك لا يمكن إعادة الطلب.'); }
    const restaurant = restaurantData as Restaurant;
    const canOrder = (enabledServices.restaurant_online_order && restaurant.online_orders_enabled)
      || (enabledServices.whatsapp_order && restaurant.whatsapp_orders_enabled);
    if (!canOrder) { setBusy(false); return setMessage('قنوات الطلب لهذا المطعم متوقفة حالياً.'); }

    const productIds = [...new Set(order.items.map(item => item.product_id).filter((id): id is string => Boolean(id)))];
    if (order.items.some(item => !item.product_id)) { setBusy(false); return setMessage('بعض منتجات الطلب السابق لم تعد مرتبطة بمنتجات حالية؛ افتح قائمة المطعم لاختيار البدائل.'); }
    const [productResult, categoryResult] = await Promise.all([
      supabase.from('products').select('id,restaurant_id,category_id,name,description,image_path,price_minor,sort_order')
        .eq('restaurant_id', restaurant.id).eq('is_available', true).in('id', productIds),
      supabase.from('categories').select('id,name,sort_order').eq('restaurant_id', restaurant.id).eq('is_active', true).order('sort_order'),
    ]);
    if (productResult.error || (productResult.data ?? []).length !== productIds.length) {
      setBusy(false); return setMessage('بعض منتجات الطلب السابق غير متاحة حالياً. لم تتم إضافة أي منتج إلى السلة.');
    }
    const productRows = (productResult.data ?? []) as Product[];
    const productMap = new Map(productRows.map(product => [product.id, product]));
    const { data: optionData, error: optionError } = await supabase.from('product_options')
      .select('id,product_id,name,option_type,is_required,min_selections,max_selections')
      .in('product_id', productIds).order('sort_order');
    if (optionError) { setBusy(false); return setMessage('تعذر التحقق من خيارات المنتجات الحالية.'); }
    const optionRows = (optionData ?? []) as Option[];
    const optionIds = optionRows.map(option => option.id);
    let valueRows: OptionValue[] = [];
    if (optionIds.length) {
      const { data: valueData, error: valueError } = await supabase.from('product_option_values')
        .select('id,option_id,name,price_delta_minor').in('option_id', optionIds).eq('is_available', true).order('sort_order');
      if (valueError) { setBusy(false); return setMessage('تعذر التحقق من خيارات المنتجات الحالية.'); }
      valueRows = (valueData ?? []) as OptionValue[];
    }
    const selectedByProduct: Record<string, Record<string, string[]>> = {};
    const nextCart: CartLine[] = [];
    for (const item of order.items) {
      const product = item.product_id ? productMap.get(item.product_id) : undefined;
      if (!product) { setBusy(false); return setMessage(`المنتج «${item.product_name}» لم يعد متاحاً.`); }
      const oldOptions = Array.isArray(item.selected_options) ? item.selected_options : [];
      const selectedIds = oldOptions.map(option => String(option.id ?? '')).filter(Boolean);
      if (selectedIds.length !== oldOptions.length) { setBusy(false); return setMessage(`تعذر مطابقة خيارات «${item.product_name}» مع القائمة الحالية. افتح المطعم وعدّل الخيارات يدوياً.`); }
      const selectedValues = selectedIds.map(id => valueRows.find(value => value.id === id));
      if (selectedValues.some(value => !value)) { setBusy(false); return setMessage(`أحد خيارات «${item.product_name}» لم يعد متاحاً. لم تتم إعادة الطلب.`); }
      const validSelectedValues = selectedValues as OptionValue[];
      const productOptions = optionRows.filter(option => option.product_id === product.id);
      for (const option of productOptions) {
        const count = validSelectedValues.filter(value => value.option_id === option.id).length;
        if (count < option.min_selections || (option.is_required && count === 0) || count > option.max_selections) {
          setBusy(false); return setMessage(`تغيرت خيارات «${item.product_name}». افتح القائمة وحدد الخيارات الحالية قبل إعادة الطلب.`);
        }
      }
      if (validSelectedValues.some(value => !productOptions.some(option => option.id === value.option_id))) {
        setBusy(false); return setMessage(`تغيرت خيارات «${item.product_name}». افتح القائمة وحدد الخيارات الحالية قبل إعادة الطلب.`);
      }
      const selectedForProduct: Record<string, string[]> = {};
      for (const value of validSelectedValues) selectedForProduct[value.option_id] = [...(selectedForProduct[value.option_id] ?? []), value.id];
      selectedByProduct[product.id] = selectedForProduct;
      const key = `${product.id}:${validSelectedValues.map(value => value.id).sort().join(',')}`;
      const existing = nextCart.find(line => line.key === key);
      if (existing) existing.quantity += Number(item.quantity);
      else nextCart.push({ key, product, quantity: Number(item.quantity), selectedOptions: validSelectedValues });
    }
    setSelectedRestaurant(restaurant);
    setCategories((categoryResult.data ?? []) as Category[]);
    setProducts(productRows);
    setOptions(optionRows);
    setOptionValues(valueRows);
    setOptionSelections(selectedByProduct);
    setActiveCategory('all');
    setCart(nextCart);
    setDeliveryQuote(null);
    setFulfillmentType((order.fulfillment_type === 'pickup' || !backgroundJobsEnabled) && enabledServices.self_pickup ? 'pickup' : 'delivery');
    if (order.fulfillment_type === 'delivery' && !addresses.length) setMessage('تم تحميل المنتجات الحالية. أضف عنوان تسليم قبل حساب أجرة الطريق.');
    else setMessage('تم تحميل الطلب السابق من القائمة والأسعار الحالية. راجع السلة وأجرة الطريق ثم أكد الطلب من جديد.');
    setBusy(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function findNearbyRestaurants() {
    if (!supabase) return setNearbyMessage('إعدادات الاتصال غير مكتملة.');
    if (!navigator.geolocation) return setNearbyMessage('المتصفح لا يدعم تحديد الموقع الجغرافي. يمكنك متابعة التصفح والبحث يدوياً.');
    setNearbyLoading(true);
    setNearbyMessage('نطلب إذن موقعك لعرض المطاعم الأقرب. لن نحفظ موقعك ضمن ملفك الشخصي.');
    navigator.geolocation.getCurrentPosition(async position => {
      try {
        const { data, error } = await supabase!.rpc('get_nearby_restaurants', {
          p_latitude: position.coords.latitude,
          p_longitude: position.coords.longitude,
          p_limit: 50,
        });
        if (error) throw error;
        const rows = (data ?? []) as Array<NearbyRestaurant>;
        const map = Object.fromEntries(rows.map(row => [row.restaurant_id, row]));
        setNearbyRestaurants(map);
        setNearbyMode(true);
        setNearbyMessage(rows.length
          ? `تم ترتيب ${rows.length} مطعماً بحسب المسافة من موقعك التقريبي. المسافة للترتيب فقط، وأجرة التوصيل تُحسب لاحقاً حسب الطريق.`
          : 'لم نعثر على مطاعم نشطة لها موقع جغرافي مسجل حالياً. يمكنك متابعة قائمة المطاعم العادية.');
      } catch (error) {
        setNearbyMessage(error instanceof Error ? `تعذر تحميل المطاعم القريبة: ${error.message}` : 'تعذر تحميل المطاعم القريبة.');
      } finally {
        setNearbyLoading(false);
      }
    }, error => {
      setNearbyLoading(false);
      const reason = error.code === 1 ? 'لم تسمح بمشاركة الموقع.' : error.code === 3 ? 'انتهت مهلة تحديد الموقع.' : 'تعذر تحديد موقعك حالياً.';
      setNearbyMessage(`${reason} يمكنك متابعة التصفح دون مشاركة موقعك.`);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 });
  }

  const displayedRestaurants = useMemo(() => {
    if (!nearbyMode) return restaurants;
    return [...restaurants].sort((a, b) => {
      const aNearby = nearbyRestaurants[a.id];
      const bNearby = nearbyRestaurants[b.id];
      if (aNearby && bNearby) return aNearby.distance_meters - bNearby.distance_meters;
      if (aNearby) return -1;
      if (bNearby) return 1;
      return a.name.localeCompare(b.name, 'ar');
    });
  }, [restaurants, nearbyRestaurants, nearbyMode]);

  async function loadRestaurants() {
    if (!supabase) return;
    const url = new URL(window.location.href);
    const qrCode = url.searchParams.get('qr');
    const platformQrCode = url.searchParams.get('platform_qr');
    let qrRestaurantId: string | null = null;
    if (platformQrCode) {
      const { data: isValid, error: platformResolveError } = await supabase.rpc('resolve_platform_qr', { p_public_code: platformQrCode });
      if (!platformResolveError && isValid === true) {
        const scanKey = `dms-platform-qr-scan:${platformQrCode}`;
        // Avoid duplicate scan rows from React StrictMode; gracefully proceed if storage is blocked.
        if (reserveQrScan(scanKey)) {
          const analyticsIdentity = getAnalyticsTrackingContext();
          const { error: platformScanError } = await supabase.rpc('record_platform_qr_scan', {
            p_public_code: platformQrCode,
            p_source: url.searchParams.get('utm_source') || 'customer_web',
            p_campaign: url.searchParams.get('utm_campaign') ?? undefined,
            p_visitor_key: analyticsIdentity?.visitorKey ?? undefined,
            p_session_key: analyticsIdentity?.sessionKey ?? undefined,
            p_device_type: analyticsIdentity?.deviceType ?? 'unknown',
            p_browser_family: analyticsIdentity?.browserFamily ?? 'other',
          });
          if (platformScanError) { releaseQrScan(scanKey); console.debug('Platform QR scan was not stored.', platformScanError.message); }
        }
      } else {
        setMessage('رمز QR الرئيسي غير صالح. تم فتح الصفحة الرئيسية للمنصة.');
      }
      url.searchParams.delete('platform_qr');
    }
    if (qrCode) {
      const { data: resolved, error: resolveError } = await supabase.rpc('resolve_restaurant_qr', { p_public_code: qrCode });
      const resolvedRow = Array.isArray(resolved) ? resolved[0] : resolved;
      if (!resolveError && resolvedRow?.restaurant_id) {
        qrRestaurantId = String(resolvedRow.restaurant_id);
        const scanKey = `dms-qr-scan:${qrCode}`;
        // Brief debounce avoids duplicate React effect calls without suppressing later visits.
        if (reserveQrScan(scanKey)) {
          const analyticsIdentity = getAnalyticsTrackingContext();
          const { error: scanError } = await supabase.rpc('record_restaurant_qr_scan', {
            p_public_code: qrCode,
            p_source: url.searchParams.get('utm_source') || 'customer_web',
            p_coarse_region: undefined,
            p_campaign: url.searchParams.get('utm_campaign') ?? undefined,
            p_visitor_key: analyticsIdentity?.visitorKey ?? undefined,
            p_session_key: analyticsIdentity?.sessionKey ?? undefined,
            p_device_type: analyticsIdentity?.deviceType ?? 'unknown',
            p_browser_family: analyticsIdentity?.browserFamily ?? 'other',
          });
          if (scanError) { releaseQrScan(scanKey); console.debug('Restaurant QR scan was not stored.', scanError.message); }
        }
      } else {
        setMessage('رمز QR غير صالح أو أن المطعم غير نشط حالياً.');
      }
      url.searchParams.delete('qr');
    }
    if (qrCode || platformQrCode) window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    const { data, error } = await supabase.from('restaurants')
      .select('id,name,slug,description,city,address_line,phone,logo_path,cover_path,estimated_prep_minutes,online_orders_enabled,whatsapp_orders_enabled,phone_orders_enabled')
      .eq('status', 'active').order('name');
    if (error) { setMessage('تعذر تحميل المطاعم حالياً.'); return; }
    const rows = (data ?? []) as Restaurant[];
    setRestaurants(rows);
    if (qrRestaurantId) {
      const restaurant = rows.find(row => row.id === qrRestaurantId);
      if (restaurant) {
        await openRestaurant(restaurant);
        setMessage(`تم فتح قائمة ${restaurant.name} عبر رمز QR.`);
      } else setMessage('المطعم المرتبط بهذا الرمز غير متاح حالياً.');
    }
  }
  async function openRestaurant(restaurant: Restaurant) {
    if (!supabase) return setMessage('تصفح القائمة يحتاج إعداد اتصال Supabase.');
    void trackCustomerAnalytics('restaurant_open', restaurant.id);
    setSelectedRestaurant(restaurant); setActiveCategory('all'); setLoadingMenu(true); setMessage('');
    const [c, p] = await Promise.all([
      supabase.from('categories').select('id,name,sort_order').eq('restaurant_id', restaurant.id).eq('is_active', true).order('sort_order'),
      supabase.from('products').select('id,restaurant_id,category_id,name,description,image_path,price_minor,sort_order').eq('restaurant_id', restaurant.id).eq('is_available', true).order('sort_order'),
    ]);
    if (c.error || p.error) { setMessage('تعذر تحميل قائمة الطعام.'); setLoadingMenu(false); return; }
    const categoryRows = (c.data ?? []) as Category[]; const productRows = (p.data ?? []) as Product[];
    setCategories(categoryRows); setProducts(productRows);
    const productIds = productRows.map(x => x.id);
    if (productIds.length) {
      const o = await supabase.from('product_options').select('id,product_id,name,option_type,is_required,min_selections,max_selections').in('product_id', productIds).order('sort_order');
      if (!o.error && o.data?.length) {
        const optionRows = o.data as Option[]; setOptions(optionRows);
        const v = await supabase.from('product_option_values').select('id,option_id,name,price_delta_minor').in('option_id', optionRows.map(x => x.id)).eq('is_available', true).order('sort_order');
        setOptionValues(v.error ? [] : (v.data ?? []) as OptionValue[]);
      } else { setOptions([]); setOptionValues([]); }
    } else { setOptions([]); setOptionValues([]); }
    setLoadingMenu(false);
  }
  const visibleProducts = useMemo(() => activeCategory === 'all' ? products : products.filter(p => p.category_id === activeCategory), [products, activeCategory]);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = cart.reduce((sum, line) => sum + line.quantity * (line.product.price_minor + line.selectedOptions.reduce((v, option) => v + option.price_delta_minor, 0)), 0);
  function setOptionChoice(productId: string, optionId: string, valueId: string, multiple: boolean, checked: boolean) {
    setOptionSelections(current => { const productChoices = current[productId] ?? {}; const existing = productChoices[optionId] ?? [];
      const next = multiple ? (checked ? [...existing, valueId] : existing.filter(x => x !== valueId)) : (checked ? [valueId] : []);
      return { ...current, [productId]: { ...productChoices, [optionId]: next } };
    });
  }
  function addToCart(product: Product) {
    const productOptions = options.filter(o => o.product_id === product.id); const selected = optionSelections[product.id] ?? {};
    for (const option of productOptions) { const count = (selected[option.id] ?? []).length;
      if ((option.is_required && count < Math.max(1, option.min_selections)) || count < option.min_selections || count > option.max_selections) { setMessage(`يرجى إكمال خيارات ${option.name} قبل الإضافة.`); return; }
    }
    if (cart.length && cart.some(line => line.product.restaurant_id !== product.restaurant_id)) { setMessage('كل طلب يجب أن يكون من مطعم واحد. أفرغ السلة قبل اختيار مطعم آخر.'); return; }
    const selectedValues = productOptions.flatMap(o => (selected[o.id] ?? []).map(id => optionValues.find(v => v.id === id)).filter((v): v is OptionValue => Boolean(v)));
    void trackCustomerAnalytics('add_to_cart', product.restaurant_id);
    const key = `${product.id}:${selectedValues.map(v => v.id).sort().join(',')}`;
    setDeliveryQuote(null); setCart(current => { const found = current.find(x => x.key === key); return found ? current.map(x => x.key === key ? { ...x, quantity: x.quantity + 1 } : x) : [...current, { key, product, quantity: 1, selectedOptions: selectedValues }]; });
    setMessage('تمت إضافة المنتج إلى السلة.');
  }
  function changeQuantity(lineKey: string, delta: number) { setDeliveryQuote(null); setCart(current => current.map(x => x.key === lineKey ? { ...x, quantity: x.quantity + delta } : x).filter(x => x.quantity > 0)); }
  function removeCartLine(lineKey: string) { setDeliveryQuote(null); setCart(current => current.filter(line => line.key !== lineKey)); setMessage('تم حذف المنتج من السلة.'); }
  function clearCart() { setDeliveryQuote(null); setCart([]); setMessage('تم إفراغ السلة.'); }

  async function saveAddress() {
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    if (!addressLine.trim() || !latitude.trim() || !longitude.trim()) return setMessage('أدخل العنوان وخط العرض والطول لموقع التسليم.');
    const lat = Number(latitude), lon = Number(longitude); if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180) return setMessage('إحداثيات الموقع غير صحيحة.');
    setBusy(true); const { data, error } = await supabase.rpc('save_customer_address', { p_label: addressLabel, p_recipient_name: recipientName, p_recipient_phone: recipientPhone, p_address_line: addressLine, p_building: building, p_floor: floor, p_apartment: apartment, p_delivery_notes: deliveryNotes, p_latitude: lat, p_longitude: lon, p_is_default: addresses.length === 0 }); setBusy(false);
    if (error) setMessage(error.message); else { setDeliveryQuote(null); setMessage('تم حفظ عنوان التسليم.'); setAddressLine(''); await loadAddresses(); if (data) setSelectedAddressId(data as string); }
  }
  async function requireCustomerSession(prompt = 'سجّل الدخول أو أنشئ حساباً قبل تأكيد الطلب.') {
    if (!supabase) {
      setMessage('إعدادات Supabase غير مكتملة.');
      return null;
    }
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session) {
      setMessage(prompt);
      setAuthOpen(true);
      return null;
    }
    return data.session;
  }

  async function calculateDirectDeliveryQuote() {
    if (!backgroundJobsEnabled) return setMessage('الدليفري المباشر متوقف حتى تشغيل عامل المعالجة الخلفية.');
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    const values = [directPickupLatitude,directPickupLongitude,directDropoffLatitude,directDropoffLongitude].map(Number);
    if ([directPickupAddress,directDropoffAddress,directItemDescription,directPickupContactName,directPickupContactPhone,directDropoffContactName,directDropoffContactPhone].some(value => !value.trim()) ||
        values.some(value => !Number.isFinite(value)) || !directPickupLatitude || !directDropoffLatitude) {
      return setMessage('حدد موقعي الاستلام والتسليم وأدخل العنوان ووصف الغرض واسم ورقم هاتف الطرفين.');
    }
    const apiUrl = directDeliveryApiUrl;
    if (!apiUrl) return setMessage('خدمة الدليفري المباشر غير مضبوطة؛ يرجى إعداد عنوان Worker الخاص بالدليفري المباشر.');
    const session = await requireCustomerSession();
    if (!session) return;
    setBusy(true); setDirectDeliveryQuote(null); setMessage('جارٍ حساب مسافة الطريق للدليفري المباشر...');
    try {
      const response = await fetch(`${apiUrl.replace(/\/$/, '')}/delivery/direct-quote`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ pickup: { latitude: values[0], longitude: values[1] }, dropoff: { latitude: values[2], longitude: values[3] } })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'تعذر حساب أجرة الدليفري المباشر.');
      setDirectDeliveryQuote(result as DirectDeliveryQuote);
      setMessage('تم حساب أجرة الطريق. العرض صالح لمدة 10 دقائق.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر حساب أجرة الطريق.');
    } finally { setBusy(false); }
  }

  async function createDirectDeliveryOrder() {
    if (!backgroundJobsEnabled) return setMessage('الدليفري المباشر متوقف حتى تشغيل عامل المعالجة الخلفية.');
    if (!directDeliveryApiUrl) return setMessage('خدمة الدليفري المباشر غير متاحة حالياً؛ لم يتم نشر عامل الخدمة أو ضبط عنوانه.');
    if (!enabledServices.direct_delivery) return setMessage('خدمة الدليفري المباشر متوقفة حالياً.');

    if (!supabase || !directDeliveryQuote) return setMessage('احسب أجرة الطريق أولاً.');
    if (new Date(directDeliveryQuote.expires_at).getTime() <= Date.now()) return setMessage('انتهت صلاحية عرض السعر؛ أعد الحساب.');
    const session = await requireCustomerSession();
    if (!session) return;
    void trackCustomerAnalytics('checkout_start');
    setBusy(true);
    const { data, error } = await supabase.rpc('create_customer_direct_delivery_order_session23', {
      p_quote_id: directDeliveryQuote.quote_id,
      p_pickup_snapshot: { address_line: directPickupAddress.trim(), contact_name: directPickupContactName.trim(), contact_phone: directPickupContactPhone.trim() },
      p_dropoff_snapshot: { address_line: directDropoffAddress.trim(), contact_name: directDropoffContactName.trim(), contact_phone: directDropoffContactPhone.trim() },
      p_item_description: directItemDescription.trim(),
      p_pickup_contact_name: directPickupContactName.trim(),
      p_pickup_contact_phone: directPickupContactPhone.trim(),
      p_dropoff_contact_name: directDropoffContactName.trim(),
      p_dropoff_contact_phone: directDropoffContactPhone.trim(),
      p_purchase_required: directPurchaseRequired,
      p_customer_notes: directCustomerNotes.trim(),
      p_driver_notes: directDriverNotes.trim(),
      p_general_order_notes: directCustomerNotes.trim()
    });
    setBusy(false);
    if (error) return setMessage(error.message);
    const result = Array.isArray(data) ? data[0] : data;
    setCurrentOrderId(result?.order_id ?? '');
    if (result?.order_id) void trackCustomerOrderConversion(String(result.order_id));
    setCurrentOrderNumber(Number(result?.order_number ?? 0) || null);
    setMessage(`تم تسجيل طلب الدليفري المباشر رقم ${result?.order_number ?? ''}. ${directPurchaseRequired ? 'سيؤكد السائق قيمة الشراء، ولن يشتري قبل موافقتك.' : 'تم إدراج المهمة لإرسالها إلى السائقين.'}`);
    setDirectDeliveryQuote(null); setDirectItemDescription(''); setDirectCustomerNotes(''); setDirectDriverNotes('');
  }

  async function calculateDeliveryQuote() {
    if (!backgroundJobsEnabled) return setMessage('طلبات التوصيل متوقفة مؤقتاً حتى تشغيل عامل الإسناد والمعالجة الخلفية. يمكنك اختيار الاستلام الذاتي إذا كان متاحاً.');
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    if ((!cart.length && !selectedRestaurant) || !selectedAddressId) return setMessage('اختر المطعم وعنوان التسليم أولاً.');
    const apiUrl = import.meta.env.VITE_RESTAURANT_DELIVERY_API_URL as string | undefined;
    if (!apiUrl) return setMessage('خدمة أجرة توصيل المطاعم غير مضبوطة؛ يرجى إعداد عنوان Worker الخاص بطلبات المطاعم.');
    const session = await requireCustomerSession('سجّل الدخول لحساب أجرة التوصيل ومتابعة إتمام طلبك.');
    if (!session) return;
    setBusy(true); setMessage('جارٍ حساب مسافة الطريق وأجرة التوصيل...');
    try {
      const response = await fetch(`${apiUrl.replace(/\/$/, '')}/delivery/quote`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ restaurant_id: selectedRestaurant?.id ?? cart[0]?.product.restaurant_id, address_id: selectedAddressId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'تعذر حساب أجرة التوصيل.');
      setDeliveryQuote(result as DeliveryQuote);
      setMessage('تم حساب أجرة التوصيل حسب مسافة الطريق. العرض صالح لمدة 10 دقائق.');
    } catch (error) {
      setDeliveryQuote(null);
      setMessage(error instanceof Error ? error.message : 'تعذر حساب أجرة التوصيل.');
    } finally { setBusy(false); }
  }

  async function placeOrder() {
    if (fulfillmentType === 'delivery' && !backgroundJobsEnabled) return setMessage('طلبات التوصيل متوقفة مؤقتاً حتى تشغيل عامل الإسناد. يمكنك اختيار الاستلام الذاتي إذا كان متاحاً.');
    if (!enabledServices.restaurant_online_order) return setMessage('الطلب الإلكتروني من المطاعم متوقف حالياً.');
    const firstCartLine = cart[0];
    if (!firstCartLine) return setMessage('السلة فارغة.');
    const activeCartRestaurant = restaurants.find(row => row.id === firstCartLine.product.restaurant_id);
    if (!activeCartRestaurant?.online_orders_enabled) return setMessage('الطلب الإلكتروني غير متاح لهذا المطعم؛ استخدم قناة واتساب أو الهاتف المتاحة.');
    if (!activeCartRestaurant.id) return setMessage('تعذر تحديد المطعم المطلوب.');
    if (fulfillmentType === 'pickup' && !enabledServices.self_pickup) return setMessage('الاستلام الذاتي متوقف حالياً.');

    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    const session = await requireCustomerSession('سجّل الدخول أو أنشئ حساباً قبل تأكيد طلب المطعم.'); if (!session) return;
    if (fulfillmentType === 'delivery' && !selectedAddressId) return setMessage('أضف عنوان التسليم وحدده أولاً.');
    if (fulfillmentType === 'delivery' && (!deliveryQuote || new Date(deliveryQuote.expires_at).getTime() <= Date.now())) return setMessage('احسب أجرة التوصيل من مسافة الطريق قبل تأكيد الطلب.');
    const payload = cart.map(line => ({ product_id: line.product.id, quantity: line.quantity, option_value_ids: line.selectedOptions.map(x => x.id) }));
    void trackCustomerAnalytics('checkout_start', firstCartLine.product.restaurant_id);
    setBusy(true); const { data, error } = await supabase.rpc('create_customer_order_with_fulfillment_session23', { p_restaurant_id: activeCartRestaurant.id, p_fulfillment_type: fulfillmentType, p_address_id: asNullableRpcUuid(fulfillmentType === 'delivery' ? selectedAddressId : null), p_items: payload, p_restaurant_notes: restaurantNotes, p_driver_notes: fulfillmentType === 'delivery' ? driverOrderNotes || undefined : undefined, p_payment_method: 'cash', p_general_order_notes: generalOrderNotes }); setBusy(false);
    if (error) setMessage(error.message); else { const result = Array.isArray(data) ? data[0] : data; const createdOrderId = result?.order_id ?? ''; setCurrentOrderId(createdOrderId); setCurrentOrderNumber(Number(result?.order_number ?? 0) || null); if (createdOrderId) void trackCustomerOrderConversion(createdOrderId); setMessage(`تم تسجيل طلبك رقم ${result?.order_number ?? ''} بإجمالي ${formatSyp(Number(result?.total_syp ?? cartTotal))}. ${fulfillmentType === 'pickup' ? 'الطلب للاستلام الذاتي من المطعم، ولا حاجة إلى سائق.' : 'الدفع نقداً عند الاستلام.'}`); setCart([]); setDeliveryQuote(null); setRestaurantNotes(''); setDriverOrderNotes(''); setGeneralOrderNotes(''); setFulfillmentType(backgroundJobsEnabled || !enabledServices.self_pickup ? 'delivery' : 'pickup'); }
  }

  async function sendWhatsAppOrder() {
    const restaurant = selectedRestaurant;
    if (fulfillmentType === 'delivery' && !backgroundJobsEnabled) return setMessage('طلبات التوصيل عبر واتساب متوقفة مؤقتاً حتى تشغيل عامل الإسناد. يمكنك اختيار الاستلام الذاتي إذا كان متاحاً.');
    if (!enabledServices.whatsapp_order) return setMessage('الطلب عبر واتساب متوقف حالياً.');
    if (!restaurant || !restaurant.whatsapp_orders_enabled) return setMessage('الطلب عبر واتساب غير مفعل لهذا المطعم.');
    if (fulfillmentType === 'pickup' && !enabledServices.self_pickup) return setMessage('الاستلام الذاتي متوقف حالياً.');

    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    const session = await requireCustomerSession('سجّل الدخول أو أنشئ حساباً قبل إرسال طلب واتساب.');
    if (!session) return;
    if (!cart.length) return setMessage('اختر مطعماً وأضف المنتجات إلى السلة أولاً.');
    if (cart.some(line => line.product.restaurant_id !== restaurant.id)) return setMessage('يجب أن تحتوي السلة على منتجات من مطعم واحد.');
    if (!restaurant.phone) return setMessage('رقم واتساب المطعم غير متوفر حالياً.');
    if (fulfillmentType === 'delivery' && !selectedAddressId) return setMessage('أضف عنوان التسليم وحدده أولاً.');
    if (fulfillmentType === 'delivery' && (!deliveryQuote || new Date(deliveryQuote.expires_at).getTime() <= Date.now())) return setMessage('احسب أجرة التوصيل قبل إرسال الطلب عبر واتساب.');
    const phoneDigits = restaurant.phone.replace(/\D/g, '').replace(/^00/, '');
    if (phoneDigits.length < 8) return setMessage('رقم هاتف المطعم غير صالح لفتح واتساب.');
    const popup = window.open('about:blank', '_blank');
    if (!popup) return setMessage('اسمح بفتح النوافذ المنبثقة لإرسال الطلب عبر واتساب.');
    const payload = cart.map(line => ({ product_id: line.product.id, quantity: line.quantity, option_value_ids: line.selectedOptions.map(x => x.id) }));
    void trackCustomerAnalytics('checkout_start', restaurant.id);
    setBusy(true);
    const { data, error } = await supabase.rpc('create_customer_whatsapp_order_session23', {
      p_restaurant_id: restaurant.id,
      p_fulfillment_type: fulfillmentType,
      p_address_id: asNullableRpcUuid(fulfillmentType === 'delivery' ? selectedAddressId : null),
      p_items: payload,
      p_restaurant_notes: restaurantNotes,
      p_driver_notes: fulfillmentType === 'delivery' ? driverOrderNotes || undefined : undefined,
      p_payment_method: 'cash',
      p_general_order_notes: generalOrderNotes
    });
    setBusy(false);
    if (error) {
      popup.close();
      setMessage(error.message);
      return;
    }
    const result = Array.isArray(data) ? data[0] : data;
    const orderId = result?.order_id ?? '';
    if (orderId) void trackCustomerOrderConversion(String(orderId));
    const orderNumber = Number(result?.order_number ?? 0) || null;
    const restaurantPhone = String(result?.restaurant_phone || restaurant.phone).replace(/\D/g, '').replace(/^00/, '');
    const lines = cart.map(line => {
      const optionsText = line.selectedOptions.length ? ` (${line.selectedOptions.map(x => x.name).join('، ')})` : '';
      const unit = line.product.price_minor + line.selectedOptions.reduce((sum, option) => sum + option.price_delta_minor, 0);
      return `• ${line.product.name}${optionsText} × ${line.quantity} — ${formatSyp(unit * line.quantity)}`;
    });
    const address = fulfillmentType === 'delivery'
      ? addresses.find(item => item.id === selectedAddressId)
      : null;
    const messageLines = [
      `مرحباً ${restaurant.name}، أرسل لكم طلباً عبر منصة التوصيل.`,
      `رقم الطلب: ${orderNumber ?? '—'}`,
      ...lines,
      `طريقة الاستلام: ${fulfillmentType === 'delivery' ? 'توصيل' : 'استلام ذاتي'}`,
      ...(address ? [`عنوان التسليم: ${address.address_line}${address.building ? `، البناء ${address.building}` : ''}${address.floor ? `، الطابق ${address.floor}` : ''}${address.apartment ? `، الشقة ${address.apartment}` : ''}`,
        `اسم المستلم: ${address.recipient_name || name || 'غير محدد'}`,
        `هاتف المستلم: ${address.recipient_phone || phone || 'غير محدد'}`] : []),
      `ملاحظة عامة للطلب: ${generalOrderNotes || 'لا يوجد'}`,
      `ملاحظات المطعم: ${restaurantNotes || 'لا يوجد'}`,
      ...(fulfillmentType === 'delivery' && driverOrderNotes ? [`ملاحظات التوصيل: ${driverOrderNotes}`] : []),
      ...(fulfillmentType === 'delivery' ? [`أجرة التوصيل: ${formatSyp(Number(result?.delivery_fee_syp ?? 0))}`, `رسوم الخدمة: ${formatSyp(Number(result?.service_fee_syp ?? 0))}`] : []),
      `الإجمالي: ${formatSyp(Number(result?.total_syp ?? cartTotal))}`,
      'يرجى تأكيد توفر المنتجات والسعر والطلب. تسجيل الطلب في المنصة أو فتح واتساب لا يعني أن الرسالة أُرسلت أو أن المطعم وافق.'
    ];
    const waUrl = `https://wa.me/${restaurantPhone}?text=${encodeURIComponent(messageLines.join('\n'))}`;
    const { error: openedError } = await supabase.rpc('mark_customer_whatsapp_order_opened', { p_order_id: orderId });
    if (openedError) {
      popup.close();
      setCurrentOrderId(orderId);
      setCurrentOrderNumber(orderNumber);
      setMessage(`تم تسجيل الطلب رقم ${orderNumber ?? ''}، لكن تعذر تسجيل فتح واتساب: ${openedError.message}. لم نعتبر الرسالة مرسلة أو الطلب مؤكداً.`);
      return;
    }
    popup.location.href = waUrl;
    setCurrentOrderId(orderId);
    setCurrentOrderNumber(orderNumber);
    setMessage(`تم تسجيل الطلب رقم ${orderNumber ?? ''} وفتح واتساب برسالة جاهزة. لم يتم تأكيد إرسال الرسالة أو موافقة المطعم بعد.`);
    setCart([]);
    setDeliveryQuote(null);
    setRestaurantNotes('');
    setDriverOrderNotes('');
    setGeneralOrderNotes('');
    setFulfillmentType(backgroundJobsEnabled || !enabledServices.self_pickup ? 'delivery' : 'pickup');
  }

  async function createPhoneOrder() {
    if (!backgroundJobsEnabled) return setMessage('الطلب الهاتفي مع التوصيل متوقف مؤقتاً حتى تشغيل عامل الإسناد.');
    const restaurant = selectedRestaurant;
    if (!enabledServices.phone_order) return setMessage('الطلب عبر الهاتف متوقف حالياً.');
    if (!restaurant || !restaurant.phone_orders_enabled) return setMessage('الطلب عبر الهاتف غير مفعل لهذا المطعم.');
    if (phoneOrderMode === 'driver_calls' && !enabledServices.driver_order_restaurant) return setMessage('خدمة طلب السائق للطعام من المطعم متوقفة حالياً.');

    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    if (!selectedAddressId) return setMessage('اختر عنوان التسليم أولاً.');
    if (!deliveryQuote || new Date(deliveryQuote.expires_at).getTime() <= Date.now()) return setMessage('احسب أجرة التوصيل حسب الطريق أولاً.');
    if (phoneRequestDescription.trim().length < 3) return setMessage('اكتب تفاصيل الطعام أو الطلب الذي اتفقت عليه مع المطعم.');
    const expected = phoneOrderMode === 'driver_calls' && phoneExpectedAmount.trim() === ''
      ? 0
      : parseSypAmount(phoneExpectedAmount);
    if (expected === null) return setMessage('أدخل مبلغاً صحيحاً بالليرة السورية دون كسور.');
    if (phoneOrderMode === 'customer_called' && expected <= 0) return setMessage('أدخل السعر الذي اتفقت عليه مع المطعم.');
    const session = await requireCustomerSession('سجّل الدخول أو أنشئ حساباً قبل إنشاء الطلب الهاتفي.');
    if (!session) return;
    void trackCustomerAnalytics('checkout_start', restaurant.id);
    setBusy(true);
    const { data, error } = await supabase.rpc('create_customer_phone_order_session23', {
      p_restaurant_id: restaurant.id,
      p_address_id: selectedAddressId,
      p_route_quote_id: deliveryQuote.quote_id,
      p_contact_mode: phoneOrderMode,
      p_request_description: phoneRequestDescription.trim(),
      p_expected_restaurant_amount_syp: expected,
      p_customer_notes: restaurantNotes,
      p_driver_notes: driverOrderNotes,
      p_general_order_notes: generalOrderNotes
    });
    setBusy(false);
    if (error) return setMessage(error.message);
    const result = Array.isArray(data) ? data[0] : data;
    setCurrentOrderId(result?.order_id ?? '');
    if (result?.order_id) void trackCustomerOrderConversion(String(result.order_id));
    setCurrentOrderNumber(Number(result?.order_number ?? 0) || null);
    setMessage(`تم تسجيل الطلب الهاتفي رقم ${result?.order_number ?? ''}. ${phoneOrderMode === 'driver_calls' ? 'سيستلم السائق المهمة ويتصل بالمطعم لتأكيد السعر؛ لن يشتري قبل موافقتك إذا تغير السعر.' : 'سجلنا السعر الذي اتفقت عليه مع المطعم، وسيتم إرسال مهمة التوصيل للسائق.'}`);
    setPhoneRequestDescription('');
    setPhoneExpectedAmount('');
    setPhoneOrderState(null);
  }

  async function issueDeliveryOtp() {
    if (!supabase || !currentOrderId) return;
    setDeliveryOtpBusy(true); setMessage('');
    const { data, error } = await supabase.rpc('customer_issue_delivery_otp', { p_order_id: currentOrderId });
    setDeliveryOtpBusy(false);
    if (error) { setMessage(error.message); return; }
    const result = data as { code?: string; expires_at?: string } | null;
    setDeliveryOtp(result?.code ?? null);
    setDeliveryOtpExpiresAt(result?.expires_at ?? null);
    if (!result?.code) setMessage('تعذر إصدار رمز التسليم. حاول مرة أخرى.');
  }

  async function respondToDirectPurchaseQuote(approve: boolean) {
    if (!supabase || !currentOrderId) return;
    setBusy(true);
    const { error } = await supabase.rpc('customer_respond_direct_purchase_quote', { p_order_id: currentOrderId, p_approve: approve });
    setBusy(false);
    if (error) return setMessage(error.message);
    setMessage(approve ? 'وافقت على قيمة الشراء. أصبح بإمكان السائق إتمام الشراء.' : 'رفضت قيمة الشراء. لن يشتري السائق، ويمكنه إرسال سعر جديد.');
    const { data: refreshed } = await supabase.rpc('get_customer_order_tracking', { p_order_id: currentOrderId });
    if (refreshed) setOrderTracking(refreshed as OrderTracking);
  }

  async function respondToPhoneQuote(approve: boolean) {
    if (!supabase || !currentOrderId) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('customer_respond_phone_order_quote', {
      p_order_id: currentOrderId, p_approve: approve
    });
    setBusy(false);
    if (error) return setMessage(error.message);
    setPhoneOrderState((data ?? null) as PhoneOrderState | null);
    setMessage(approve ? 'وافقت على السعر؛ أصبح بإمكان السائق شراء الطلب.' : 'رفضت السعر؛ تم إلغاء الطلب ومهمة السائق.');
  }

  async function authenticateCustomer() {
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    if (!/^\+[1-9]\d{7,14}$/.test(phone.trim())) return setMessage('اكتب رقم الهاتف مع رمز الدولة، مثال: +9639XXXXXXXX.');
    if (password.length < 8) return setMessage('كلمة المرور يجب ألا تقل عن 8 أحرف.');
    setBusy(true); setMessage('');
    const result = authMode === 'register'
      ? await supabase.auth.signUp({ phone: phone.trim(), password, options: { data: { full_name: name.trim() } } })
      : await supabase.auth.signInWithPassword({ phone: phone.trim(), password });
    setBusy(false);
    if (result.error) setMessage(result.error.message);
    else if (!result.data.session) setMessage('تم إنشاء الحساب. إذا كان تأكيد الهاتف مفعلاً في Supabase، عطّله لاستخدام الدخول دون SMS.');
    else { setMessage(authMode === 'register' ? 'تم إنشاء حساب العميل.' : 'تم تسجيل الدخول بنجاح.'); setAuthOpen(false); }
  }
  async function signOut() { if (supabase) await supabase.auth.signOut(); setMessage('تم تسجيل الخروج.'); }
  const publicImage = (path: string | null) => path && supabase ? supabase.storage.from('restaurant-menu-images').getPublicUrl(path).data.publicUrl : null;

  return <main className="shell" dir="rtl">
    <header className="menugo-glass-header"><img className="brand-mark" src={`${import.meta.env.BASE_URL}brand/menugo-mark.png`} alt="MenuGo"/><strong>{APP_NAME}</strong><span className="header-spacer"/>
      {isManagerPortalReturnVisible() && <a className="manager-return-link" href={`${import.meta.env.BASE_URL}admin-login/`}>لوحة التحكم</a>}
      <button type="button" className="header-auth-trigger" onClick={() => { setMessage(''); setAuthOpen(true); }}>{customerSignedIn ? 'حسابي' : 'تسجيل الدخول'}</button>
      <PwaInstallButton />
      <button type="button" className="notification-bell" aria-label={`الإشعارات، ${notificationUnread} غير مقروء`} aria-expanded={showNotificationPanel} onClick={() => setShowNotificationPanel(value => !value)}>🔔 {notificationUnread > 0 && <span className="notification-count">{notificationUnread}</span>}</button>
      <span className="cart-pill">السلة: {cartCount} · {formatSyp(cartTotal)}</span></header>
    {!customerSignedIn && siteAdvertisingCampaigns.filter(campaign => !dismissedSiteCampaigns.includes(campaign.id)).slice(0, 1).map(campaign => {
      const imageUrl = campaign.image_url?.startsWith('https://') ? campaign.image_url : null;
      const actionUrl = campaign.action_url && (campaign.action_url.startsWith('https://') || (campaign.action_url.startsWith('/') && !campaign.action_url.startsWith('//'))) ? campaign.action_url : null;
      return <aside className="site-advertising-banner" key={campaign.id} aria-label="إعلان من MenuGo">
        {imageUrl && <img src={imageUrl} alt="" loading="lazy" />}
        <div className="site-advertising-copy"><small>إعلان من MenuGo</small><strong>{campaign.title}</strong><p>{campaign.body}</p>
          {actionUrl && <a href={actionUrl} className="site-advertising-action" target={actionUrl.startsWith('https://') ? '_blank' : undefined} rel={actionUrl.startsWith('https://') ? 'noopener noreferrer' : undefined}>{campaign.action_label || 'اكتشف المزيد'}</a>}
        </div>
        <button type="button" className="site-advertising-dismiss" aria-label="إخفاء الإعلان" onClick={() => setDismissedSiteCampaigns(current => [...current, campaign.id])}>×</button>
      </aside>;
    })}
    {enabledServices.direct_delivery && <section className="cart-section direct-delivery-section">
      {import.meta.env.VITE_DIRECT_DELIVERY_API_URL ? <>
      <div className="catalog-heading"><h2>الدليفري المباشر</h2>
        <button className="secondary" onClick={() => setDirectDeliveryOpen(value => !value)}>{directDeliveryOpen ? 'إخفاء الخدمة' : 'طلب سائق مباشرةً'}</button>
      </div>
      <p className="hint">اطلب استلام غرض من أي عنوان وتسليمه إلى عنوان آخر، دون الحاجة إلى اختيار مطعم مسجل.</p>
      {directDeliveryOpen && <div className="checkout-panel">
        <h3>موقع الاستلام</h3>
        <label>عنوان الاستلام<input value={directPickupAddress} onChange={e=>{setDirectPickupAddress(e.target.value);setDirectDeliveryQuote(null);}} placeholder="اسم المتجر أو العنوان بالتفصيل"/></label>
        <div className="address-grid">
          <label>اسم جهة الاستلام<input value={directPickupContactName} onChange={e=>setDirectPickupContactName(e.target.value)} /></label>
          <label>هاتف جهة الاستلام<input dir="ltr" value={directPickupContactPhone} onChange={e=>setDirectPickupContactPhone(normalizeDigits(e.target.value))} /></label>
        </div>
        <h3>موقع التسليم</h3>
        <label>عنوان التسليم<input value={directDropoffAddress} onChange={e=>{setDirectDropoffAddress(e.target.value);setDirectDeliveryQuote(null);}} placeholder="العنوان بالتفصيل"/></label>
        <DualLocationMapPicker
          pickup={{ latitude: directPickupLatitude, longitude: directPickupLongitude, address: directPickupAddress }}
          dropoff={{ latitude: directDropoffLatitude, longitude: directDropoffLongitude, address: directDropoffAddress }}
          onPickupChange={(lat,lng,address)=>{setDirectPickupLatitude(lat);setDirectPickupLongitude(lng);if(address)setDirectPickupAddress(address);setDirectDeliveryQuote(null);}}
          onDropoffChange={(lat,lng,address)=>{setDirectDropoffLatitude(lat);setDirectDropoffLongitude(lng);if(address)setDirectDropoffAddress(address);setDirectDeliveryQuote(null);}}
        />
        <div className="address-grid">
          <label>اسم المستلم<input value={directDropoffContactName} onChange={e=>setDirectDropoffContactName(e.target.value)} /></label>
          <label>هاتف المستلم<input dir="ltr" value={directDropoffContactPhone} onChange={e=>setDirectDropoffContactPhone(normalizeDigits(e.target.value))} /></label>
        </div>
        <label>وصف الغرض أو الطلب<textarea value={directItemDescription} onChange={e=>setDirectItemDescription(e.target.value)} placeholder="مثلاً: استلام طرد من المتجر، أو شراء غرض محدد..."/></label>
        <details className="direct-delivery-extra">
          <summary>خيارات إضافية (اختيارية)</summary>
          <label className="fulfillment-choice"><input type="checkbox" checked={directPurchaseRequired} onChange={e=>{setDirectPurchaseRequired(e.target.checked);setDirectDeliveryQuote(null);}}/> السائق سيشتري الغرض نيابةً عني</label>
          {directPurchaseRequired && <p className="hint">سيطلب السائق موافقتك على قيمة الشراء قبل الدفع، ولن يشتري قبل موافقتك.</p>}
          <label>ملاحظات للسائق<textarea value={directDriverNotes} onChange={e=>setDirectDriverNotes(e.target.value)} placeholder="تعليمات تساعد السائق (اختياري)"/></label>
          <label>ملاحظة عامة للطلب<textarea value={directCustomerNotes} onChange={e=>setDirectCustomerNotes(e.target.value)} maxLength={1500} placeholder="أي تفاصيل إضافية (اختياري)"/></label>
        </details>
        {!directDeliveryApiUrl && <p className="notice">خدمة الدليفري المباشر غير متاحة حالياً؛ لم يتم نشر عامل الخدمة أو ضبط عنوانه. لن يمكن حساب السعر أو تأكيد الطلب حتى اكتمال إعداد الخدمة.</p>}
        <button className="secondary" disabled={busy || !directDeliveryApiUrl || !backgroundJobsEnabled} onClick={()=>void calculateDirectDeliveryQuote()}>{busy ? 'جارٍ الحساب...' : 'حساب أجرة التوصيل حسب الطريق'}</button>
        {directDeliveryQuote && <div className="quote-details">
          <p>مسافة الطريق: <strong>{(directDeliveryQuote.distance_meters/1000).toFixed(2)} كم</strong> · الزمن التقديري: <strong>{Math.ceil(directDeliveryQuote.duration_seconds/60)} دقيقة</strong></p>
          <p>أجرة التوصيل: <strong>{formatSyp(directDeliveryQuote.delivery_fee_syp)}</strong></p>
          <p>رسوم الخدمة: <strong>{formatSyp(directDeliveryQuote.service_fee_syp)}</strong></p>
          <small>المزود: {directDeliveryQuote.provider} · صالح حتى {new Date(directDeliveryQuote.expires_at).toLocaleTimeString('ar-SY-u-nu-latn')}</small>
        </div>}
        <button className="place-order" disabled={busy || !backgroundJobsEnabled || !directDeliveryQuote} onClick={()=>void createDirectDeliveryOrder()}>تأكيد طلب الدليفري المباشر</button>
      </div>}
      </> : <div className="direct-delivery-unavailable"><h2>الدليفري المباشر</h2><p className="notice">الخدمة غير متاحة حالياً لأن عامل حساب أجرة الدليفري المباشر لم يُنشر بعد. يمكنك استخدام توصيل طلبات المطاعم حالياً.</p></div>}
    </section>}

    {showNotificationPanel && <section className="notification-panel" aria-label="الإشعارات">
      <h2>آخر الإشعارات</h2>
      {notifications.length === 0 ? <p className="hint">لا توجد إشعارات حالياً.</p> : <ul>{notifications.slice(0, 8).map(item => {
        const isCampaign = item.data?.notification_type === 'marketing_campaign';
        const campaignId = typeof item.data?.campaign_id === 'string' ? item.data.campaign_id : '';
        const imageUrl = typeof item.data?.image_url === 'string' && item.data.image_url.startsWith('https://') ? item.data.image_url : '';
        const actionUrl = typeof item.data?.action_url === 'string' && (item.data.action_url.startsWith('https://') || (item.data.action_url.startsWith('/') && !item.data.action_url.startsWith('//'))) ? item.data.action_url : '';
        const actionLabel = typeof item.data?.action_label === 'string' ? item.data.action_label : 'اكتشف المزيد';
        return <li key={item.id} className={`${item.read_at ? 'is-read' : 'is-unread'} ${isCampaign ? 'is-campaign-notification' : ''}`}>
          <div className="notification-item-content">
            {isCampaign && <small className="notification-campaign-label">إعلان من MenuGo</small>}
            {imageUrl && <img className="notification-campaign-image" src={imageUrl} alt="صورة الإعلان" loading="lazy" />}
            <strong>{item.title}</strong><p>{item.body}</p><small>{new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
            {actionUrl && <a className="notification-campaign-action" href={actionUrl} target="_blank" rel="noopener noreferrer"
              onClick={() => { if (campaignId) void trackAdvertisingCampaignClick(campaignId); }}>
              {actionLabel}
            </a>}
          </div>
          {!item.read_at && <button className="secondary" onClick={() => void markNotificationRead(item.id)}>تحديد كمقروء</button>}
        </li>;
      })}</ul>}
    </section>}
    <section className="hero menugo-crystal-hero"><p className="eyebrow">منصة طلب الطعام والتوصيل</p><h1>مطاعمك المفضلة، وطلبك حتى باب البيت</h1><p>تصفح المطاعم وقوائم الطعام بحرية. سجّل الدخول عند تأكيد طلبك لتتابع طلباتك بأمان.</p>
      <div className="hero-highlights"><span>مطاعم متنوعة</span><span>طلب سهل وآمن</span><span>حتى باب البيت</span></div>
      <p className="currency-note">جميع الأسعار والحسابات بالليرة السورية ({PLATFORM_CURRENCY_LABEL}) حصراً.</p>
    </section>

    {authOpen && <div className="auth-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setAuthOpen(false); }}>
      <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-dialog-title">
        <button type="button" className="auth-dialog-close" aria-label="إغلاق" onClick={() => {setAuthOpen(false);setRegistrationChoice(false);}}>×</button>
        {customerSignedIn ? <><p className="eyebrow">حساب MenuGo</p><h2 id="auth-dialog-title">أهلاً بك في حسابك</h2><p>أنت مسجل الدخول ويمكنك متابعة طلباتك وإدارة حسابك.</p><button className="auth-dialog-primary" onClick={() => setAuthOpen(false)}>متابعة التصفح</button><button className="secondary" onClick={() => { void signOut(); setAuthOpen(false); }}>تسجيل الخروج</button></> : registrationChoice ? <div className="auth-card"><p className="eyebrow">إنشاء حساب جديد</p><h2 id="auth-dialog-title">اختر نوع الحساب</h2><p className="auth-dialog-caption">حدد طريقة استخدامك لـ MenuGo.</p><button className="auth-dialog-primary" onClick={()=>{setRegistrationChoice(false);setAuthMode('register');setMessage('');}}>عميل — إنشاء حساب عميل</button><button className="secondary" onClick={()=>{window.location.href='deliverydriver://?mode=register';}}>سائق — الانتقال إلى تطبيق السائق</button><p className="hint">تسجيل السائق الجديد يتم من تطبيق MenuGo للسائقين، ويخضع طلب الانضمام لموافقة الإدارة.</p><button className="secondary" onClick={()=>setRegistrationChoice(false)}>رجوع</button></div> : <div className="auth-card"><p className="eyebrow">حساب العميل</p><h2 id="auth-dialog-title">{authMode === 'register' ? 'إنشاء حساب عميل جديد' : 'تسجيل الدخول'}</h2><p className="auth-dialog-caption">{authMode === 'register' ? 'أنشئ حسابك لتأكيد الطلبات ومتابعتها.' : 'سجّل الدخول لمتابعة طلباتك وتأكيد مشترياتك.'}</p>{authMode === 'register' && <><label>الاسم الكامل</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="اسمك"/></>}<label>رقم الهاتف مع رمز الدولة</label><input dir="ltr" value={phone} onChange={e=>setPhone(normalizeDigits(e.target.value))} placeholder="+9639XXXXXXXX" inputMode="tel"/><label>كلمة المرور</label><input type="password" autoComplete={authMode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={e=>setPassword(e.target.value)} placeholder="8 أحرف على الأقل"/><button className="auth-dialog-primary" disabled={busy} onClick={authenticateCustomer}>{busy ? 'يرجى الانتظار...' : authMode === 'register' ? 'إنشاء الحساب' : 'تسجيل الدخول'}</button>{authMode === 'login' && <button className="secondary" onClick={()=>{setRegistrationChoice(true);setMessage('');}}>إنشاء حساب جديد</button>}
        {authMode === 'register' && <button className="secondary" onClick={()=>{setAuthMode('login');setMessage('');}}>لدي حساب بالفعل</button>}{message && <p role="status">{message}</p>}</div>}
      </section>
    </div>}

    {customerSignedIn && <section className="customer-order-history-panel">
      <div className="catalog-heading"><div><p className="eyebrow">حساب العميل</p><h2>طلباتي السابقة</h2><p className="hint">يمكنك مراجعة الطلبات وإعادة طلب المنتجات التي ما زالت متوفرة. ستُستخدم الأسعار والخيارات الحالية، ولن يُرسل طلب جديد قبل تأكيدك.</p></div>
        <button className="secondary" disabled={customerHistoryLoading} onClick={() => void loadCustomerOrderHistory()}>{customerHistoryLoading ? 'جارٍ التحديث...' : 'تحديث السجل'}</button></div>
      {customerHistoryLoading && customerOrderHistory.length === 0 ? <p className="empty-state">جارٍ تحميل سجل الطلبات...</p>
        : customerOrderHistory.length === 0 ? <p className="empty-state">لا توجد طلبات سابقة في هذا الحساب.</p>
        : <div className="customer-history-grid">{customerOrderHistory.map(order => <article className="customer-history-card" key={order.id}>
          <div className="customer-history-card-heading"><div><strong>الطلب #{order.order_number}</strong><small>{order.restaurant_name || 'خدمة توصيل مباشر'} · {new Date(order.placed_at).toLocaleString('ar-SY-u-nu-latn')}</small></div>
            <span className="pill">{ORDER_STATUS_LABELS[order.status] || order.status}</span></div>
          <p>{CHANNEL_LABEL_FOR_CUSTOMER[order.order_channel] || order.order_channel} · {order.fulfillment_type === 'pickup' ? 'استلام ذاتي' : 'مع التوصيل'} · {formatSyp(Number(order.total_syp))} ل.س</p>
          <details><summary>عرض المنتجات ({order.items.length})</summary><ul>{order.items.map(item => <li key={item.id}>{item.product_name} × {item.quantity} — {formatSyp(Number(item.line_total_syp))} ل.س</li>)}</ul></details>
          {order.order_channel !== 'direct' && order.items.length > 0 && <button className="secondary" disabled={busy} onClick={() => void reorderPreviousOrder(order)}>إعادة الطلب من القائمة الحالية</button>}
          {(order.order_channel === 'direct' || order.items.length === 0) && <small className="hint">هذا الطلب لا يحتوي على منتجات مطعم قابلة لإعادة الطلب من الكتالوج.</small>}
          {order.status === 'delivered' && <div className="customer-order-rating">
            <h4>تقييم تجربتك في هذا الطلب</h4>
            {(() => {
              const saved = customerOrderRatings[order.id] ?? {};
              const draft = customerRatingDrafts[order.id] ?? { restaurant: '', driver: '', delivery: '', comment: '' };
              const setDraft = (key: keyof CustomerRatingDraft, value: string) => setCustomerRatingDrafts(current => ({ ...current, [order.id]: { ...(current[order.id] ?? { restaurant: '', driver: '', delivery: '', comment: '' }), [key]: value } }));
              const hasDriver = Boolean(order.assigned_driver?.driver_id);
              const canRateRestaurant = order.order_channel !== 'direct' && saved.restaurant === undefined;
              const canRateDriver = hasDriver && saved.driver === undefined;
              const canRateDelivery = order.fulfillment_type === 'delivery' && saved.delivery === undefined;
              const hasPendingRating = canRateRestaurant || canRateDriver || canRateDelivery;
              return <>
                {order.order_channel !== 'direct' && <label>تقييم المطعم<select disabled={!canRateRestaurant} value={saved.restaurant !== undefined ? String(saved.restaurant) : draft.restaurant} onChange={event => setDraft('restaurant', event.target.value)}><option value="">اختر من 1 إلى 5</option>{[5,4,3,2,1].map(value => <option key={value} value={value}>{value} نجوم</option>)}</select>{saved.restaurant !== undefined && <small>تم تسجيله: {saved.restaurant}/5</small>}</label>}
                {hasDriver && <label>تقييم السائق<select disabled={!canRateDriver} value={saved.driver !== undefined ? String(saved.driver) : draft.driver} onChange={event => setDraft('driver', event.target.value)}><option value="">اختر من 1 إلى 5</option>{[5,4,3,2,1].map(value => <option key={value} value={value}>{value} نجوم</option>)}</select>{saved.driver !== undefined && <small>تم تسجيله: {saved.driver}/5</small>}</label>}
                {order.fulfillment_type === 'delivery' && <label>تقييم تجربة التوصيل<select disabled={!canRateDelivery} value={saved.delivery !== undefined ? String(saved.delivery) : draft.delivery} onChange={event => setDraft('delivery', event.target.value)}><option value="">اختر من 1 إلى 5</option>{[5,4,3,2,1].map(value => <option key={value} value={value}>{value} نجوم</option>)}</select>{saved.delivery !== undefined && <small>تم تسجيله: {saved.delivery}/5</small>}</label>}
                <label className="wide">تعليق اختياري<textarea rows={2} maxLength={1200} value={draft.comment} onChange={event => setDraft('comment', event.target.value)} placeholder="شاركنا رأيك في التجربة..."/></label>
                {hasPendingRating && <button className="secondary" disabled={busy || !((canRateRestaurant && draft.restaurant) || (canRateDriver && draft.driver) || (canRateDelivery && draft.delivery))} onClick={() => void submitOrderRatings(order)}>إرسال التقييم</button>}
                {!hasPendingRating && <small className="hint">اكتملت التقييمات المتاحة لهذا الطلب. شكراً لمشاركتك.</small>}
              </>;
            })()}
          </div>}
        </article>)}</div>}
    </section>}

    {customerSignedIn && <details className="customer-support-panel customer-support-collapsible">
      <summary><span>الشكاوى والبلاغات</span><span className="support-summary-hint">اضغط لفتح القسم</span></summary>
      <div className="customer-support-content">
      <div className="catalog-heading"><div><p className="eyebrow">المساعدة وخدمة العملاء</p><p className="hint">أرسل شكوى مرتبطة بطلب أو استفساراً عاماً، وتابع ردود فريق الدعم وحالة المعالجة.</p></div><button className="secondary" disabled={supportTicketLoading} onClick={() => void loadCustomerSupportTickets()}>{supportTicketLoading ? 'جارٍ التحديث...' : 'تحديث الشكاوى'}</button></div>
      <div className="customer-support-form">
        <label>الطلب المرتبط (اختياري)<select value={supportOrderId} onChange={event => setSupportOrderId(event.target.value)}><option value="">استفسار عام بدون طلب</option>{customerOrderHistory.map(order => <option key={order.id} value={order.id}>طلب #{order.order_number} · {order.restaurant_name || 'دليفري مباشر'}</option>)}</select></label>
        <label>نوع المشكلة<select value={supportCategory} onChange={event => setSupportCategory(event.target.value)}><option value="order_issue">مشكلة في الطلب</option><option value="restaurant">شكوى على المطعم</option><option value="driver">شكوى على السائق</option><option value="delivery">مشكلة في التوصيل</option><option value="payment">مشكلة في الدفع</option><option value="other">أخرى</option></select></label>
        <label>عنوان الشكوى<input value={supportSubject} onChange={event => setSupportSubject(event.target.value)} maxLength={150} placeholder="اكتب عنواناً مختصراً"/></label>
        <label>شرح المشكلة<textarea value={supportDescription} onChange={event => setSupportDescription(event.target.value)} rows={4} maxLength={5000} placeholder="اشرح المشكلة والتفاصيل المهمة..."/></label>
        <button className="place-order" disabled={busy || supportSubject.trim().length < 4 || supportDescription.trim().length < 10} onClick={() => void createCustomerSupportTicket()}>إرسال الشكوى</button>
      </div>
      <div className="customer-support-tickets">
        <h3>شكاواك السابقة</h3>
        {supportTicketLoading ? <p className="empty-state">جارٍ تحميل الشكاوى...</p> : customerSupportTickets.length === 0 ? <p className="empty-state">لا توجد شكاوى مسجلة.</p> : customerSupportTickets.map(ticket => <article className="customer-support-ticket" key={ticket.id}>
          <div><strong>{ticket.subject}</strong><span className={`support-status support-${ticket.status}`}>{({open:'مفتوحة',in_progress:'قيد المعالجة',resolved:'تم الحل',closed:'مغلقة'} as Record<string,string>)[ticket.status] ?? ticket.status}</span></div>
          <small>{ticket.order_id ? `مرتبطة بطلب ${customerOrderHistory.find(order => order.id === ticket.order_id)?.order_number ? `#${customerOrderHistory.find(order => order.id === ticket.order_id)?.order_number}` : ''}` : 'استفسار عام'} · {new Date(ticket.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
          <p>{ticket.description}</p>
          <div className="customer-support-thread">{ticket.events.map(event => <article key={event.id}><strong>{event.event_type === 'customer_reply' ? 'أنت' : event.event_type === 'support_reply' ? 'فريق الدعم' : 'النظام'}</strong>{event.message && <p>{event.message}</p>}<small>{new Date(event.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></article>)}</div>
          {ticket.status !== 'closed' && <div className="customer-support-reply"><textarea rows={2} value={supportReplyDrafts[ticket.id] ?? ''} onChange={event => setSupportReplyDrafts(current => ({ ...current, [ticket.id]: event.target.value }))} placeholder="أضف رسالة أو معلومة لفريق الدعم..."/><button className="secondary" disabled={busy || (supportReplyDrafts[ticket.id] ?? '').trim().length < 2} onClick={() => void replyToCustomerSupportTicket(ticket.id)}>إرسال رد</button></div>}
        </article>)}
      </div>
      </div>
    </details>}

    <section className="catalog"><div className="catalog-heading"><div><p className="eyebrow">اكتشف المطاعم</p><h2>المطاعم المتاحة</h2></div><div className="nearby-tools"><span>{restaurants.length} مطعم</span><button className="secondary" disabled={nearbyLoading} onClick={findNearbyRestaurants}>{nearbyLoading ? 'جارٍ تحديد الموقع...' : nearbyMode ? 'تحديث المطاعم الأقرب' : 'اعثر على الأقرب إلى موقعي'}</button>{nearbyMode && <button className="text-button" onClick={() => { setNearbyMode(false); setNearbyRestaurants({}); setNearbyMessage(''); }}>إلغاء ترتيب المسافة</button>}</div></div>
      {nearbyMessage && <p className="nearby-message" role="status">{nearbyMessage}</p>}
      {!restaurants.length ? <p className="empty-state">لا توجد مطاعم نشطة للعرض حالياً، أو لم يتم ربط قاعدة البيانات بعد.</p> : <div className="restaurant-grid">{displayedRestaurants.map(r => { const near = nearbyRestaurants[r.id]; return <button className={`restaurant-tile ${selectedRestaurant?.id === r.id ? 'selected' : ''}`} key={r.id} onClick={() => void openRestaurant(r)}><div className="restaurant-image">{publicImage(r.cover_path) ? <img src={publicImage(r.cover_path)!} alt=""/> : <span>🍽️</span>}</div><div className="restaurant-tile-brand">{publicImage(r.logo_path) ? <img src={publicImage(r.logo_path)!} alt={`شعار ${r.name}`}/> : <span aria-hidden="true">{r.name.slice(0,1)}</span>}<div><strong>{r.name}</strong><small>{r.city} · {r.estimated_prep_minutes} دقيقة تحضير</small></div></div>{near && <small className="nearby-distance">{near.distance_meters < 1000 ? `${Math.round(near.distance_meters)} متر` : `${(near.distance_meters / 1000).toFixed(1)} كم`} · {near.is_open_now === null ? 'ساعات العمل غير محددة' : near.is_open_now ? 'مفتوح الآن' : 'مغلق حالياً'}</small>}{near && <small className={near.is_deliverable ? 'nearby-eligible' : 'nearby-ineligible'}>{near.is_deliverable ? `التوصيل متاح${near.delivery_zone_name ? ` · ${near.delivery_zone_name}` : ''}` : near.delivery_zone_name ? 'لا توجد أجرة توصيل مفعّلة لهذه المنطقة' : 'خارج نطاق التوصيل إلى موقعك'}</small>}<span className="tile-link">عرض القائمة</span></button>; })}</div>}
    </section>

    {selectedRestaurant && <section className="menu-section"><div className="menu-title"><div><p className="eyebrow">قائمة المطعم</p><h2>{selectedRestaurant.name}</h2><p>{selectedRestaurant.description || selectedRestaurant.address_line}</p></div><button className="secondary" onClick={() => { setSelectedRestaurant(null); setProducts([]); setCategories([]); }}>العودة للمطاعم</button></div>
      <div className="category-tabs"><button className={activeCategory === 'all' ? 'active' : ''} onClick={() => setActiveCategory('all')}>الكل</button>{categories.map(c => <button className={activeCategory === c.id ? 'active' : ''} key={c.id} onClick={() => setActiveCategory(c.id)}>{c.name}</button>)}</div>
      {loadingMenu ? <p className="empty-state">جارٍ تحميل القائمة...</p> : !visibleProducts.length ? <p className="empty-state">لا توجد منتجات متاحة ضمن هذا التصنيف حالياً.</p> : <div className="menu-grid">{visibleProducts.map(p => <article className="menu-product" key={p.id}><div className="menu-product-image">{publicImage(p.image_path) ? <img src={publicImage(p.image_path)!} alt={p.name}/> : <span>🍴</span>}</div><div className="menu-product-body"><h3>{p.name}</h3>{p.description && <p>{p.description}</p>}<strong>{formatSyp(p.price_minor)}</strong>
        {options.filter(o => o.product_id === p.id).map(o => <fieldset className="option-preview" key={o.id}><legend><b>{o.name}</b>{o.is_required ? ' · مطلوب' : ' · اختياري'}{o.option_type === 'multiple' ? ` · اختر حتى ${o.max_selections}` : ' · اختر واحداً'}</legend>{optionValues.filter(v => v.option_id === o.id).map(v => <label className="option-choice" key={v.id}><input type={o.option_type === 'single' ? 'radio' : 'checkbox'} name={`${p.id}-${o.id}`} checked={(optionSelections[p.id]?.[o.id] ?? []).includes(v.id)} onChange={e => setOptionChoice(p.id, o.id, v.id, o.option_type === 'multiple', e.target.checked)} /> <span>{v.name}</span>{v.price_delta_minor > 0 && <small>+{formatSyp(v.price_delta_minor)}</small>}</label>)}</fieldset>)}
        {((enabledServices.restaurant_online_order && selectedRestaurant.online_orders_enabled) || (enabledServices.whatsapp_order && selectedRestaurant.whatsapp_orders_enabled)) && <button onClick={() => addToCart(p)}>إضافة للسلة</button>}</div></article>)}</div>}
    </section>}

    {currentOrderId && <section className="cart-section live-tracking-section order-tracking-page">
      <div className="catalog-heading">
        <div><p className="eyebrow">متابعة الطلب</p><h2>طلبك #{currentOrderNumber ?? ''}</h2></div>
        <span>{trackingLoading ? 'جارٍ تحديث التفاصيل...' : orderTracking ? (ORDER_STATUS_LABELS[orderTracking.status] || orderTracking.status) : 'تحميل تفاصيل الطلب'}</span>
      </div>
      {!orderTracking ? <p className="hint">جارٍ تحميل تفاصيل الطلب. إذا استمرت المشكلة، حدّث الصفحة أو تحقق من اتصال الإنترنت.</p> : <>
        {orderTracking.order_channel === 'phone' && phoneOrderState && <article className="tracking-info-card">
          <h3>تفاصيل الطلب الهاتفي</h3>
          <p>{phoneOrderState.contact_mode === 'customer_called' ? 'أنت اتصلت بالمطعم واتّفقت معه مسبقاً.' : 'السائق سيتصل بالمطعم نيابةً عنك.'}</p>
          <p>{phoneOrderState.request_description}</p>
          <p>المبلغ المتوقع للطعام: <strong>{formatSyp(Number(phoneOrderState.expected_restaurant_amount_syp))}</strong></p>
          <p>توفر المطعم: {phoneOrderState.restaurant_availability === 'available' ? 'متاح' : phoneOrderState.restaurant_availability === 'unavailable' ? 'غير متاح' : 'بانتظار تأكيد السائق'}</p>
          {phoneOrderState.quoted_restaurant_amount_syp !== null && <p>السعر الذي أكده المطعم: <strong>{formatSyp(Number(phoneOrderState.quoted_restaurant_amount_syp))}</strong></p>}
          {phoneOrderState.workflow_status === 'awaiting_customer_approval' && <>
            <p className="hint">السعر يختلف عن المبلغ المتوقع. لن يشتري السائق الطعام قبل موافقتك.</p>
            <div className="fulfillment-choice">
              <button className="place-order" disabled={busy} onClick={() => void respondToPhoneQuote(true)}>الموافقة على السعر</button>
              <button className="secondary" disabled={busy} onClick={() => void respondToPhoneQuote(false)}>رفض السعر وإلغاء الطلب</button>
            </div>
          </>}
          {phoneOrderState.workflow_status === 'approved_to_purchase' && <p className="hint">تم اعتماد السعر ويمكن للسائق شراء الطعام.</p>}
          {phoneOrderState.workflow_status === 'purchased' && <p className="hint">أكد السائق شراء الطعام ويكمل التوصيل.</p>}
        </article>}
        {orderTracking.order_channel === 'direct' && orderTracking.direct_delivery?.details && <article className="tracking-info-card">
          <h3>تفاصيل الدليفري المباشر</h3>
          <p>الغرض: <strong>{orderTracking.direct_delivery.details.item_description}</strong></p>
          <p>الاستلام: {orderTracking.direct_delivery.pickup_address?.address_line || 'العنوان المسجل'}</p>
          <p>التسليم: {orderTracking.delivery_address?.address_line || 'العنوان المسجل'}</p>
          {orderTracking.direct_delivery.details.purchase_required && <>
            <p>حالة الشراء: <strong>{orderTracking.direct_delivery.details.purchase_status === 'awaiting_approval' ? 'بانتظار موافقتك على السعر' : orderTracking.direct_delivery.details.purchase_status === 'approved_to_buy' ? 'تمت الموافقة وبإمكان السائق الشراء' : orderTracking.direct_delivery.details.purchase_status === 'purchased' ? 'تم تأكيد الشراء' : 'بانتظار تسعير السائق'}</strong></p>
            {orderTracking.direct_delivery.details.purchase_amount_syp !== null && <p>قيمة الشراء: <strong>{formatSyp(Number(orderTracking.direct_delivery.details.purchase_amount_syp))}</strong></p>}
            {orderTracking.direct_delivery.details.purchase_status === 'awaiting_approval' && <div className="fulfillment-choice">
              <button className="place-order" disabled={busy} onClick={() => void respondToDirectPurchaseQuote(true)}>الموافقة على قيمة الشراء</button>
              <button className="secondary" disabled={busy} onClick={() => void respondToDirectPurchaseQuote(false)}>رفض السعر</button>
            </div>}
          </>}
        </article>}
        {orderTracking.order_channel === 'whatsapp' && <article className="tracking-info-card">
          <h3>حالة طلب واتساب</h3>
          <strong>{orderTracking.whatsapp_status === 'confirmed' ? 'المطعم أكد الطلب' : orderTracking.whatsapp_status === 'rejected' ? 'المطعم رفض الطلب' : orderTracking.whatsapp_status === 'unavailable' ? 'المطعم غير متاح' : orderTracking.whatsapp_opened_at ? 'تم فتح واتساب — بانتظار تأكيد المطعم' : 'تم تسجيل الطلب — بانتظار فتح واتساب'}</strong>
          <p>فتح واتساب لا يثبت إرسال الرسالة، وإرسال الرسالة لا يعني موافقة المطعم.</p>
        </article>}
        <div className="tracking-status-grid">
          <article><small>{orderTracking.order_channel === 'direct' ? 'نوع الخدمة' : 'حالة تجهيز الطعام'}</small><strong>{orderTracking.order_channel === 'direct' ? 'دليفري مباشر' : restaurantProgress(orderTracking.status)}</strong><span>{orderTracking.order_channel === 'direct' ? 'استلام من عنوان وتسليم إلى عنوان آخر.' : 'تُحدّث بصورة مستقلة عن حالة التوصيل.'}</span></article>
          <article><small>طريقة الاستلام</small><strong>{orderTracking.fulfillment_type === 'pickup' ? 'استلام ذاتي من المطعم' : deliveryProgress(orderTracking.status)}</strong><span>{orderTracking.fulfillment_type === 'pickup' ? 'لا توجد مهمة سائق لهذا الطلب.' : orderTracking.delivery_assignment?.assignment_status === 'accepted' ? 'السائق قبل المهمة' : 'بانتظار تحديث مهمة التوصيل'}</span></article>
        </div>
        <div className="tracking-details-grid">
          <article className="tracking-info-card">
            <h3>المطعم</h3>
            <strong>{orderTracking.order_channel === 'direct' ? 'لا يوجد مطعم — استلام من العنوان المحدد' : orderTracking.restaurant?.name || 'المطعم'}</strong>
            <p>{orderTracking.restaurant?.address_line || ''}{orderTracking.restaurant?.city ? ` · ${orderTracking.restaurant.city}` : ''}</p>
            {orderTracking.restaurant?.phone && <a className="button-link" href={`tel:${orderTracking.restaurant.phone}`}>اتصال بالمطعم</a>}
          </article>
          {orderTracking.fulfillment_type === 'delivery' && <article className="tracking-info-card">
            <h3>عنوان التسليم</h3>
            <strong>{orderTracking.delivery_address?.label || 'عنوان التسليم'}</strong>
            <p>{orderTracking.delivery_address?.address_line || 'العنوان غير متوفر'}</p>
            {orderTracking.delivery_address?.building && <p>البناء: {orderTracking.delivery_address.building}</p>}
            {orderTracking.delivery_address?.floor && <p>الطابق: {orderTracking.delivery_address.floor}</p>}
            {orderTracking.delivery_address?.apartment && <p>الشقة: {orderTracking.delivery_address.apartment}</p>}
          </article>}
        </div>
        <div className="tracking-info-card">
          <h3>تفاصيل المنتجات</h3>
          {orderTracking.items.map(item => <div className="tracking-item-row" key={item.id}>
            <div><strong>{item.product_name}</strong><small>الكمية: {item.quantity}{item.selected_options?.length ? ` · ${item.selected_options.map(x => x.name).join('، ')}` : ''}</small></div>
            <strong>{formatSyp(Number(item.line_total_syp))}</strong>
          </div>)}
          <div className="tracking-money">
            <p><span>قيمة المنتجات</span><strong>{formatSyp(Number(orderTracking.subtotal_syp))}</strong></p>
            {Number(orderTracking.discount_syp) > 0 && <p><span>الخصم</span><strong>−{formatSyp(Number(orderTracking.discount_syp))}</strong></p>}
            <p><span>أجرة التوصيل</span><strong>{formatSyp(Number(orderTracking.delivery_fee_syp))}</strong></p>
            <p><span>رسوم الخدمة</span><strong>{formatSyp(Number(orderTracking.service_fee_syp))}</strong></p>
            <p className="tracking-grand-total"><span>المبلغ الإجمالي</span><strong>{formatSyp(Number(orderTracking.total_syp))}</strong></p>
          </div>
          <p className="hint">طريقة الدفع: {orderTracking.payment_method === 'cash' ? 'نقداً عند الاستلام' : orderTracking.payment_method} · حالة الدفع: {orderTracking.payment_status === 'paid' ? 'مدفوع' : orderTracking.payment_status === 'unpaid' ? 'غير مدفوع' : orderTracking.payment_status}</p>
        </div>
        {(orderTracking.general_order_notes || orderTracking.restaurant_notes || orderTracking.driver_notes) && <div className="tracking-info-card">
          <h3>ملاحظات الطلب</h3>
          {orderTracking.general_order_notes && <p><strong>ملاحظات عامة:</strong> {orderTracking.general_order_notes}</p>}
          {orderTracking.restaurant_notes && <p><strong>للمطعم:</strong> {orderTracking.restaurant_notes}</p>}
          {orderTracking.driver_notes && <p><strong>للسائق:</strong> {orderTracking.driver_notes}</p>}
          {orderTracking.fulfillment_type === 'delivery' && orderTracking.delivery_address?.delivery_notes && <p><strong>ملاحظات الوصول:</strong> {orderTracking.delivery_address.delivery_notes}</p>}
        </div>}
         {!!orderTracking.note_history?.length && <div className="tracking-info-card">
           <h3>سجل الملاحظات</h3>
           {orderTracking.note_history.map(note => <p key={note.id}>
             <strong>{note.note_type === 'general' ? 'ملاحظة عامة' : note.note_type === 'restaurant' ? 'ملاحظة المطعم' : 'ملاحظة السائق'}:</strong> {note.note_text}
             <small> · {new Date(note.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
           </p>)}
         </div>}
        {orderTracking?.fulfillment_type === 'delivery' && orderTracking.status === 'on_the_way' && <div className="tracking-info-card delivery-otp-card">
          <h3>رمز تأكيد استلام الطلب</h3>
          <p>اعرض الرمز للسائق بعد استلام طلبك. لا تشاركه مع أي شخص آخر قبل وصول الطلب.</p>
          {deliveryOtp ? <><strong className="delivery-otp-code" dir="ltr">{deliveryOtp}</strong>
            <small>صالح حتى: {deliveryOtpExpiresAt ? new Date(deliveryOtpExpiresAt).toLocaleTimeString('ar-SY-u-nu-latn') : '20 دقيقة'}</small></> : <button className="primary" disabled={deliveryOtpBusy} onClick={() => void issueDeliveryOtp()}>{deliveryOtpBusy ? 'جارٍ إصدار الرمز...' : 'إصدار رمز التسليم'}</button>}
          {deliveryOtp && <button className="secondary" disabled={deliveryOtpBusy} onClick={() => void issueDeliveryOtp()}>إصدار رمز جديد</button>}
        </div>}
        <div className="tracking-info-card">
          <h3>سجل مراحل الطلب</h3>
          <ol className="order-timeline">
            {orderTracking.status_history.length === 0 && <li><span className="timeline-dot"/><div><strong>تسجيل الطلب</strong><small>{new Date(orderTracking.placed_at).toLocaleString('ar-SY-u-nu-latn')}</small></div></li>}
            {orderTracking.status_history.map(event => <li key={event.id}><span className="timeline-dot"/><div><strong>{ORDER_STATUS_LABELS[event.new_status] || event.new_status}</strong><small>{new Date(event.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>{event.note && <small>{event.note}</small>}</div></li>)}
          </ol>
        </div>
      </>}
      {orderTracking && orderTracking.fulfillment_type === 'delivery' && orderContact?.available && orderContact.driver && <div className="order-contact-card">
        <h3>التواصل مع السائق</h3>
        <p><strong>{orderContact.driver.name || 'السائق المكلّف'}</strong></p>
        {orderContact.driver.avatar_url && <img className="driver-avatar" src={orderContact.driver.avatar_url} alt="صورة السائق" />}
        <p>المركبة: {[orderContact.driver.vehicle_type, orderContact.driver.vehicle_make, orderContact.driver.vehicle_model, orderContact.driver.vehicle_color].filter(Boolean).join(' · ') || 'غير محددة'}</p>
        {orderContact.driver.phone ? <a className="button-link" href={`tel:${orderContact.driver.phone}`}>اتصال بالسائق · {orderContact.driver.phone}</a> : <p className="hint">رقم هاتف السائق غير متوفر.</p>}
      </div>}
      {orderTracking?.fulfillment_type === 'delivery' && (orderTracking?.status === 'assigned' || orderTracking?.status === 'picked_up' || orderTracking?.status === 'on_the_way') ? (liveLocation && liveLocation.is_fresh && trackingNow - new Date(liveLocation.received_at).getTime() <= 90000 ? <>
        <div className="tracking-info-card"><h3>موقع السائق المباشر</h3>
          <p>السائق: <strong>{liveLocation.driver_name || 'السائق المكلّف'}</strong></p>
          <LiveDriverMap latitude={liveLocation.latitude} longitude={liveLocation.longitude} heading={liveLocation.heading_degrees}/>
          <small>آخر تحديث: {new Date(liveLocation.received_at).toLocaleString('ar-SY-u-nu-latn')} · الدقة التقريبية: {liveLocation.accuracy_meters == null ? 'غير متاحة' : `${Math.round(liveLocation.accuracy_meters)} متر`}</small>
        </div>
      </> : <p className="hint">تعذر الحصول على موقع حديث للسائق حالياً. لن نعرض موقعاً قديماً على أنه مباشر.</p>) : null}
    </section>}

    {selectedRestaurant && enabledServices.phone_order && selectedRestaurant.phone_orders_enabled && <details className="cart-section phone-order-section"><summary className="phone-order-summary"><strong>طلب عبر الهاتف</strong><span className="hint">خيار إضافي — {selectedRestaurant.name}</span></summary><div className="phone-order-content">
      <p className="hint">استخدم هذه الخدمة إذا اتفقت مع المطعم هاتفياً، أو إذا أردت أن يتصل السائق بالمطعم نيابةً عنك.</p>
      {selectedRestaurant.phone && <p><a className="button-link" href={`tel:${selectedRestaurant.phone}`}>اتصل بالمطعم · {selectedRestaurant.phone}</a></p>}
      <div className="checkout-panel">
        <label><input type="radio" name="phone-order-mode" checked={phoneOrderMode === 'customer_called'} onChange={() => setPhoneOrderMode('customer_called')} /> اتصلت بالمطعم واتّفقت على الطلب والسعر</label>
        {enabledServices.driver_order_restaurant && <label><input type="radio" name="phone-order-mode" checked={phoneOrderMode === 'driver_calls'} onChange={() => setPhoneOrderMode('driver_calls')} /> السائق يتصل بالمطعم نيابةً عني</label>}
        <label>تفاصيل الطعام أو الطلب<textarea value={phoneRequestDescription} onChange={e=>setPhoneRequestDescription(e.target.value)} placeholder="اكتب الأصناف والكميات والإضافات وأي تفاصيل اتفقت عليها..." /></label>
        {phoneOrderMode === 'customer_called' ? <label>السعر المتفق عليه مع المطعم (ل.س)<input type="number" min="1" value={phoneExpectedAmount} onChange={e=>setPhoneExpectedAmount(normalizeDigits(e.target.value))} placeholder="مثال: 75000" step="1" inputMode="numeric" /></label> :
          <label>السعر المتوقع إن وجد (ل.س)<input type="number" min="0" value={phoneExpectedAmount} onChange={e=>setPhoneExpectedAmount(normalizeDigits(e.target.value))} placeholder="اتركه 0 إذا لم تعرف السعر" step="1" inputMode="numeric" /></label>}
        <details className="checkout-address-details"><summary>إضافة عنوان جديد (اختياري)</summary>
        <div className="address-grid">
          <label>اسم العنوان<input value={addressLabel} onChange={e=>setAddressLabel(e.target.value)} placeholder="المنزل"/></label>
          <label>اسم المستلم<input value={recipientName} onChange={e=>setRecipientName(e.target.value)} placeholder="الاسم"/></label>
          <label>هاتف المستلم<input dir="ltr" value={recipientPhone} onChange={e=>setRecipientPhone(normalizeDigits(e.target.value))} placeholder="+963..."/></label>
          <label>العنوان بالتفصيل<input value={addressLine} onChange={e=>setAddressLine(e.target.value)} placeholder="الشارع والحي"/></label>
          <MapPicker title="حدد عنوان التسليم على الخريطة" latitude={latitude} longitude={longitude} onChange={(lat,lng,address)=>{setLatitude(lat);setLongitude(lng);if(address)setAddressLine(address);}}/>
          <label>خط العرض<input dir="ltr" value={latitude} onChange={e=>setLatitude(e.target.value)} placeholder="33.5138"/></label>
          <label>خط الطول<input dir="ltr" value={longitude} onChange={e=>setLongitude(e.target.value)} placeholder="36.2765"/></label>
        </div>
        <button className="secondary" disabled={busy} onClick={()=>void saveAddress()}>حفظ عنوان التسليم</button></details>
        {!backgroundJobsEnabled && <p className="notice">الطلب الهاتفي مع التوصيل متوقف حتى تشغيل عامل الإسناد الخلفي.</p>}
        <label>عنوان التسليم المحفوظ</label>
        <select value={selectedAddressId} onChange={e=>{setSelectedAddressId(e.target.value);setDeliveryQuote(null);}}>
          <option value="">اختر عنوان التسليم</option>
          {addresses.map(a=><option key={a.id} value={a.id}>{a.label} — {a.address_line}</option>)}
        </select>
        <button className="secondary" disabled={busy || !selectedAddressId || !backgroundJobsEnabled} onClick={()=>void calculateDeliveryQuote()}>حساب أجرة التوصيل حسب الطريق</button>
        {deliveryQuote && <p className="hint">أجرة التوصيل: {formatSyp(deliveryQuote.delivery_fee_syp)} · رسوم الخدمة: {formatSyp(deliveryQuote.service_fee_syp)} · الإجمالي المتوقع: {formatSyp((parseSypAmount(phoneExpectedAmount) ?? 0)+deliveryQuote.total_delivery_charges_syp)} · صالح حتى {new Date(deliveryQuote.expires_at).toLocaleTimeString('ar-SY-u-nu-latn')}</p>}
        <label>ملاحظة عامة للطلب<textarea value={generalOrderNotes} onChange={e=>setGeneralOrderNotes(e.target.value)} maxLength={1500} placeholder="ملاحظة عامة للطلب"/></label>
         <label>ملاحظة للمطعم<textarea value={restaurantNotes} onChange={e=>setRestaurantNotes(e.target.value)} maxLength={1500} placeholder="مثلاً: بدون بصل أو تقليل الملح"/></label>
         <label>ملاحظات للسائق<textarea value={driverOrderNotes} onChange={e=>setDriverOrderNotes(e.target.value)} placeholder="تعليمات إضافية للسائق" /></label>
        <button className="place-order" disabled={busy || !backgroundJobsEnabled || !selectedAddressId || !deliveryQuote} onClick={()=>void createPhoneOrder()}>{busy ? 'جارٍ تسجيل الطلب...' : 'تسجيل الطلب الهاتفي وطلب سائق'}</button>
      </div></div></details>}

    {cart.length > 0 && <section className="cart-section"><div className="catalog-heading"><h2>سلتك</h2><strong>{formatSyp(cartTotal)}</strong><button className="secondary" type="button" onClick={clearCart}>إفراغ السلة</button></div>{cart.map(line => <div className="cart-line" key={line.key}><span>{line.product.name}{line.selectedOptions.length > 0 && <small className="cart-options">الإضافات: {line.selectedOptions.map(x => x.name).join('، ')}</small>}</span><div><button type="button" onClick={() => changeQuantity(line.key, -1)} aria-label="إنقاص">−</button><b>{line.quantity}</b><button type="button" onClick={() => changeQuantity(line.key, 1)} aria-label="زيادة">+</button><button className="secondary" type="button" onClick={() => removeCartLine(line.key)} aria-label={`حذف ${line.product.name}`}>حذف</button></div><strong>{formatSyp((line.product.price_minor + line.selectedOptions.reduce((v, option) => v + option.price_delta_minor, 0)) * line.quantity)}</strong></div>)}
      <div className="checkout-panel">
      <h3>طريقة الاستلام</h3>
      {!backgroundJobsEnabled && <p className="notice">التوصيل متوقف مؤقتاً لأن عامل الإسناد الخلفي غير مفعّل. يمكنك استخدام الاستلام الذاتي إذا كان متاحاً.</p>}
      <div className="fulfillment-choice">
        <label><input type="radio" name="fulfillment-type" checked={fulfillmentType === 'delivery'} disabled={!backgroundJobsEnabled} onChange={() => { setFulfillmentType('delivery'); setDeliveryQuote(null); }} /> مع التوصيل إلى عنواني</label>
        {enabledServices.self_pickup && <label><input type="radio" name="fulfillment-type" checked={fulfillmentType === 'pickup'} onChange={() => { setFulfillmentType('pickup'); setDeliveryQuote(null); }} /> استلام ذاتي من المطعم</label>}
      </div>
      {fulfillmentType === 'delivery' ? <>
        <h3>عنوان التسليم</h3>
        {addresses.length > 0 && <><label>اختر عنواناً محفوظاً</label><select value={selectedAddressId} onChange={e=>{setSelectedAddressId(e.target.value);setDeliveryQuote(null);}}><option value="">اختر العنوان</option>{addresses.map(a=><option key={a.id} value={a.id}>{a.label} — {a.address_line}{a.is_default ? ' (افتراضي)' : ''}</option>)}</select></>}
        <details className="checkout-address-details"><summary>إضافة عنوان جديد (اختياري)</summary>
        <div className="address-grid">
          <label>اسم العنوان<input value={addressLabel} onChange={e=>setAddressLabel(e.target.value)} placeholder="المنزل"/></label>
          <label>اسم المستلم<input value={recipientName} onChange={e=>setRecipientName(e.target.value)} placeholder="الاسم"/></label>
          <label>رقم هاتف المستلم<input dir="ltr" value={recipientPhone} onChange={e=>setRecipientPhone(normalizeDigits(e.target.value))} placeholder="+963..."/></label>
          <label>العنوان بالتفصيل<input value={addressLine} onChange={e=>setAddressLine(e.target.value)} placeholder="الشارع، الحي، أقرب نقطة دالة"/></label>
          <label>البناء<input value={building} onChange={e=>setBuilding(e.target.value)}/></label>
          <label>الطابق<input value={floor} onChange={e=>setFloor(e.target.value)}/></label>
          <label>الشقة<input value={apartment} onChange={e=>setApartment(e.target.value)}/></label>
          <MapPicker title="اختر عنوان التسليم على الخريطة" latitude={latitude} longitude={longitude} onChange={(lat,lng,address)=>{setLatitude(lat);setLongitude(lng);if(address)setAddressLine(address);}}/>
          <label>خط العرض (Latitude)<input dir="ltr" value={latitude} onChange={e=>setLatitude(e.target.value)} placeholder="مثال: 33.5138"/></label>
          <label>خط الطول (Longitude)<input dir="ltr" value={longitude} onChange={e=>setLongitude(e.target.value)} placeholder="مثال: 36.2765"/></label>
          <label className="wide">ملاحظات الوصول<input value={deliveryNotes} onChange={e=>setDeliveryNotes(e.target.value)} placeholder="علامة مميزة أو تعليمات الوصول"/></label>
        </div>
        <button className="secondary" disabled={busy} onClick={()=>void saveAddress()}>حفظ العنوان</button></details>
        <div className="delivery-quote-panel">
          <button className="secondary" disabled={busy || !selectedAddressId || !backgroundJobsEnabled} onClick={()=>void calculateDeliveryQuote()}>{busy ? 'يرجى الانتظار...' : 'حساب أجرة التوصيل حسب الطريق'}</button>
          {deliveryQuote && <div className="quote-details">
            <p>مسافة الطريق: <strong>{(deliveryQuote.distance_meters / 1000).toFixed(2)} كم</strong> · زمن الطريق التقديري: <strong>{Math.ceil(deliveryQuote.duration_seconds / 60)} دقيقة</strong></p>
            <p>أجرة التوصيل: <strong>{formatSyp(deliveryQuote.delivery_fee_syp)}</strong></p>
            <p>رسوم الخدمة: <strong>{formatSyp(deliveryQuote.service_fee_syp)}</strong></p>
            <p>الإجمالي التقديري: <strong>{formatSyp(cartTotal + deliveryQuote.total_delivery_charges_syp)}</strong></p>
            <small>مزود التوجيه: {deliveryQuote.provider} · صالح حتى {new Date(deliveryQuote.expires_at).toLocaleTimeString('ar-SY-u-nu-latn')}</small>
          </div>}
        </div>
      </> : <p className="hint pickup-note">ستستلم الطلب بنفسك من المطعم. لا يلزم إدخال عنوان توصيل، ولا تُضاف أجرة توصيل أو رسوم خدمة، ولن تُنشأ مهمة سائق.</p>}
      <details className="checkout-address-details"><summary>ملاحظات إضافية (اختيارية)</summary><div className="checkout-note-fields">
      <label>ملاحظة عامة للطلب<textarea value={generalOrderNotes} onChange={e=>setGeneralOrderNotes(e.target.value)} maxLength={1500} placeholder="ملاحظة عامة تظهر ضمن تفاصيل الطلب"/></label>
       <label>ملاحظة للمطعم<textarea value={restaurantNotes} onChange={e=>setRestaurantNotes(e.target.value)} placeholder="مثلاً: بدون بصل، أو تقليل الملح"/></label>
      {fulfillmentType === 'delivery' && <label>ملاحظة للسائق<textarea value={driverOrderNotes} onChange={e=>setDriverOrderNotes(e.target.value)} placeholder="مثلاً: الاتصال عند الوصول، أو علامة مميزة للمنزل"/></label>}
      </div></details>
      <div className="quote-details checkout-total-review">
        <h3>مراجعة المبالغ قبل التأكيد</h3>
        <p>مجموع المنتجات والإضافات: <strong>{formatSyp(cartTotal)}</strong></p>
        {fulfillmentType === 'delivery' ? <>
          <p>أجرة التوصيل: <strong>{formatSyp(deliveryQuote?.delivery_fee_syp ?? 0)}</strong></p>
          <p>رسوم الخدمة: <strong>{formatSyp(deliveryQuote?.service_fee_syp ?? 0)}</strong></p>
          <p>الإجمالي المتوقع: <strong>{formatSyp(cartTotal + (deliveryQuote?.delivery_fee_syp ?? 0) + (deliveryQuote?.service_fee_syp ?? 0))}</strong></p>
          {!deliveryQuote && <small>احسب أجرة الطريق لعرض الإجمالي النهائي المتوقع.</small>}
        </> : <>
          <p>أجرة التوصيل: <strong>{formatSyp(0)}</strong></p>
          <p>رسوم الخدمة: <strong>{formatSyp(0)}</strong></p>
          <p>الإجمالي للاستلام الذاتي: <strong>{formatSyp(cartTotal)}</strong></p>
        </>}
        <small>هذه مبالغ تقديرية للعرض؛ قاعدة البيانات تعيد التحقق من الأسعار والتوفر وأجرة الطريق عند إنشاء الطلب.</small>
      </div>
      <p className="hint">طريقة الدفع المتاحة حالياً: نقداً. يتم اعتماد الأسعار والتحقق منها مجدداً داخل قاعدة البيانات عند تأكيد الطلب.</p>
      {enabledServices.restaurant_online_order && selectedRestaurant && selectedRestaurant.online_orders_enabled && <button className="place-order" disabled={busy || (fulfillmentType === 'delivery' && (!backgroundJobsEnabled || !selectedAddressId || !deliveryQuote))} onClick={()=>void placeOrder()}>{busy ? 'جارٍ تأكيد الطلب...' : fulfillmentType === 'pickup' ? 'تأكيد طلب الاستلام الذاتي' : 'تأكيد طلب التوصيل'}</button>}
      {enabledServices.whatsapp_order && selectedRestaurant && selectedRestaurant.whatsapp_orders_enabled && <button className="secondary" disabled={busy || !selectedRestaurant || !selectedRestaurant.phone || (fulfillmentType === 'delivery' && (!backgroundJobsEnabled || !selectedAddressId || !deliveryQuote))} onClick={()=>void sendWhatsAppOrder()}>{busy ? 'جارٍ تجهيز الطلب...' : 'تسجيل الطلب وفتحه عبر واتساب'}</button>}
      <p className="hint">سيُسجّل الطلب في المنصة أولاً، ثم يفتح واتساب برسالة جاهزة. يجب عليك الضغط على إرسال داخل واتساب؛ لا نعتبر فتح التطبيق دليلاً على إرسال الرسالة أو موافقة المطعم.</p>
    </div></section>}
    {analyticsConsent === null && <aside className="analytics-consent" role="dialog" aria-label="موافقة التحليلات الاختيارية"><div><strong>تحسين المنصة</strong><p>نستخدم تحليلات اختيارية ومجمعة لفهم الزيارات وتحسين تجربة الموقع. يسجل QR الرئيسي إجمالي المسحات ومصدر الرمز أو الحملة بصورة مجمعة دون عنوان IP أو هوية زائر؛ أما معرفات الجلسات وفئات الجهاز والمتصفح وتحليلات التصفح فتُسجل فقط بعد الموافقة. لا نخزن الاسم أو رقم الهاتف ضمن سجل التحليلات، ويمكنك الرفض ومتابعة استخدام المنصة.</p></div><div><button className="secondary" onClick={() => { saveAnalyticsConsent('rejected'); setAnalyticsConsent('rejected'); }}>رفض التحليلات</button><button className="place-order" onClick={() => { saveAnalyticsConsent('accepted'); setAnalyticsConsent('accepted'); }}>موافقة</button></div></aside>}
  </main>;
}
