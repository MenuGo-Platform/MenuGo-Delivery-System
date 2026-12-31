import { useCallback, useEffect, useMemo, useState } from 'react';
import { APP_NAME, formatSyp, parseSypAmount, normalizeDigits } from '@delivery/shared';
import type { Database } from '@delivery/shared';
import { supabase } from './lib/supabase';
import AdminLiveMap, { type AdminLiveDriver } from './LiveDriverMap';
import OperationsMap, { type OperationsMapDriver } from './OperationsMap';
import RestaurantManagement from './RestaurantManagement';
import CustomerManagement from './CustomerManagement';
import SupportDesk from './SupportDesk';
import ReportsCenter from './ReportsCenter';
import PlatformAnalytics from './PlatformAnalytics';
import NotificationCenter from './NotificationCenter';
import DriverProfileChangeRequests from './DriverProfileChangeRequests';
import DeliveryProofReview from './DeliveryProofReview';
import DriverStatistics from './DriverStatistics';
import DriverAnnouncements from './DriverAnnouncements';
import DeliveryZoneManagement from './DeliveryZoneManagement';
import { useAppFeedback } from '@delivery/ui';

type StaffNotification = { id: string; title: string; body: string; data?: Record<string, unknown> | null; read_at: string | null; created_at: string };
type SystemSettingKey = 'restaurant_online_order' | 'whatsapp_order' | 'phone_order' | 'direct_delivery' | 'self_pickup' | 'driver_order_restaurant' | 'sms_phone_verification';
type SystemSettingAudit = { id: number; setting_key: SystemSettingKey; old_enabled: boolean; new_enabled: boolean; changed_by: string | null; changed_at: string; actor_name: string | null };
type SystemSettingsPayload = { settings: Record<SystemSettingKey, { enabled: boolean; updated_at: string; updated_by: string | null }>; audit: SystemSettingAudit[] };
type RevenueSettings = { default_restaurant_commission_basis_points: number; restaurant_subscriptions_enabled: boolean; promotions_enabled: boolean; updated_at: string; audit: { id: number; old_settings: Record<string, unknown>; new_settings: Record<string, unknown>; changed_at: string; actor_name: string | null }[] };
type RestaurantCommission = { restaurant_id: string; restaurant_name: string; commission_basis_points: number; commission_is_custom: boolean };
type RevenueSummaryRow = { order_channel: string; fulfillment_type: string; delivered_orders: number; restaurant_commission_syp: number; delivery_fees_syp: number; area_fees_syp: number; service_fees_syp: number; company_revenue_syp: number };
type FinancialAccount = {
  entity_type: 'driver' | 'restaurant'; entity_id: string; entity_name: string; phone: string | null; entity_status: string;
  cash_due_to_company_syp: number; earnings_due_to_driver_syp: number; payable_to_restaurant_syp: number; commission_due_from_restaurant_syp: number;
  net_balance_syp: number; last_entry_at: string | null;
};
type UnpostedFinancialOrder = {
  order_id: string; order_number: number; order_channel: string; fulfillment_type: string; restaurant_id: string | null;
  restaurant_name: string | null; driver_id: string | null; driver_name: string | null; subtotal_syp: number; discount_syp: number;
  restaurant_commission_syp: number; delivery_fee_syp: number; service_fee_syp: number; total_syp: number;
  payment_method: string; payment_status: string; delivered_at: string | null;
};
type FinancialStatementEntry = {
  entry_id: number; event_id: string; account_code: string; entry_type: string; order_number: number | null; order_id: string | null;
  amount_syp: number; balance_delta_syp: number; running_balance_syp: number; reference: string | null; note: string;
  actor_name: string | null; created_at: string;
};
type FinancialTotals = { posted_orders: number; platform_commission_syp: number; restaurant_payable_syp: number; restaurant_commission_due_syp: number; driver_cash_due_syp: number; driver_earnings_due_syp: number };
type FinancialEntityOrder = {
  order_id: string; order_number: number; restaurant_name: string | null; total_syp: number; payment_method: string;
  cash_balance_syp: number; driver_earning_balance_syp: number; restaurant_payable_balance_syp: number; restaurant_commission_due_balance_syp: number; delivered_at: string | null;
};
type FinancialOrderDraft = { driver_earning: string; cash_collected: string; note: string };
type PaymentCollectionOrder = {
  order_id: string; order_number: number; order_total_syp: number; amount_paid_syp: number; remaining_due_syp: number;
  collection_status: 'unpaid' | 'partial' | 'paid'; payment_method: string; payment_status: string; fulfillment_type: string;
  customer_name: string | null; customer_phone: string | null; restaurant_name: string | null;
  driver_id: string | null; driver_name: string | null; driver_phone: string | null;
  delivered_at: string | null; last_payment_at: string | null;
};
type PaymentCollectionDraft = { amount: string; reference: string; note: string };
type DashboardServiceRow = { order_channel: string; fulfillment_type: string; orders_count: number };
type DashboardSummary = {
  report_date: string; timezone_name: string; today_orders: number; active_orders: number; delayed_orders: number;
  cancelled_orders: number; available_drivers: number; busy_drivers: number; active_restaurants: number;
  delivery_fees_today_syp: number; restaurant_commissions_today_syp: number; company_revenue_today_syp: number;
  restaurant_payables_syp: number; driver_earnings_due_syp: number; driver_cash_held_syp: number;
  restaurant_commissions_due_syp: number; service_breakdown: DashboardServiceRow[]; generated_at: string;
};
type OperationsEvent = {
  kind: string; event_type: string; assignment_id?: string | null; driver_name?: string | null;
  assignment_status?: string | null; source?: string | null; reason?: string | null;
  details?: Record<string, unknown> | null; created_at: string; actor_name?: string | null;
};
type OperationsOrder = {
  order_id: string; order_number: number; status: string; order_channel: string; fulfillment_type: string;
  created_at: string; placed_at: string; confirmed_at: string | null; ready_at: string | null; updated_at: string;
  whatsapp_status: string | null; customer_name: string; customer_phone: string | null;
  restaurant_name: string | null; restaurant_phone: string | null; driver_id: string | null;
  driver_name: string | null; driver_phone: string | null; assignment_id: string | null; assignment_status: string | null;
  assignment_created_at: string | null; driver_latitude: number | null; driver_longitude: number | null;
  driver_location_received_at: string | null; driver_location_fresh: boolean;
  delivery_address: Record<string, unknown> | null; pickup_address: Record<string, unknown> | null;
  general_order_notes: string | null; restaurant_notes: string | null; driver_notes: string | null;
  direct_item_description: string | null; phone_request_description: string | null;
  pickup_contact_name: string | null; pickup_contact_phone: string | null;
  dropoff_contact_name: string | null; dropoff_contact_phone: string | null;
  phone_workflow_status: string | null; phone_approval_status: string | null;
  dispatch_status: string | null; dispatch_last_error: string | null; dispatch_attempt_count: number | null;
  is_unassigned: boolean; is_delayed_preparation: boolean; is_waiting_assignment: boolean; is_location_stale: boolean;
  attention_reason: string | null; history: OperationsEvent[];
};
type OperationsDriver = OperationsMapDriver & {
  driver_phone: string | null; employment_status: string; active_assignment_status: string | null;
  active_order_number: number | null; location_source: string | null;
};
type OperationsSnapshot = {
  generated_at: string; orders: OperationsOrder[]; drivers: OperationsDriver[];
  summary: { active_orders: number; attention_orders: number; unassigned_delivery_orders: number; available_drivers: number; busy_drivers: number; offered_drivers: number };
};
type OperationsFilter = 'all' | 'attention' | 'unassigned' | 'whatsapp' | 'phone' | 'direct';
type OperationsInterventionType = 'delay_intervention' | 'operational_issue' | 'staff_note' | 'unassigned_follow_up';
type OperationsInterventionDraft = { eventType: OperationsInterventionType; reason: string };

type FinancialMovementType = 'cash_handover' | 'driver_paid_restaurant' | 'driver_payment' | 'restaurant_payment' | 'restaurant_remittance';
type Driver = {
  id: string; user_id: string; approval_status: string; availability_status: string;
  employment_status: string; service_zone_id: string | null; created_at: string;
  terminated_at: string | null; termination_reason: string | null; suspension_reason: string | null;
  profiles: { full_name: string; phone: string | null; email: string | null; avatar_url: string | null; is_active: boolean } | null;
  vehicles: { vehicle_type: string; make: string | null; model: string | null; color: string | null; plate_number: string | null } | null;
};
type Application = {
  id: string; user_id: string; full_name: string; phone: string; city: string;
  status: string; experience_notes: string | null; rejection_reason: string | null; created_at: string;
};
type DocumentRow = {
  id: string; document_type: string; storage_path: string; status: string;
  rejection_reason: string | null; expires_at: string | null; created_at: string;
};
type DriverRating = { id: string; rating: number; comment: string | null; created_at: string; order_id: string };
type DriverTicket = { id: string; subject: string; description: string; status: string; order_id: string | null; created_at: string };
type HistoryRow = {
  id: number; action: string; previous_status: string | null; new_status: string | null;
  reason: string | null; created_at: string; actor_user_id: string | null;
};
type Assignment = {
  id: string; status: string; created_at: string; order_id: string;
  orders: { order_number: number; status: string; restaurants: { name: string } | null } | null;
};
type ServiceZone = { id: string; name: string; is_active: boolean };
type PricingRule = { id: string; name: string; zone_id: string | null; base_fee_minor: number; per_km_fee_minor: number; minimum_fee_minor: number; service_fee_minor: number; area_fee_minor: number; is_active: boolean; valid_from: string | null; valid_until: string | null };
type ReadyOrder = { id: string; order_number: number; fulfillment_type: 'delivery' | 'pickup'; status: string; general_order_notes?: string | null; restaurants: { name: string } | null };
type WhatsAppOrder = { id: string; order_number: number; fulfillment_type: 'delivery' | 'pickup'; status: string; whatsapp_status: string | null; whatsapp_opened_at: string | null; whatsapp_response_at: string | null; created_at: string; general_order_notes?: string | null; restaurants: { name: string } | null };
type DirectDeliveryOrder = { id: string; order_number: number; status: string; subtotal_minor: number; delivery_fee_minor: number; service_fee_minor: number; total_minor: number; created_at: string; general_order_notes?: string | null; pickup_address_snapshot: Record<string,string> | null; delivery_address_snapshot: Record<string,string> | null; direct_delivery_details: { item_description: string; purchase_required: boolean; purchase_amount_syp: number | null; purchase_status: string; purchase_approval_status: string } | { item_description: string; purchase_required: boolean; purchase_amount_syp: number | null; purchase_status: string; purchase_approval_status: string }[] | null; delivery_assignments?: { status: string }[] };
type PhoneOrder = { id: string; order_number: number; status: string; subtotal_minor: number; delivery_fee_minor: number; service_fee_minor: number; total_minor: number; created_at: string; general_order_notes?: string | null; restaurants: { name: string } | null; phone_order_details: { contact_mode: string; request_description: string; expected_restaurant_amount_syp: number; quoted_restaurant_amount_syp: number | null; approval_status: string; workflow_status: string; restaurant_availability: string } | { contact_mode: string; request_description: string; expected_restaurant_amount_syp: number; quoted_restaurant_amount_syp: number | null; approval_status: string; workflow_status: string; restaurant_availability: string }[] | null; delivery_assignments?: { status: string }[] };

const employmentLabel: Record<string, string> = {
  active: 'نشط', suspended: 'موقوف مؤقتاً', terminated: 'مفصول نهائياً',
  pending_reapproval: 'بانتظار اعتماد إعادة التوظيف', pending_approval: 'بانتظار الاعتماد',
};
const approvalLabel: Record<string, string> = {
  pending: 'بانتظار الاعتماد', approved: 'معتمد', suspended: 'موقوف', rejected: 'مرفوض',
};
const availabilityLabel: Record<string, string> = {
  offline: 'غير متصل', available: 'متاح', busy: 'مشغول', offered: 'لديه عرض بانتظار الرد', paused: 'متوقف مؤقتاً',
};
const documentLabel: Record<string, string> = {
  identity: 'الهوية الشخصية', driving_license: 'إجازة القيادة',
  vehicle_registration: 'رخصة المركبة', insurance: 'التأمين', other: 'وثيقة أخرى',
};
const actionLabel: Record<string, string> = {
  approved: 'اعتماد السائق', suspended: 'إيقاف مؤقت', reactivated: 'إعادة تفعيل',
  terminated: 'فصل نهائي', rehire_requested: 'طلب إعادة توظيف',
  rehire_approved: 'اعتماد إعادة التوظيف', document_approved: 'اعتماد وثيقة',
  document_rejected: 'رفض وثيقة', application_reviewed: 'مراجعة طلب',
};
const operationChannelLabel: Record<string, string> = {
  platform: 'الطلب الإلكتروني', whatsapp: 'واتساب', phone: 'الهاتف', direct: 'الدليفري المباشر',
};
const operationStatusLabel: Record<string, string> = {
  placed: 'جديد', confirmed: 'تم التأكيد', preparing: 'قيد التحضير', ready: 'جاهز',
  assigned: 'تم إسناد السائق', picked_up: 'استلم السائق الطلب', on_the_way: 'في الطريق',
};
const operationAssignmentLabel: Record<string, string> = {
  offered: 'بانتظار قبول السائق', accepted: 'مقبول من السائق', rejected: 'مرفوض',
  expired: 'انتهى العرض', cancelled: 'ملغى', completed: 'مكتمل',
};
const operationEventLabel: Record<string, string> = {
  manual_assignment: 'إسناد يدوي', driver_reassignment: 'إعادة إسناد', automatic_offer: 'عرض إسناد تلقائي',
  assignment_status_changed: 'تغيير حالة الإسناد', delay_intervention: 'تدخل بسبب تأخير',
  operational_issue: 'مشكلة تشغيلية', staff_note: 'ملاحظة موظف', unassigned_follow_up: 'متابعة طلب غير مسند',
  assignment_created: 'إنشاء إسناد',
};
const interventionTypeLabel: Record<OperationsInterventionType, string> = {
  delay_intervention: 'تدخل بسبب تأخير', operational_issue: 'عطل أو مشكلة تشغيلية',
  staff_note: 'ملاحظة تشغيلية', unassigned_follow_up: 'متابعة طلب غير مسند',
};
function operationAddressText(address: Record<string, unknown> | null) {
  if (!address) return 'العنوان غير متاح';
  const fields = ['label', 'address_line', 'building', 'floor', 'apartment', 'delivery_notes'];
  const parts = fields.map((field) => address[field]).filter((value) => typeof value === 'string' && value.trim());
  return parts.length ? parts.join('، ') : 'العنوان محفوظ دون تفاصيل نصية';
}


export default function App() {
  const directDeliveryApiUrl = import.meta.env.VITE_DIRECT_DELIVERY_API_URL as string | undefined;
  const googleOAuthConfigured = import.meta.env.VITE_GOOGLE_OAUTH_CONFIGURED === 'true';
  const { prompt: requestText, confirm: requestConfirm, notify } = useAppFeedback();
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [hasPortalAccess, setHasPortalAccess] = useState(false);
  const [accessReady, setAccessReady] = useState(false);
  const [financeAccess, setFinanceAccess] = useState(false);
  const [restaurantAccess, setRestaurantAccess] = useState(false);
  const [customerAccess, setCustomerAccess] = useState(false);
  const [operationsAccess, setOperationsAccess] = useState(false);
  const [supportAccess, setSupportAccess] = useState(false);
  const [notificationAccess, setNotificationAccess] = useState(false);
  const [supportOnly, setSupportOnly] = useState(false);
  const [staffNotifications, setStaffNotifications] = useState<StaffNotification[]>([]); const [staffNotificationsOpen, setStaffNotificationsOpen] = useState(false);
  const [tab, setTab] = useState<'support' | 'restaurants' | 'customers' | 'operations' | 'dashboard' | 'drivers' | 'applications' | 'driver_profile_requests' | 'assignment' | 'pricing' | 'tracking' | 'whatsapp' | 'phone' | 'direct' | 'settings' | 'revenue' | 'finance' | 'payments' | 'reports' | 'analytics' | 'notifications' | 'driver_statistics' | 'driver_announcements' | 'delivery_proofs'>('drivers');
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [liveDrivers, setLiveDrivers] = useState<AdminLiveDriver[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [orders, setOrders] = useState<ReadyOrder[]>([]); const [whatsappOrders, setWhatsappOrders] = useState<WhatsAppOrder[]>([]); const [phoneOrders, setPhoneOrders] = useState<PhoneOrder[]>([]); const [directOrders, setDirectOrders] = useState<DirectDeliveryOrder[]>([]);
  const [zones, setZones] = useState<ServiceZone[]>([]);
  const [pricingRules, setPricingRules] = useState<PricingRule[]>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleZone, setRuleZone] = useState('');
  const [ruleBase, setRuleBase] = useState('0');
  const [rulePerKm, setRulePerKm] = useState('0');
  const [ruleMinimum, setRuleMinimum] = useState('0');
  const [ruleService, setRuleService] = useState('0');
  const [ruleAreaFee, setRuleAreaFee] = useState('0');
  const [selected, setSelected] = useState<Driver | null>(null);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [ratings, setRatings] = useState<DriverRating[]>([]);
  const [tickets, setTickets] = useState<DriverTicket[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [targetDrivers, setTargetDrivers] = useState<Record<string, string>>({});
  const [assignReasons, setAssignReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [systemSettings, setSystemSettings] = useState<SystemSettingsPayload | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [revenueSettings, setRevenueSettings] = useState<RevenueSettings | null>(null);
  const [revenueSummary, setRevenueSummary] = useState<RevenueSummaryRow[]>([]);
  const [restaurantCommissions, setRestaurantCommissions] = useState<RestaurantCommission[]>([]);
  const [commissionDrafts, setCommissionDrafts] = useState<Record<string, string>>({});
  const [commissionCustomDrafts, setCommissionCustomDrafts] = useState<Record<string, boolean>>({});
  const [revenueLoading, setRevenueLoading] = useState(false);
  const [commissionPercent, setCommissionPercent] = useState('10');
  const [financialAccounts, setFinancialAccounts] = useState<FinancialAccount[]>([]);
  const [financialTotals, setFinancialTotals] = useState<FinancialTotals | null>(null);
  const [unpostedFinancialOrders, setUnpostedFinancialOrders] = useState<UnpostedFinancialOrder[]>([]);
  const [financialOrderDrafts, setFinancialOrderDrafts] = useState<Record<string, FinancialOrderDraft>>({});
  const [selectedFinancialAccount, setSelectedFinancialAccount] = useState<FinancialAccount | null>(null);
  const [financialStatement, setFinancialStatement] = useState<FinancialStatementEntry[]>([]);
  const [financialEntityOrders, setFinancialEntityOrders] = useState<FinancialEntityOrder[]>([]);
  const [financialLoading, setFinancialLoading] = useState(false);
  const [financialMovementType, setFinancialMovementType] = useState<FinancialMovementType>('cash_handover');
  const [financialMovementAmount, setFinancialMovementAmount] = useState('');
  const [financialMovementOrderId, setFinancialMovementOrderId] = useState('');
  const [financialMovementNote, setFinancialMovementNote] = useState('');
  const [financialMovementReference, setFinancialMovementReference] = useState('');
  const [financialAdjustmentAccount, setFinancialAdjustmentAccount] = useState('driver_cash_due');
  const [financialAdjustmentDelta, setFinancialAdjustmentDelta] = useState('');
  const [financialAdjustmentOrderId, setFinancialAdjustmentOrderId] = useState('');
  const [financialAdjustmentReason, setFinancialAdjustmentReason] = useState('');
  const [financialAdjustmentReference, setFinancialAdjustmentReference] = useState('');
  const [paymentOrders, setPaymentOrders] = useState<PaymentCollectionOrder[]>([]);
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentCollectionDraft>>({});
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'outstanding' | 'paid'>('outstanding');
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummary | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [operationsSnapshot, setOperationsSnapshot] = useState<OperationsSnapshot | null>(null);
  const [operationsLoading, setOperationsLoading] = useState(false);
  const [operationsFilter, setOperationsFilter] = useState<OperationsFilter>('all');
  const [operationsSearch, setOperationsSearch] = useState('');
  const [operationsDrafts, setOperationsDrafts] = useState<Record<string, OperationsInterventionDraft>>({});
  const [expandedOperationOrders, setExpandedOperationOrders] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!supabase || !notificationAccess || tab !== 'tracking') return;
    let active = true;
    const refresh = async () => {
      const { data, error } = await supabase!.rpc('get_staff_live_driver_locations');
      if (!active) return;
      if (error) setMessage(`تعذر تحميل مواقع السائقين: ${error.message}`);
      else setLiveDrivers((data ?? []) as AdminLiveDriver[]);
    };
    void refresh();
    const channel = supabase.channel('admin-live-driver-locations')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_live_locations' }, () => { void refresh(); })
      .subscribe();
    const poll = window.setInterval(() => { void refresh(); }, 20000);
    return () => { active = false; window.clearInterval(poll); void supabase!.removeChannel(channel); };
  }, [notificationAccess, tab]);

  const loadDashboardData = useCallback(async () => {
    if (!supabase) return;
    setDashboardLoading(true);
    const { data, error } = await supabase.rpc('admin_get_dashboard_summary');
    setDashboardLoading(false);
    if (error) { setMessage(`تعذر تحميل لوحة الإدارة الرئيسية: ${error.message}`); return; }
    setDashboardSummary((((data ?? [])[0] ?? null) as DashboardSummary | null));
  }, []);

  const loadOperationsCenter = useCallback(async () => {
    if (!supabase) return;
    setOperationsLoading(true);
    const { data, error } = await supabase.rpc('admin_get_operations_center', { p_limit: 200 });
    setOperationsLoading(false);
    if (error) { setMessage(`تعذر تحميل مركز العمليات: ${error.message}`); return; }
    if (data && typeof data === 'object') {
      const snapshot = data as OperationsSnapshot;
      setOperationsSnapshot({
        generated_at: snapshot.generated_at,
        orders: Array.isArray(snapshot.orders) ? snapshot.orders : [],
        drivers: Array.isArray(snapshot.drivers) ? snapshot.drivers : [],
        summary: snapshot.summary ?? { active_orders: 0, attention_orders: 0, unassigned_delivery_orders: 0, available_drivers: 0, busy_drivers: 0, offered_drivers: 0 },
      });
    } else {
      setOperationsSnapshot({ generated_at: new Date().toISOString(), orders: [], drivers: [], summary: { active_orders: 0, attention_orders: 0, unassigned_delivery_orders: 0, available_drivers: 0, busy_drivers: 0, offered_drivers: 0 } });
    }
  }, []);

  useEffect(() => {
    if (!supabase || !hasPortalAccess || !operationsAccess || tab !== 'operations') return;
    let active = true;
    const refresh = () => { if (active) void loadOperationsCenter(); };
    refresh();
    const channel = supabase.channel('admin-operations-center')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_assignments' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_dispatches' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_operations_events' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_locations' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_live_locations' }, refresh)
      .subscribe();
    const poll = window.setInterval(refresh, 15000);
    return () => { active = false; window.clearInterval(poll); void supabase!.removeChannel(channel); };
  }, [hasPortalAccess, operationsAccess, tab, loadOperationsCenter]);


  useEffect(() => {
    if (!hasPortalAccess || !financeAccess || tab !== 'dashboard') return;
    void loadDashboardData();
    const refresh = window.setInterval(() => { void loadDashboardData(); }, 60000);
    return () => window.clearInterval(refresh);
  }, [hasPortalAccess, financeAccess, tab, loadDashboardData]);

  const loadSystemSettings = useCallback(async () => {
    if (!supabase) return;
    setSettingsLoading(true);
    const { data, error } = await supabase.rpc('admin_get_system_settings');
    setSettingsLoading(false);
    if (error) { setMessage(`تعذر تحميل إعدادات النظام: ${error.message}`); return; }
    setSystemSettings(data as SystemSettingsPayload);
  }, []);

  const changeSystemSetting = useCallback(async (key: SystemSettingKey, enabled: boolean) => {
    if (!restaurantAccess) { setMessage('تغيير إعدادات النظام متاح للمالك والمدير فقط.'); return; }
    if (!supabase) return;
    const labels: Record<SystemSettingKey, string> = {
      restaurant_online_order: 'الطلب الإلكتروني من المطاعم',
      whatsapp_order: 'الطلب عبر واتساب',
      phone_order: 'الطلب عبر الهاتف',
      direct_delivery: 'الدليفري المباشر',
      self_pickup: 'الاستلام الذاتي',
      driver_order_restaurant: 'طلب السائق للطعام من المطعم',
      sms_phone_verification: 'التحقق من الهاتف عبر SMS لجميع الحسابات',
    };
    const impact = key === 'sms_phone_verification'
      ? 'هذا الإعداد يغيّر سياسة التحقق من رقم الهاتف لجميع الحسابات وقد يؤثر على تسجيل الدخول والتسجيل. لا تفعّله قبل إعداد مزود SMS واختباره.'
      : 'سيؤثر التغيير على إنشاء الطلبات الجديدة فقط؛ الطلبات السابقة والنشطة لن تتغير.';
    const confirmed = await requestConfirm({
      title: enabled ? 'تأكيد تفعيل الخدمة' : 'تأكيد إيقاف الخدمة',
      message: `${enabled ? 'هل تريد تفعيل' : 'هل تريد إيقاف'} «${labels[key]}»؟ ${impact}`,
      confirmLabel: enabled ? 'تفعيل الخدمة' : 'إيقاف الخدمة',
      danger: key === 'sms_phone_verification' || !enabled,
    });
    if (!confirmed) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.rpc('admin_set_system_setting', { p_setting_key: key, p_enabled: enabled });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ الإعداد: ${error.message}`); return; }
    setMessage('تم حفظ الإعداد وتسجيل التغيير.');
    await loadSystemSettings();
  }, [loadSystemSettings, requestConfirm, restaurantAccess]);

  useEffect(() => {
    if (hasPortalAccess && restaurantAccess && tab === 'settings') void loadSystemSettings();
  }, [hasPortalAccess, restaurantAccess, tab, loadSystemSettings]);

  const loadRevenueData = useCallback(async () => {
    if (!supabase) return;
    setRevenueLoading(true);
    const [settingsResult, summaryResult, restaurantsResult] = await Promise.all([
      supabase.rpc('admin_get_revenue_settings'),
      supabase.rpc('admin_get_revenue_summary', { p_from: undefined, p_to: undefined }),
      supabase.rpc('admin_get_restaurant_commissions'),
    ]);
    setRevenueLoading(false);
    if (settingsResult.error) setMessage(`تعذر تحميل إعدادات مصادر الدخل: ${settingsResult.error.message}`);
    else {
      const payload = settingsResult.data as RevenueSettings;
      setRevenueSettings(payload);
      setCommissionPercent((payload.default_restaurant_commission_basis_points / 100).toString());
    }
    if (summaryResult.error) setMessage(`تعذر تحميل ملخص الإيرادات: ${summaryResult.error.message}`);
    else setRevenueSummary((summaryResult.data ?? []) as RevenueSummaryRow[]);
    if (restaurantsResult.error) setMessage(`تعذر تحميل عمولات المطاعم: ${restaurantsResult.error.message}`);
    else {
      const rows = (restaurantsResult.data ?? []) as RestaurantCommission[];
      setRestaurantCommissions(rows);
      setCommissionDrafts(Object.fromEntries(rows.map(row => [row.restaurant_id, (row.commission_basis_points / 100).toString()])));
      setCommissionCustomDrafts(Object.fromEntries(rows.map(row => [row.restaurant_id, row.commission_is_custom])));
    }
  }, []);

  useEffect(() => {
    if (hasPortalAccess && financeAccess && tab === 'revenue') void loadRevenueData();
  }, [hasPortalAccess, financeAccess, tab, loadRevenueData]);

  const loadFinancialData = useCallback(async () => {
    if (!supabase) return;
    setFinancialLoading(true);
    const [accountsResult, ordersResult, totalsResult] = await Promise.all([
      supabase.rpc('admin_get_financial_accounts'),
      supabase.rpc('admin_get_unposted_financial_orders'),
      supabase.rpc('admin_get_financial_summary'),
    ]);
    setFinancialLoading(false);
    if (accountsResult.error) setMessage(`تعذر تحميل الحسابات المالية: ${accountsResult.error.message}`);
    else {
      const rows = (accountsResult.data ?? []) as FinancialAccount[];
      setFinancialAccounts(rows);
      setSelectedFinancialAccount(current => current ? rows.find(row => row.entity_type === current.entity_type && row.entity_id === current.entity_id) ?? null : null);
    }
    if (totalsResult.error) setMessage(`تعذر تحميل ملخص الحسابات المالية: ${totalsResult.error.message}`);
    else setFinancialTotals(((totalsResult.data ?? [])[0] ?? null) as FinancialTotals | null);
    if (ordersResult.error) setMessage(`تعذر تحميل الطلبات غير المرحلة: ${ordersResult.error.message}`);
    else {
      const rows = (ordersResult.data ?? []) as UnpostedFinancialOrder[];
      setUnpostedFinancialOrders(rows);
      setFinancialOrderDrafts(current => Object.fromEntries(rows.map(order => [order.order_id, current[order.order_id] ?? {
        driver_earning: '0', cash_collected: '0', note: '',
      }])));
    }
  }, []);

  const loadPaymentCollection = useCallback(async () => {
    if (!supabase) return;
    setPaymentLoading(true);
    const { data, error } = await supabase.rpc('admin_get_order_payment_collection');
    setPaymentLoading(false);
    if (error) { setMessage(`تعذر تحميل سجل التحصيل: ${error.message}`); return; }
    const rows = (data ?? []) as PaymentCollectionOrder[];
    setPaymentOrders(rows);
    setPaymentDrafts(current => Object.fromEntries(rows.map(row => [row.order_id, current[row.order_id] ?? {
      amount: '', reference: '', note: 'تأكيد تحصيل نقدي من العميل',
    }])));
  }, []);

  const loadFinancialAccountDetail = useCallback(async (account: FinancialAccount) => {
    if (!supabase) return;
    const [statementResult, ordersResult] = await Promise.all([
      supabase.rpc('admin_get_financial_statement', {
        p_entity_type: account.entity_type, p_entity_id: account.entity_id, p_from: undefined, p_to: undefined,
      }),
      supabase.rpc('admin_get_financial_entity_orders', {
        p_entity_type: account.entity_type, p_entity_id: account.entity_id,
      }),
    ]);
    if (statementResult.error) setMessage(`تعذر تحميل كشف الحساب: ${statementResult.error.message}`);
    else setFinancialStatement((statementResult.data ?? []) as FinancialStatementEntry[]);
    if (ordersResult.error) setMessage(`تعذر تحميل طلبات الحساب: ${ordersResult.error.message}`);
    else setFinancialEntityOrders((ordersResult.data ?? []) as FinancialEntityOrder[]);
  }, []);

  useEffect(() => {
    if (hasPortalAccess && financeAccess && tab === 'payments') void loadPaymentCollection();
  }, [hasPortalAccess, financeAccess, tab, loadPaymentCollection]);

  useEffect(() => {
    if (hasPortalAccess && financeAccess && tab === 'finance') void loadFinancialData();
  }, [hasPortalAccess, financeAccess, tab, loadFinancialData]);

  useEffect(() => {
    if (hasPortalAccess && financeAccess && tab === 'finance' && selectedFinancialAccount) {
      void loadFinancialAccountDetail(selectedFinancialAccount);
    } else {
      setFinancialStatement([]);
      setFinancialEntityOrders([]);
    }
  }, [hasPortalAccess, financeAccess, tab, selectedFinancialAccount, loadFinancialAccountDetail]);

  async function recordOrderCashCollection(order: PaymentCollectionOrder) {
    if (!supabase) return;
    const draft = paymentDrafts[order.order_id] ?? { amount: '', reference: '', note: '' };
    const amount = parseSypAmount(draft.amount);
    if (amount === null || amount <= 0 || !draft.note.trim()) {
      setMessage('أدخل مبلغ تحصيل صحيحاً وملاحظة توضح عملية الاستلام.'); return;
    }
    if (amount > Number(order.remaining_due_syp)) {
      setMessage(`المبلغ أكبر من المتبقي على العميل (${formatSyp(Number(order.remaining_due_syp))}).`); return;
    }
    const confirmed = await requestConfirm({ title: 'تأكيد تسجيل التحصيل', message: `هل استلمت فعلياً ${formatSyp(amount)} من العميل للطلب #${order.order_number}؟ سيُسجّل المبلغ في سجل التحصيل.`, confirmLabel: 'تأكيد التحصيل' });
    if (!confirmed) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_record_order_cash_collection', {
      p_order_id: order.order_id, p_amount_syp: amount,
      p_reference: draft.reference.trim() || undefined, p_note: draft.note.trim(),
    });
    setBusy(false);
    if (error) { setMessage(`تعذر تسجيل تحصيل الطلب #${order.order_number}: ${error.message}`); return; }
    setMessage(`تم تسجيل تحصيل ${formatSyp(amount)} للطلب #${order.order_number}.`);
    setPaymentDrafts(current => ({ ...current, [order.order_id]: { amount: '', reference: '', note: 'تحصيل نقدي مؤكد من العميل' } }));
    await loadPaymentCollection();
  }

  async function postDeliveredOrderFinancials(order: UnpostedFinancialOrder) {
    if (!supabase) return;
    const draft = financialOrderDrafts[order.order_id] ?? { driver_earning: '0', cash_collected: '0', note: '' };
    const earning = parseSypAmount(draft.driver_earning);
    const collected = parseSypAmount(draft.cash_collected);
    if (earning === null || collected === null) { setMessage('أدخل مبالغ صحيحة من أعداد صحيحة بالليرة السورية.'); return; }
    if (order.fulfillment_type === 'pickup' && (earning !== 0 || collected !== 0)) {
      setMessage('طلب الاستلام الذاتي لا يحتوي على مستحق أو تحصيل سائق.'); return;
    }
    const confirmed = await requestConfirm({ title: 'تأكيد ترحيل الحساب المالي', message: `سيتم ترحيل الطلب #${order.order_number} مرة واحدة، وتسجيل مستحق السائق ${formatSyp(earning)} والنقد الذي قبضه فعلياً ${formatSyp(collected)}. راجع المبالغ قبل المتابعة.`, confirmLabel: 'ترحيل الحساب' });
    if (!confirmed) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_post_delivered_order_financials', {
      p_order_id: order.order_id, p_driver_earning_syp: earning, p_cash_collected_syp: collected,
      p_note: draft.note.trim() || undefined,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر ترحيل الطلب #${order.order_number}: ${error.message}`); return; }
    setMessage(`تم ترحيل الحساب المالي للطلب #${order.order_number} وتسجيل القيود الأولية.`);
    await loadFinancialData();
    if (selectedFinancialAccount) await loadFinancialAccountDetail(selectedFinancialAccount);
  }

  function selectFinancialAccount(account: FinancialAccount) {
    setSelectedFinancialAccount(account);
    setFinancialMovementType(account.entity_type === 'driver' ? 'cash_handover' : (Number(account.commission_due_from_restaurant_syp) > 0 && Number(account.payable_to_restaurant_syp) <= 0 ? 'restaurant_remittance' : 'restaurant_payment'));
    setFinancialMovementAmount(''); setFinancialMovementOrderId(''); setFinancialMovementNote('');
    setFinancialAdjustmentDelta(''); setFinancialAdjustmentOrderId(''); setFinancialAdjustmentReason('');
    setFinancialAdjustmentAccount(account.entity_type === 'driver' ? 'driver_cash_due' : (Number(account.commission_due_from_restaurant_syp) > 0 && Number(account.payable_to_restaurant_syp) <= 0 ? 'restaurant_commission_due' : 'restaurant_payable'));
  }

  async function submitFinancialMovement() {
    if (!supabase || !selectedFinancialAccount) return;
    const amount = parseSypAmount(financialMovementAmount);
    if (amount === null || amount <= 0 || !financialMovementNote.trim()) {
      setMessage('أدخل مبلغاً صحيحاً موجباً وملاحظة للحركة المالية.'); return;
    }
    if (financialMovementType === 'driver_paid_restaurant' && !financialMovementOrderId) {
      setMessage('اختر الطلب المرتبط بهذه الحركة المالية.'); return;
    }
    const movementLabels: Record<FinancialMovementType, string> = { cash_handover: 'تسليم السائق نقداً للشركة', driver_paid_restaurant: 'دفع السائق للمطعم', driver_payment: 'دفع الشركة مستحقات السائق', restaurant_payment: 'دفع الشركة مستحق المطعم', restaurant_remittance: 'تحويل المطعم عمولته للشركة' };
    const confirmed = await requestConfirm({ title: 'تأكيد الحركة المالية', message: `تسجيل «${movementLabels[financialMovementType]}» بمبلغ ${formatSyp(amount)} لحساب ${selectedFinancialAccount.entity_name}. سيُضاف قيد جديد إلى السجل المالي.`, confirmLabel: 'تسجيل الحركة' });
    if (!confirmed) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_record_financial_movement', {
      p_entity_type: selectedFinancialAccount.entity_type,
      p_entity_id: selectedFinancialAccount.entity_id,
      p_movement_type: financialMovementType,
      p_amount_syp: amount,
      p_order_id: financialMovementOrderId || undefined,
      p_reference: financialMovementReference.trim() || undefined,
      p_note: financialMovementNote.trim(),
    });
    setBusy(false);
    if (error) { setMessage(`تعذر تسجيل الحركة المالية: ${error.message}`); return; }
    setMessage('تم تسجيل الحركة المالية في السجل التاريخي.');
    setFinancialMovementAmount(''); setFinancialMovementNote(''); setFinancialMovementReference('');
    await loadFinancialData();
    await loadFinancialAccountDetail(selectedFinancialAccount);
  }

  async function submitFinancialAdjustment() {
    if (!supabase || !selectedFinancialAccount) return;
    const delta = parseSypAmount(financialAdjustmentDelta, { allowNegative: true });
    if (delta === null || delta === 0 || !financialAdjustmentReason.trim()) {
      setMessage('قيد التصحيح يتطلب مبلغاً موجباً أو سالباً صحيحاً وسبباً واضحاً.'); return;
    }
    const adjustmentLabels: Record<string, string> = { driver_cash_due: 'النقد بعهدة السائق', driver_earnings_due: 'مستحقات السائق', restaurant_payable: 'مستحق المطعم', restaurant_commission_due: 'عمولة المطعم المستحقة للشركة' };
    const confirmed = await requestConfirm({ title: 'تأكيد قيد التصحيح', message: `سيُضاف قيد جديد بقيمة ${delta > 0 ? '+' : ''}${formatSyp(delta)} إلى «${adjustmentLabels[financialAdjustmentAccount] ?? financialAdjustmentAccount}» لحساب ${selectedFinancialAccount.entity_name}. لن تُحذف القيود السابقة. السبب: ${financialAdjustmentReason.trim()}`, confirmLabel: 'إضافة قيد التصحيح', danger: true });
    if (!confirmed) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_add_financial_adjustment', {
      p_entity_type: selectedFinancialAccount.entity_type,
      p_entity_id: selectedFinancialAccount.entity_id,
      p_account_code: financialAdjustmentAccount,
      p_balance_delta_syp: delta,
      p_order_id: financialAdjustmentOrderId || undefined,
      p_reason: financialAdjustmentReason.trim(),
      p_reference: financialAdjustmentReference.trim() || undefined,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر إضافة قيد التصحيح: ${error.message}`); return; }
    setMessage('تمت إضافة قيد تصحيح جديد، وبقيت القيود السابقة دون تعديل أو حذف.');
    setFinancialAdjustmentDelta(''); setFinancialAdjustmentReason(''); setFinancialAdjustmentReference('');
    await loadFinancialData();
    await loadFinancialAccountDetail(selectedFinancialAccount);
  }

  async function saveRevenueSettings() {
    if (!supabase || !revenueSettings) return;
    const percent = Number(commissionPercent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isInteger(percent * 100)) {
      setMessage('أدخل نسبة عمولة صحيحة من 0 إلى 100، ويمكن استخدام منزلتين عشريتين.'); return;
    }
    setBusy(true);
    const { error } = await supabase.rpc('admin_update_revenue_settings', {
      p_default_commission_basis_points: Math.round(percent * 100),
      p_restaurant_subscriptions_enabled: revenueSettings.restaurant_subscriptions_enabled,
      p_promotions_enabled: revenueSettings.promotions_enabled,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ إعدادات الإيرادات: ${error.message}`); return; }
    setMessage('تم حفظ إعدادات مصادر الدخل وتسجيل التغيير.');
    await loadRevenueData();
  }

  async function saveRestaurantCommission(restaurant: RestaurantCommission) {
    if (!supabase) return;
    const percent = Number(commissionDrafts[restaurant.restaurant_id] ?? '');
    const custom = commissionCustomDrafts[restaurant.restaurant_id] ?? false;
    if (custom && (!Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isInteger(percent * 100))) {
      setMessage('أدخل عمولة مخصصة صحيحة من 0 إلى 100، ويمكن استخدام منزلتين عشريتين.'); return;
    }
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_restaurant_commission', {
      p_restaurant_id: restaurant.restaurant_id,
      p_commission_basis_points: custom ? Math.round(percent * 100) : (revenueSettings?.default_restaurant_commission_basis_points ?? 1000),
      p_is_custom: custom,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ عمولة ${restaurant.restaurant_name}: ${error.message}`); return; }
    setMessage(`تم حفظ عمولة المطعم: ${restaurant.restaurant_name}.`);
    await loadRevenueData();
  }

  const systemSettingLabels: Record<SystemSettingKey, { title: string; description: string }> = {
    restaurant_online_order: { title: 'الطلب الإلكتروني من المطاعم', description: 'الطلبات التي ينشئها العميل من قائمة المطعم داخل المنصة.' },
    whatsapp_order: { title: 'الطلب عبر واتساب', description: 'إنشاء الطلبات المرتبطة برسالة واتساب الجاهزة.' },
    phone_order: { title: 'الطلب عبر الهاتف', description: 'تسجيل الطلبات التي يتفق عليها العميل هاتفياً مع المطعم.' },
    direct_delivery: { title: 'الدليفري المباشر', description: 'طلب استلام وتسليم من أي موقع دون اشتراط مطعم مسجل.' },
    self_pickup: { title: 'الاستلام الذاتي بدون توصيل', description: 'السماح للعميل باستلام طلبه بنفسه دون إنشاء مهمة سائق.' },
    driver_order_restaurant: { title: 'طلب السائق للطعام من المطعم', description: 'السماح للسائق بالاتصال بالمطعم وطلب الطعام نيابة عن العميل.' },
    sms_phone_verification: { title: 'التحقق من رقم الهاتف عبر SMS لجميع الحسابات', description: 'إعداد مركزي لتفعيل أو إلغاء سياسة رمز التحقق. يبدأ معطلاً؛ لا تفعّله قبل إعداد مزود SMS واختباره في Supabase Auth.' },
  };

  const loadDrivers = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('drivers')
      .select('id,user_id,approval_status,availability_status,employment_status,service_zone_id,created_at,terminated_at,termination_reason,suspension_reason,profiles!drivers_user_id_fkey(full_name,phone,email,avatar_url,is_active),vehicles!drivers_vehicle_id_fkey(vehicle_type,make,model,color,plate_number)')
      .order('created_at', { ascending: false });
    if (error) { setMessage(`تعذر تحميل السائقين: ${error.message}`); return; }
    setDrivers((data ?? []) as unknown as Driver[]);
  }, []);

  const loadApplications = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('driver_applications')
      .select('id,user_id,full_name,phone,city,status,experience_notes,rejection_reason,created_at')
      .in('status', ['pending', 'under_review']).order('created_at', { ascending: true });
    if (error) { setMessage(`تعذر تحميل طلبات الانضمام: ${error.message}`); return; }
    setApplications((data ?? []) as Application[]);
  }, []);

  const loadZones = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('delivery_zones').select('id,name,is_active').order('name');
    if (error) { setMessage(`تعذر تحميل مناطق الخدمة: ${error.message}`); return; }
    setZones((data ?? []) as ServiceZone[]);
  }, []);

  const loadOrders = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('orders')
      .select('id,order_number,fulfillment_type,status,general_order_notes,restaurants(name)')
      .eq('fulfillment_type', 'delivery').neq('order_channel', 'direct').in('status', ['ready', 'assigned']).order('created_at', { ascending: true }).limit(100);
    if (error) { setMessage(`تعذر تحميل الطلبات: ${error.message}`); return; }
    setOrders((data ?? []) as unknown as ReadyOrder[]);
  }, []);

  const loadWhatsAppOrders = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('orders')
      .select('id,order_number,fulfillment_type,status,whatsapp_status,whatsapp_opened_at,whatsapp_response_at,created_at,general_order_notes,restaurants(name)')
      .eq('order_channel', 'whatsapp')
      .order('created_at', { ascending: false }).limit(100);
    if (error) { setMessage(`تعذر تحميل طلبات واتساب: ${error.message}`); return; }
    setWhatsappOrders((data ?? []) as unknown as WhatsAppOrder[]);
  }, []);

  const loadPhoneOrders = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('orders')
      .select('id,order_number,status,subtotal_minor,delivery_fee_minor,service_fee_minor,total_minor,created_at,general_order_notes,restaurants(name),phone_order_details(contact_mode,request_description,expected_restaurant_amount_syp,quoted_restaurant_amount_syp,approval_status,workflow_status,restaurant_availability),delivery_assignments(status)')
      .eq('order_channel', 'phone').order('created_at', { ascending: false }).limit(100);
    if (error) { setMessage(`تعذر تحميل الطلبات الهاتفية: ${error.message}`); return; }
    setPhoneOrders((data ?? []) as unknown as PhoneOrder[]);
  }, []);

  const loadDirectOrders = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('orders')
      .select('id,order_number,status,subtotal_minor,delivery_fee_minor,service_fee_minor,total_minor,created_at,general_order_notes,pickup_address_snapshot,delivery_address_snapshot,direct_delivery_details(item_description,purchase_required,purchase_amount_syp,purchase_status,purchase_approval_status),delivery_assignments(status)')
      .eq('order_channel', 'direct').order('created_at', { ascending: false }).limit(100);
    if (error) { setMessage(`تعذر تحميل طلبات الدليفري المباشر: ${error.message}`); return; }
    setDirectOrders((data ?? []) as unknown as DirectDeliveryOrder[]);
  }, []);

  const loadPricingRules = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('pricing_rules')
      .select('id,name,zone_id,base_fee_minor,per_km_fee_minor,minimum_fee_minor,service_fee_minor,area_fee_minor,is_active,valid_from,valid_until')
      .order('updated_at', { ascending: false });
    if (error) { setMessage(`تعذر تحميل قواعد التسعير: ${error.message}`); return; }
    setPricingRules((data ?? []) as PricingRule[]);
  }, []);

  const loadAll = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const tasks: Promise<unknown>[] = [];
    if (operationsAccess) {
      tasks.push(loadDrivers(), loadApplications(), loadOrders(), loadWhatsAppOrders(), loadPhoneOrders(), loadDirectOrders());
    }
    if (financeAccess || operationsAccess) tasks.push(loadZones(), loadPricingRules());
    await Promise.all(tasks);
    setLoading(false);
  }, [operationsAccess, financeAccess, loadDrivers, loadApplications, loadOrders, loadWhatsAppOrders, loadPhoneOrders, loadDirectOrders, loadZones, loadPricingRules]);

  const loadDriverDetail = useCallback(async (driver: Driver) => {
    if (!supabase) return;
    setSelected(driver);
    const [docs, events, jobs, driverRatings, driverTickets] = await Promise.all([
      supabase.from('driver_documents').select('id,document_type,storage_path,status,rejection_reason,expires_at,created_at').eq('driver_id', driver.id).order('created_at', { ascending: false }),
      supabase.from('driver_status_history').select('id,action,previous_status,new_status,reason,created_at,actor_user_id').eq('driver_id', driver.id).order('created_at', { ascending: false }).limit(50),
      supabase.from('delivery_assignments').select('id,status,created_at,order_id,orders(order_number,status,restaurants(name))').eq('driver_id', driver.id).order('created_at', { ascending: false }).limit(30),
      supabase.from('driver_ratings').select('id,rating,comment,created_at,order_id').eq('driver_id', driver.id).order('created_at', { ascending: false }).limit(30),
      supabase.from('support_tickets').select('id,subject,description,status,order_id,created_at').eq('driver_id', driver.id).order('created_at', { ascending: false }).limit(30),
    ]);
    if (docs.error || events.error || jobs.error) {
      setMessage(`تعذر تحميل سجل السائق: ${docs.error?.message ?? events.error?.message ?? jobs.error?.message}`);
    }
    setDocuments((docs.data ?? []) as DocumentRow[]);
    setHistory((events.data ?? []) as HistoryRow[]);
    setAssignments((jobs.data ?? []) as unknown as Assignment[]);
    setRatings((driverRatings.data ?? []) as DriverRating[]);
    setTickets((driverTickets.data ?? []) as DriverTicket[]);
  }, []);

  useEffect(() => {
    if (!supabase) { setSessionReady(true); return; }
    supabase.auth.getSession().then(({ data }) => {
      setSignedIn(Boolean(data.session)); setSessionReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setMessage('أدخل كلمة المرور الجديدة لحسابك.');
      }
      setSignedIn(Boolean(session)); setSessionReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !signedIn) {
      setHasPortalAccess(false);
      setFinanceAccess(false); setOperationsAccess(false); setRestaurantAccess(false); setCustomerAccess(false);
      setSupportAccess(false); setNotificationAccess(false); setSupportOnly(false); setTab('drivers'); setAccessReady(true);
      return;
    }
    setAccessReady(false);
    setHasPortalAccess(false);
    let active = true;
    const denyAccess = async () => {
      if (!active) return;
      setHasPortalAccess(false);
      setFinanceAccess(false); setOperationsAccess(false); setRestaurantAccess(false); setCustomerAccess(false);
      setSupportAccess(false); setNotificationAccess(false); setSupportOnly(false); setTab('drivers');
      setMessage('هذا الحساب لا يملك صلاحية الدخول إلى بوابة MenuGo الإدارية.');
      await supabase!.auth.signOut();
      if (active) setAccessReady(true);
    };
    const checkAccess = async () => {
      const [owner, admin, accountant, operations, support] = await Promise.all([
        supabase!.rpc('has_role', { role_code: 'owner' }),
        supabase!.rpc('has_role', { role_code: 'admin' }),
        supabase!.rpc('has_role', { role_code: 'accountant' }),
        supabase!.rpc('has_role', { role_code: 'operations' }),
        supabase!.rpc('has_role', { role_code: 'support' }),
      ]);
      if (!active) return;
      // Fail closed: an RPC error must never be interpreted as a successful role check.
      if ([owner, admin, accountant, operations, support].some(result => result.error)) {
        await denyAccess();
        return;
      }
      const isOwnerOrAdmin = owner.data === true || admin.data === true;
      const hasRecognizedRole = isOwnerOrAdmin || accountant.data === true || operations.data === true || support.data === true;
      if (!hasRecognizedRole) {
        await denyAccess();
        return;
      }
      const financeAllowed = Boolean(isOwnerOrAdmin || accountant.data === true);
      const operationsAllowed = Boolean(isOwnerOrAdmin || operations.data === true);
      const supportAllowed = Boolean(isOwnerOrAdmin || operations.data === true || support.data === true);
      const onlySupport = Boolean(support.data === true && !isOwnerOrAdmin && operations.data !== true && accountant.data !== true);
      setRestaurantAccess(isOwnerOrAdmin);
      setCustomerAccess(isOwnerOrAdmin);
      setFinanceAccess(financeAllowed);
      setOperationsAccess(operationsAllowed);
      setSupportAccess(supportAllowed);
      setNotificationAccess(isOwnerOrAdmin);
      setSupportOnly(onlySupport);
      setTab(onlySupport ? 'support' : financeAllowed ? 'dashboard' : operationsAllowed ? 'operations' : 'drivers');
      setHasPortalAccess(true);
      setAccessReady(true);
    };
    void checkAccess().catch(() => { void denyAccess(); });
    return () => { active = false; };
  }, [signedIn]);

  useEffect(() => {
    if (!supabase || !hasPortalAccess) { setStaffNotifications([]); return; }
    let active = true;
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    const connect = async () => {
      const { data: sessionData } = await supabase!.auth.getSession();
      const userId = sessionData.session?.user.id;
      if (!userId || !active) return;
      const refresh = async () => {
        const { data } = await supabase!.from('notifications')
          .select('id,title,body,data,read_at,created_at').eq('user_id', userId)
          .eq('channel','in_app').order('created_at',{ascending:false}).limit(12);
        if (active) setStaffNotifications((data || []) as StaffNotification[]);
      };
      await refresh();
      if (!active) return;
      channel = supabase!.channel(`staff-notifications-${userId}`)
        .on('postgres_changes',{event:'*',schema:'public',table:'notifications',filter:`user_id=eq.${userId}`},()=>{void refresh();})
        .subscribe();
    };
    void connect();
    return () => { active = false; if (channel) void supabase!.removeChannel(channel); };
  }, [hasPortalAccess]);

  async function openStaffNotification(item: StaffNotification) {
    const data = item.data ?? {};
    if (typeof data.ticket_id === 'string') setTab('support');
    else if (typeof data.driver_application_id === 'string') setTab('applications');
    else if (typeof data.order_id === 'string') setTab('operations');
    await markStaffNotificationRead(item.id);
  }

  async function markStaffNotificationRead(id: string) {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return;
    const { error } = await supabase.from('notifications').update({read_at:new Date().toISOString()}).eq('id',id).eq('user_id',userId);
    if (!error) setStaffNotifications(rows=>rows.map(row=>row.id===id?{...row,read_at:new Date().toISOString()}:row));
  }

  useEffect(() => { if (hasPortalAccess && accessReady && !supportOnly) void loadAll(); }, [hasPortalAccess, accessReady, supportOnly, loadAll]);

  async function signInAdminWithPassword(identifier: 'phone' | 'email') {
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    if (password.length < 8) return setMessage('أدخل كلمة المرور الصحيحة.');
    if (identifier === 'phone' && !/^\+[1-9]\d{7,14}$/.test(phone.trim())) return setMessage('أدخل رقم الهاتف بالصيغة الدولية.');
    setBusy(true); setMessage('');
    const { error } = identifier === 'email'
      ? await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
      : await supabase.auth.signInWithPassword({ phone: phone.trim(), password });
    setBusy(false);
    if (error) setMessage(error.message);
    else setMessage('تم تسجيل الدخول؛ يجري التحقق من صلاحية المدير.');
  }

  async function requestPasswordReset() {
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    const targetEmail = email.trim().toLowerCase();
    if (!targetEmail) return setMessage('أدخل البريد الإلكتروني أولاً.');
    setBusy(true); setMessage('');
    const redirectTo = new URL(import.meta.env.BASE_URL, 'https://menugo-platform.github.io').toString();
    const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, { redirectTo });
    setBusy(false);
    if (error) setMessage(`تعذر إرسال رابط الاستعادة: ${error.message}`);
    else setMessage('إذا كان البريد مسجلاً، سيصلك رابط إعادة تعيين كلمة المرور. افحص صندوق الوارد والرسائل غير المرغوب فيها.');
  }

  async function saveRecoveredPassword() {
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    if (newPassword.length < 8) return setMessage('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
    if (newPassword !== confirmNewPassword) return setMessage('كلمتا المرور غير متطابقتين.');
    setBusy(true); setMessage('');
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setBusy(false);
    if (error) setMessage(`تعذر تحديث كلمة المرور: ${error.message}`);
    else {
      setRecoveryMode(false); setNewPassword(''); setConfirmNewPassword(''); setPassword('');
      await supabase.auth.signOut();
      setMessage('تم تحديث كلمة المرور بنجاح. سجّل الدخول الآن بكلمة المرور الجديدة.');
    }
  }

  async function signInAdminWithGoogle() {
    if (!googleOAuthConfigured) return setMessage('تسجيل الدخول باستخدام Google غير متاح حتى تهيئة مزود Google في Supabase Auth.');
    if (!supabase) return setMessage('إعدادات Supabase غير مكتملة.');
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).toString() } });
    setBusy(false);
    if (error) setMessage(error.message);
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setDrivers([]); setApplications([]); setOrders([]); setSelected(null);
  }

  async function rpc(name: keyof Database['public']['Functions'], args: Record<string, unknown>, success: string) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.rpc(name, args as never);
    setBusy(false);
    if (error) { setMessage(error.message); notify(error.message, 'error'); return; }
    setMessage(success); notify(success, 'success');
    await loadAll();
    if (selected) {
      const { data } = await supabase.from('drivers')
        .select('id,user_id,approval_status,availability_status,employment_status,service_zone_id,created_at,terminated_at,termination_reason,suspension_reason,profiles!drivers_user_id_fkey(full_name,phone,email,avatar_url,is_active),vehicles!drivers_vehicle_id_fkey(vehicle_type,make,model,color,plate_number)')
        .eq('id', selected.id).maybeSingle();
      if (data) await loadDriverDetail(data as unknown as Driver);
    }
  }

  async function reviewApplication(item: Application, decision: 'approved' | 'rejected' | 'under_review') {
    const reason = decision === 'rejected' ? await requestText({ title: 'رفض طلب الانضمام', message: 'اكتب سبب الرفض ليُحفظ في سجل المراجعة.', placeholder: 'اكتب سبب الرفض بوضوح', fieldLabel: 'سبب الرفض', multiline: true, danger: true, confirmLabel: 'تأكيد الرفض' }) : null;
    if (decision === 'rejected' && !reason?.trim()) return;
    await rpc('driver_admin_review_application', {
      p_application_id: item.id, p_decision: decision, p_rejection_reason: reason,
    }, decision === 'approved' ? 'تم اعتماد السائق وإنشاء ملفه.' : decision === 'rejected' ? 'تم رفض طلب الانضمام وتسجيل السبب.' : 'تم تحويل الطلب إلى قيد المراجعة.');
  }

  async function reviewDocument(doc: DocumentRow, decision: 'approved' | 'rejected') {
    const reason = decision === 'rejected' ? await requestText({ title: 'رفض الوثيقة', message: 'اكتب سبب رفض الوثيقة ليظهر في سجل المراجعة.', placeholder: 'سبب الرفض', multiline: true, danger: true, confirmLabel: 'تأكيد الرفض' }) : null;
    if (decision === 'rejected' && !reason?.trim()) return;
    await rpc('driver_admin_review_document', {
      p_document_id: doc.id, p_decision: decision, p_rejection_reason: reason,
    }, decision === 'approved' ? 'تم اعتماد الوثيقة.' : 'تم رفض الوثيقة وتسجيل السبب.');
  }

  async function driverAction(driver: Driver, action: string) {
    const reason = await requestText({ title: 'سبب الإجراء الإداري', message: 'يرجى إدخال السبب. سيُحفظ مع الإجراء في سجل التدقيق.', placeholder: 'اكتب السبب الذي يوضح الإجراء الإداري', fieldLabel: 'سبب الإجراء', multiline: true, confirmLabel: 'متابعة' });
    if (!reason?.trim()) return;
    const map: Record<string, { rpc: keyof Database['public']['Functions']; args: Record<string, unknown>; done: string }> = {
      suspend: { rpc: 'driver_admin_suspend', args: { p_driver_id: driver.id, p_reason: reason }, done: 'تم إيقاف السائق مؤقتاً.' },
      reactivate: { rpc: 'driver_admin_reactivate', args: { p_driver_id: driver.id, p_reason: reason }, done: 'تمت إعادة تفعيل السائق.' },
      terminate: { rpc: 'driver_admin_terminate', args: { p_driver_id: driver.id, p_reason: reason }, done: 'تم فصل السائق نهائياً مع الاحتفاظ بسجلاته.' },
      rehire: { rpc: 'driver_admin_request_rehire', args: { p_driver_id: driver.id, p_reason: reason }, done: 'سُجل طلب إعادة التوظيف، ولا يمكن استقبال مهام قبل الاعتماد.' },
    };
    const chosen = map[action]; if (chosen) await rpc(chosen.rpc, chosen.args, chosen.done);
  }

  async function approveRehire(driver: Driver) {
    if (!(await requestConfirm({ title: 'اعتماد إعادة التوظيف', message: 'هل راجعت الوثائق والموافقات اللازمة؟ سيُفعّل حساب السائق بعد الاعتماد.', confirmLabel: 'اعتماد إعادة التوظيف', danger: true }))) return;
    await rpc('driver_admin_approve_rehire', { p_driver_id: driver.id }, 'تم اعتماد إعادة التوظيف. أصبح السائق نشطاً وغير متصل حتى يسجل توفره.');
  }

  async function assignOrder(order: ReadyOrder) {
    const driverId = targetDrivers[order.id];
    const reason = assignReasons[order.id]?.trim();
    if (!driverId || !reason) { setMessage('اختر السائق واكتب سبب التعيين أو إعادة الإسناد.'); return; }
    await rpc('admin_assign_driver_to_order', { p_order_id: order.id, p_driver_id: driverId, p_reason: reason },
      `تم إسناد الطلب #${order.order_number} يدوياً.`);
  }

  async function assignOperationsOrder(order: OperationsOrder) {
    const driverId = targetDrivers[order.order_id];
    const reason = assignReasons[order.order_id]?.trim();
    if (!driverId || !reason) { setMessage('اختر سائقاً متاحاً واكتب سبب الإسناد أو إعادة الإسناد.'); return; }
    await rpc('admin_assign_driver_to_order', {
      p_order_id: order.order_id, p_driver_id: driverId, p_reason: reason,
    }, `تم إسناد الطلب #${order.order_number} يدوياً، وسُجل الإجراء في سجل العمليات.`);
    await loadOperationsCenter();
  }

  async function recordOperationsIntervention(order: OperationsOrder) {
    if (!supabase) return;
    const draft = operationsDrafts[order.order_id] ?? { eventType: 'staff_note' as OperationsInterventionType, reason: '' };
    const reason = draft.reason.trim();
    if (reason.length < 3) { setMessage('اكتب سبب التدخل أو وصف المشكلة قبل التسجيل.'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('admin_record_order_intervention', {
      p_order_id: order.order_id,
      p_event_type: draft.eventType,
      p_reason: reason,
      p_details: { source: 'operations_center', observed_order_status: order.status },
    });
    setBusy(false);
    if (error) { setMessage(`تعذر تسجيل التدخل: ${error.message}`); return; }
    setMessage(`تم تسجيل ${interventionTypeLabel[draft.eventType]} للطلب #${order.order_number} مع اسم الموظف والوقت.`);
    setOperationsDrafts(current => ({ ...current, [order.order_id]: { ...draft, reason: '' } }));
    await loadOperationsCenter();
  }


  async function createPricingRule() {
    if (!restaurantAccess) { setMessage('تعديل أسعار التوصيل متاح للمالك والمدير فقط.'); return; }
    if (!zones.length) { setMessage('أضف منطقة خدمة فعالة أولاً قبل إنشاء قاعدة تسعير.'); return; }
    if (!supabase) return;
    const values = [ruleBase, rulePerKm, ruleMinimum, ruleService, ruleAreaFee].map(value => parseSypAmount(value));
    if (!ruleName.trim() || !ruleZone || values.some(value => value === null)) {
      setMessage('أدخل اسم القاعدة والمنطقة ومبالغ صحيحة غير سالبة بالليرة السورية، دون كسور.'); return;
    }
    const [baseFee, perKmFee, minimumFee, serviceFee, areaFee] = values as [number, number, number, number, number];
    setBusy(true);
    const { error } = await supabase.from('pricing_rules').insert({
      name: ruleName.trim(), zone_id: ruleZone, base_fee_minor: baseFee,
      per_km_fee_minor: perKmFee, minimum_fee_minor: minimumFee, service_fee_minor: serviceFee, area_fee_minor: areaFee, is_active: true,
    });
    setBusy(false);
    if (error) { setMessage(`تعذر حفظ قاعدة التسعير: ${error.message}`); return; }
    setRuleName(''); setRuleBase('0'); setRulePerKm('0'); setRuleMinimum('0'); setRuleService('0'); setRuleAreaFee('0');
    setMessage('تم إنشاء قاعدة التسعير. ستستخدمها عروض الأسعار الجديدة.'); await loadPricingRules();
  }

  async function togglePricingRule(rule: PricingRule) {
    if (rule.is_active && rule.zone_id && zones.some(zone => zone.id === rule.zone_id && zone.is_active) && !pricingRules.some(other => other.id !== rule.id && other.zone_id === rule.zone_id && other.is_active)) {
      setMessage('لا يمكن إيقاف آخر قاعدة تسعير فعالة لمنطقة نشطة. أوقف المنطقة أولاً أو فعّل قاعدة بديلة.'); return;
    }
    if (!restaurantAccess) { setMessage('تعديل أسعار التوصيل متاح للمالك والمدير فقط.'); return; }
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from('pricing_rules').update({ is_active: !rule.is_active }).eq('id', rule.id);
    setBusy(false);
    if (error) setMessage(`تعذر تحديث قاعدة التسعير: ${error.message}`);
    else { setMessage(rule.is_active ? 'تم إيقاف قاعدة التسعير.' : 'تم تفعيل قاعدة التسعير.'); await loadPricingRules(); }
  }

  const visibleDrivers = useMemo(() => drivers.filter(d => {
    const name = d.profiles?.full_name ?? '';
    const mobile = d.profiles?.phone ?? '';
    const matches = `${name} ${mobile}`.toLowerCase().includes(search.toLowerCase());
    return matches && (filter === 'all' || d.employment_status === filter);
  }), [drivers, filter, search]);

  const visibleOperationsOrders = useMemo(() => {
    const rows = operationsSnapshot?.orders ?? [];
    const needle = operationsSearch.trim().toLowerCase();
    return rows.filter(order => {
      const matchesFilter = operationsFilter === 'all'
        || (operationsFilter === 'attention' && Boolean(order.attention_reason))
        || (operationsFilter === 'unassigned' && order.is_unassigned)
        || order.order_channel === operationsFilter;
      const matchesSearch = !needle || `${order.order_number} ${order.customer_name} ${order.customer_phone ?? ''} ${order.restaurant_name ?? ''} ${order.driver_name ?? ''}`.toLowerCase().includes(needle);
      return matchesFilter && matchesSearch;
    });
  }, [operationsSnapshot, operationsFilter, operationsSearch]);


  if (!sessionReady) return <main className="shell"><p>جارٍ التحقق من الجلسة...</p></main>;
  if (signedIn && !accessReady) return <main className="shell"><p>جارٍ التحقق من صلاحيات الحساب...</p></main>;

  const managerBasePath = import.meta.env.BASE_URL;
  const customerSiteBaseHref = managerBasePath.endsWith('/admin-login/')
    ? managerBasePath.replace(/admin-login\/$/, '')
    : '/';
  const customerSiteHref = `${customerSiteBaseHref}${customerSiteBaseHref.includes('?') ? '&' : '?'}fromAdmin=1`;

  return <main className="shell" dir="rtl">
    <header className="admin-shell-header"><img className="brand-mark" src={`${import.meta.env.BASE_URL}brand/menugo-mark.png`} alt="MenuGo"/><strong>{APP_NAME} — لوحة الإدارة</strong>
      <nav className="admin-route-switch" aria-label="التنقل بين الموقع ولوحة التحكم">
        <a href={customerSiteHref} onClick={() => { try { window.sessionStorage.setItem('menugo_manager_portal_return', '1'); } catch { /* The fromAdmin URL parameter remains as a fallback. */ } }}>الموقع</a>
        <a href={`${managerBasePath}`} aria-current="page">لوحة التحكم</a>
      </nav>
      {notificationAccess && <button type="button" className="admin-notification-bell" aria-label={`إشعارات المدير، ${staffNotifications.filter(item => !item.read_at).length} غير مقروء`} aria-expanded={staffNotificationsOpen} onClick={() => setStaffNotificationsOpen(value => !value)}>🔔 {staffNotifications.some(item => !item.read_at) && <span>{staffNotifications.filter(item => !item.read_at).length}</span>}</button>}
    </header>
    {hasPortalAccess && staffNotificationsOpen && <section className="staff-notifications">
      <h2>تنبيهات العمليات</h2>
      {staffNotifications.length === 0 && <p>لا توجد إشعارات حالياً.</p>}\n      {staffNotifications.slice(0,6).map(item=><article key={item.id}>
        <div><strong>{item.title}</strong><p>{item.body}</p><small>{new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
          <button className="secondary" onClick={()=>void openStaffNotification(item)}>فتح الإشعار</button>
        </div>
        {!item.read_at && <button className="secondary" onClick={()=>void markStaffNotificationRead(item.id)}>مقروء</button>}
      </article>)}
    </section>}
    {!hasPortalAccess ? <section className="hero">
      <p className="eyebrow">بوابة الإدارة والعمليات</p><h1>إدارة السائقين بأمان</h1>
      <p>لا يتم إنشاء صلاحية إدارية من صفحة الدخول؛ تُمنح الأدوار من داخل النظام بواسطة المالك.</p>
      <div className="auth-card"><h2>{recoveryMode ? 'تعيين كلمة مرور جديدة' : 'دخول المدير — رابط خاص'}</h2>
        {recoveryMode ? <>
          <label>كلمة المرور الجديدة</label><input dir="ltr" type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" />
          <label>تأكيد كلمة المرور</label><input dir="ltr" type="password" value={confirmNewPassword} onChange={e => setConfirmNewPassword(e.target.value)} autoComplete="new-password" />
          <button disabled={busy} onClick={() => void saveRecoveredPassword()}>حفظ كلمة المرور الجديدة</button>
        </> : <>
          <label>البريد الإلكتروني</label><input dir="ltr" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
          <label>رقم الهاتف</label><input dir="ltr" value={phone} onChange={e => setPhone(normalizeDigits(e.target.value))} autoComplete="off" />
          <label>كلمة المرور</label><input dir="ltr" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" />
          <button disabled={busy} onClick={() => void signInAdminWithPassword('email')}>الدخول بالبريد وكلمة المرور</button>
          <button className="secondary" disabled={busy} onClick={() => void signInAdminWithPassword('phone')}>الدخول بالهاتف وكلمة المرور</button>
          {!googleOAuthConfigured && <small className="auth-provider-note">تسجيل الدخول باستخدام Google غير مفعّل حتى تأكيد إعداد مزود Google في Supabase Auth.</small>}<button className="secondary" disabled={busy || !googleOAuthConfigured} onClick={() => void signInAdminWithGoogle()}>المتابعة باستخدام Google</button>
          <button className="secondary" disabled={busy} onClick={() => void requestPasswordReset()}>نسيت كلمة المرور؟ أرسل رابط الاستعادة</button>
        </>}
        {message && <p role="status">{message}</p>}
      </div>
    </section> : <section className="operations">
      <div className="operations-heading">
        <div><p className="eyebrow">لوحة الإدارة</p><h1>إدارة الشركة والعمليات</h1>
          <p>إدارة الشركة ومركز العمليات والطلبات والسائقين والإيرادات والمستحقات.</p></div>
        <div className="toolbar">{!supportOnly && <button onClick={() => void loadAll()} disabled={loading}>{loading ? 'جارٍ التحديث...' : 'تحديث البيانات'}</button>}<button className="secondary" onClick={signOut}>تسجيل الخروج</button></div>
      </div>
      {message && <p className="notice" role="status">{message}</p>}
      <nav className="admin-nav-groups" aria-label="أقسام لوحة الإدارة">
        {supportOnly ? <section className="admin-nav-group"><h2>المساعدة</h2><div className="admin-nav-items">{supportAccess && <button className={tab === 'support' ? 'active' : ''} onClick={() => setTab('support')}><span>الدعم والشكاوى</span><small>متابعة مشكلات المستخدمين والرد على طلبات المساعدة.</small></button>}</div></section> : <>
          <details className="admin-nav-group" open={["dashboard","operations","assignment","delivery_proofs","whatsapp","phone","direct"].includes(tab)}>
            <summary><h2>الرئيسية والطلبات</h2></summary>
            <div className="admin-nav-items">
              {financeAccess && <button className={tab === 'dashboard' ? 'active' : ''} onClick={() => setTab('dashboard')}><span>الرئيسية</span><small>ملخص سريع لحالة المنصة وأهم الأرقام.</small></button>}
              {operationsAccess && <button className={tab === 'operations' ? 'active' : ''} onClick={() => setTab('operations')}><span>مركز الطلبات والعمليات ({operationsSnapshot?.orders.length ?? 0})</span><small>متابعة الطلبات الحالية وحل المشكلات التشغيلية.</small></button>}
              {operationsAccess && <button className={tab === 'assignment' ? 'active' : ''} onClick={() => setTab('assignment')}><span>تعيين ونقل الطلبات ({orders.length})</span><small>اختيار السائق المناسب أو نقل الطلب إلى سائق آخر.</small></button>}
              {operationsAccess && <button className={tab === 'delivery_proofs' ? 'active' : ''} onClick={() => setTab('delivery_proofs')}><span>إثباتات التسليم</span><small>مراجعة صور أو أدلة إتمام توصيل الطلب.</small></button>}
              {operationsAccess && <button className={tab === 'whatsapp' ? 'active' : ''} onClick={() => setTab('whatsapp')}><span>طلبات واتساب ({whatsappOrders.length})</span><small>مراجعة الطلبات التي وصلت من واتساب.</small></button>}
              {operationsAccess && <button className={tab === 'phone' ? 'active' : ''} onClick={() => setTab('phone')}><span>الطلبات الهاتفية ({phoneOrders.length})</span><small>متابعة الطلبات التي سجّلها الفريق عبر الهاتف.</small></button>}
              {operationsAccess && <button className={tab === 'direct' ? 'active' : ''} onClick={() => setTab('direct')}><span>الدليفري المباشر ({directOrders.length})</span><small>متابعة طلبات التوصيل غير المرتبطة بمطعم.</small></button>}
            </div>
          </details>
          <details className="admin-nav-group" open={["drivers","applications","driver_profile_requests","driver_statistics","driver_announcements","tracking"].includes(tab)}>
            <summary><h2>السائقون</h2></summary>
            <div className="admin-nav-items">
              {operationsAccess && <button className={tab === 'drivers' ? 'active' : ''} onClick={() => setTab('drivers')}><span>ملفات السائقين ({drivers.length})</span><small>عرض بيانات السائقين وحالة اعتمادهم.</small></button>}
              {operationsAccess && <button className={tab === 'applications' ? 'active' : ''} onClick={() => setTab('applications')}><span>طلبات الانضمام ({applications.length})</span><small>مراجعة طلبات السائقين الجدد وقبولها أو رفضها.</small></button>}
              {operationsAccess && <button className={tab === 'driver_profile_requests' ? 'active' : ''} onClick={() => setTab('driver_profile_requests')}><span>طلبات تعديل الملفات</span><small>مراجعة تغييرات بيانات السائق قبل اعتمادها.</small></button>}
              {operationsAccess && <button className={tab === 'driver_statistics' ? 'active' : ''} onClick={() => setTab('driver_statistics')}><span>إحصائيات السائقين</span><small>متابعة الأداء والنشاط والأرقام الخاصة بالسائقين.</small></button>}
              {operationsAccess && <button className={tab === 'driver_announcements' ? 'active' : ''} onClick={() => setTab('driver_announcements')}><span>رسائل السائقين</span><small>إرسال تنبيهات ومعلومات مهمة للسائقين.</small></button>}
              {notificationAccess && <button className={tab === 'tracking' ? 'active' : ''} onClick={() => setTab('tracking')}><span>تتبع السائقين ({liveDrivers.length})</span><small>عرض مواقع السائقين المتاحة على الخريطة.</small></button>}
            </div>
          </details>
          <details className="admin-nav-group" open={["restaurants","customers","analytics"].includes(tab)}>
            <summary><h2>المطاعم والعملاء</h2></summary>
            <div className="admin-nav-items">
              {restaurantAccess && <button className={tab === 'restaurants' ? 'active' : ''} onClick={() => setTab('restaurants')}><span>المطاعم وQR</span><small>إدارة المطاعم وروابط قوائمها ورموز QR.</small></button>}
              {customerAccess && <button className={tab === 'customers' ? 'active' : ''} onClick={() => setTab('customers')}><span>العملاء والعناوين</span><small>البحث عن العملاء ومراجعة عناوينهم.</small></button>}
              {restaurantAccess && <button className={tab === 'analytics' ? 'active' : ''} onClick={() => setTab('analytics')}><span>تحليلات المنصة والمواقع</span><small>فهم الزيارات والنشاط وأداء المنصة.</small></button>}
            </div>
          </details>
          <details className="admin-nav-group" open={["revenue","finance","payments","reports"].includes(tab)}>
            <summary><h2>المالية والتقارير</h2></summary>
            <div className="admin-nav-items">
              {financeAccess && <button className={tab === 'revenue' ? 'active' : ''} onClick={() => setTab('revenue')}><span>العمولات ومصادر الدخل</span><small>ضبط ومراجعة عمولات المنصة ومصادر الإيراد.</small></button>}
              {financeAccess && <button className={tab === 'finance' ? 'active' : ''} onClick={() => setTab('finance')}><span>الحسابات والتسويات</span><small>مراجعة الحركات المالية وتسوية المستحقات.</small></button>}
              {financeAccess && <button className={tab === 'payments' ? 'active' : ''} onClick={() => setTab('payments')}><span>التحصيل النقدي ({paymentOrders.filter(row => row.remaining_due_syp > 0).length})</span><small>متابعة المبالغ النقدية المتبقية على الطلبات.</small></button>}
              {financeAccess && <button className={tab === 'reports' ? 'active' : ''} onClick={() => setTab('reports')}><span>التقارير</span><small>استخراج ملخصات وتقارير عن نشاط المنصة.</small></button>}
            </div>
          </details>
          <details className="admin-nav-group" open={["notifications","support","pricing","settings"].includes(tab)}>
            <summary><h2>التواصل والإعدادات</h2></summary>
            <div className="admin-nav-items">
              {notificationAccess && <button className={tab === 'notifications' ? 'active' : ''} onClick={() => setTab('notifications')}><span>إعدادات الإشعارات (متقدم)</span><small>لتهيئة Push وSMS والبريد وواتساب والقوالب وسجل الإرسال؛ الرسائل اليومية للسائقين في قسم مستقل.</small></button>}
              {supportAccess && <button className={tab === 'support' ? 'active' : ''} onClick={() => setTab('support')}>الدعم والشكاوى</button>}
              {restaurantAccess && <button className={tab === 'pricing' ? 'active' : ''} onClick={() => setTab('pricing')}><span>أسعار التوصيل</span><small>تحديد مناطق الخدمة وقواعد حساب أجرة التوصيل.</small></button>}
              {restaurantAccess && <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}><span>إعدادات خدمات الطلبات</span><small>تشغيل أو إيقاف طرق الطلب المتاحة للعملاء.</small></button>}
            </div>
          </details>
        </>}
      </nav>
      {!supportOnly && <nav className="mobile-admin-dock" aria-label="التنقل السريع">
        {financeAccess && <button type="button" className={tab === 'dashboard' ? 'active' : ''} onClick={() => setTab('dashboard')}><span aria-hidden="true">⌂</span><small>الرئيسية</small></button>}
        {operationsAccess && <button type="button" className={tab === 'operations' || tab === 'assignment' ? 'active' : ''} onClick={() => setTab('operations')}><span aria-hidden="true">▤</span><small>الطلبات</small></button>}
        {operationsAccess && <button type="button" className={['drivers','applications','driver_profile_requests','driver_statistics','driver_announcements','tracking'].includes(tab) ? 'active' : ''} onClick={() => setTab('drivers')}><span aria-hidden="true">♙</span><small>السائقون</small></button>}
        {restaurantAccess && <button type="button" className={tab === 'restaurants' || tab === 'customers' ? 'active' : ''} onClick={() => setTab('restaurants')}><span aria-hidden="true">▦</span><small>المطاعم</small></button>}
        {financeAccess && <button type="button" className={['revenue','finance','payments','reports'].includes(tab) ? 'active' : ''} onClick={() => setTab('finance')}><span aria-hidden="true">◷</span><small>المالية</small></button>}
      </nav>}
      {tab === 'support' && supportAccess && <SupportDesk />}
      {tab === 'reports' && financeAccess && <ReportsCenter />}
      {tab === 'analytics' && restaurantAccess && <PlatformAnalytics />}
      {tab === 'notifications' && notificationAccess && <NotificationCenter />}
      {tab === 'delivery_proofs' && operationsAccess && <DeliveryProofReview />}
      {tab === 'driver_profile_requests' && operationsAccess && <DriverProfileChangeRequests />}
      {tab === 'driver_statistics' && operationsAccess && <DriverStatistics />}
      {tab === 'driver_announcements' && operationsAccess && <DriverAnnouncements />}


      {tab === 'restaurants' && restaurantAccess && <RestaurantManagement />}
      {tab === 'customers' && customerAccess && <CustomerManagement />}

      {tab === 'operations' && operationsAccess && <div className="panel operations-center-panel">
        <div className="section-heading">
          <div><p className="eyebrow">المراقبة والتدخل المباشر</p><h2>مركز العمليات</h2>
            <p className="muted">متابعة موحدة للطلبات والسائقين عبر المنصة وواتساب والهاتف والدليفري المباشر. يتحدث المركز تلقائياً كل 15 ثانية.</p>
            {operationsSnapshot?.generated_at && <small className="muted">آخر تحديث: {new Date(operationsSnapshot.generated_at).toLocaleString('ar-SY-u-nu-latn')}</small>}
          </div>
          <button className="secondary" disabled={operationsLoading} onClick={() => void loadOperationsCenter()}>{operationsLoading ? 'جارٍ التحديث...' : 'تحديث المركز'}</button>
        </div>

        <div className="ops-metric-grid">
          <article><small>الطلبات النشطة</small><strong>{operationsSnapshot?.summary.active_orders ?? 0}</strong></article>
          <article className="ops-metric-warning"><small>طلبات بحاجة إلى تدخل</small><strong>{operationsSnapshot?.summary.attention_orders ?? 0}</strong></article>
          <article><small>طلبات توصيل غير مسندة</small><strong>{operationsSnapshot?.summary.unassigned_delivery_orders ?? 0}</strong></article>
          <article><small>سائقون متاحون</small><strong>{operationsSnapshot?.summary.available_drivers ?? 0}</strong></article>
          <article><small>سائقون مشغولون</small><strong>{operationsSnapshot?.summary.busy_drivers ?? 0}</strong></article>
          <article><small>عروض بانتظار رد السائق</small><strong>{operationsSnapshot?.summary.offered_drivers ?? 0}</strong></article>
        </div>

        <section className="ops-section">
          <div className="section-heading"><div><h3>مواقع السائقين على الخريطة</h3><p className="muted">تظهر مواقع السائقين المعروفة خلال آخر 24 ساعة؛ الموقع الحديث ملوّن حسب الحالة، والرمادي يعني آخر موقع معروف غير حديث. الأخضر متاح، والأزرق مشغول، والذهبي عرض بانتظار الرد أو متوقف مؤقتاً.</p></div></div>
          <OperationsMap drivers={operationsSnapshot?.drivers ?? []} />
          <div className="ops-driver-list">
            {(operationsSnapshot?.drivers ?? []).map(driver => <article key={driver.driver_id}>
              <div><strong>{driver.driver_name || 'سائق'}</strong><small>{driver.active_order_number ? `الطلب #${driver.active_order_number}` : 'لا توجد مهمة فعالة'}</small></div>
              <span className={`pill ${driver.availability_status === 'available' ? 'active' : ''}`}>{availabilityLabel[driver.availability_status] ?? driver.availability_status}</span>
              <small>{driver.location_fresh ? `موقع حديث · ${new Date(driver.location_received_at!).toLocaleTimeString('ar-SY-u-nu-latn')}` : 'لا يوجد موقع حديث'}</small>
              {driver.driver_phone && <a href={`tel:${driver.driver_phone}`}>{driver.driver_phone}</a>}
            </article>)}
            {!(operationsSnapshot?.drivers.length) && <p className="empty-state">لا توجد حسابات سائقين معتمدة ونشطة حالياً.</p>}
          </div>
        </section>

        <section className="ops-section">
          <div className="ops-filters">
            <label>تصفية الطلبات
              <select value={operationsFilter} onChange={event => setOperationsFilter(event.target.value as OperationsFilter)}>
                <option value="all">جميع الطلبات النشطة</option>
                <option value="attention">بحاجة إلى تدخل</option>
                <option value="unassigned">غير مسندة إلى سائق</option>
                <option value="whatsapp">طلبات واتساب</option>
                <option value="phone">طلبات الهاتف</option>
                <option value="direct">الدليفري المباشر</option>
              </select>
            </label>
            <label>البحث عن طلب أو عميل أو سائق
              <input value={operationsSearch} onChange={event => setOperationsSearch(event.target.value)} placeholder="رقم الطلب أو الاسم أو الهاتف" />
            </label>
          </div>
          <div className="ops-orders-heading"><h3>الطلبات الجديدة والنشطة ({visibleOperationsOrders.length})</h3><small>يُعرض أحدث 200 طلب نشط كحد أقصى.</small></div>
          {!operationsSnapshot && operationsLoading ? <p className="empty">جارٍ تحميل مركز العمليات...</p>
            : visibleOperationsOrders.length === 0 ? <p className="empty">لا توجد طلبات مطابقة للتصفية الحالية.</p>
            : visibleOperationsOrders.map(order => {
              const draft = operationsDrafts[order.order_id] ?? { eventType: order.attention_reason ? 'delay_intervention' as OperationsInterventionType : 'staff_note' as OperationsInterventionType, reason: '' };
              const canAssign = order.fulfillment_type === 'delivery' && ['ready','assigned'].includes(order.status);
              const eligibleDrivers = (operationsSnapshot?.drivers ?? []).filter(driver => driver.availability_status === 'available' && !driver.active_assignment_status && driver.employment_status === 'active');
              return <article className={`ops-order-card ${order.attention_reason ? 'ops-order-attention' : ''}`} key={order.order_id}>
                <div className="ops-order-title">
                  <div><strong>طلب #{order.order_number}</strong><span className="pill">{operationChannelLabel[order.order_channel] ?? order.order_channel}</span><span className="pill">{order.fulfillment_type === 'pickup' ? 'استلام ذاتي' : 'توصيل'}</span></div>
                  <div><strong>{operationStatusLabel[order.status] ?? order.status}</strong><small>{new Date(order.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></div>
                </div>
                {order.attention_reason && <p className="ops-attention-reason">{order.attention_reason}</p>}
                <div className="ops-order-facts">
                  <div><small>العميل</small><strong>{order.customer_name || 'عميل'}</strong>{order.customer_phone && <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a>}</div>
                  <div><small>المطعم / نقطة الخدمة</small><strong>{order.restaurant_name || (order.order_channel === 'direct' ? 'دليفري مباشر — دون مطعم مسجل' : 'غير محدد')}</strong>{order.restaurant_phone && <a href={`tel:${order.restaurant_phone}`}>{order.restaurant_phone}</a>}</div>
                  <div><small>السائق المكلّف</small><strong>{order.driver_name || (order.assignment_status === 'offered' ? 'بانتظار قبول السائق' : 'لم يُسند إلى سائق')}</strong>{order.driver_phone && <a href={`tel:${order.driver_phone}`}>{order.driver_phone}</a>}{order.assignment_status && <small>{operationAssignmentLabel[order.assignment_status] ?? order.assignment_status}</small>}</div>
                </div>
                {(order.direct_item_description || order.phone_request_description) && <p className="muted">تفاصيل الطلب: {order.direct_item_description || order.phone_request_description}</p>}
                {(order.pickup_contact_name || order.pickup_contact_phone || order.dropoff_contact_name || order.dropoff_contact_phone) && <p className="muted">جهات الاتصال المباشرة: الاستلام {order.pickup_contact_name || ''} {order.pickup_contact_phone ? `· ${order.pickup_contact_phone}` : ''} — التسليم {order.dropoff_contact_name || ''} {order.dropoff_contact_phone ? `· ${order.dropoff_contact_phone}` : ''}</p>}
                {(order.order_channel === 'whatsapp' || order.order_channel === 'phone') && <p className="muted">{order.order_channel === 'whatsapp' ? `حالة واتساب: ${order.whatsapp_status || 'غير محددة'}` : `حالة العملية الهاتفية: ${order.phone_workflow_status || 'غير محددة'} · موافقة العميل: ${order.phone_approval_status || 'غير محددة'}`}</p>}
                <div className="ops-addresses"><p><strong>نقطة الاستلام:</strong> {operationAddressText(order.pickup_address)}</p><p><strong>عنوان التسليم:</strong> {operationAddressText(order.delivery_address)}</p></div>
                <div className="ops-notes">
                  {order.general_order_notes && <p><strong>ملاحظة عامة:</strong> {order.general_order_notes}</p>}
                  {order.restaurant_notes && <p><strong>ملاحظة المطعم:</strong> {order.restaurant_notes}</p>}
                  {order.driver_notes && <p><strong>ملاحظة السائق:</strong> {order.driver_notes}</p>}
                </div>
                {order.dispatch_last_error && <p className="ops-error-note">تعثر الإسناد التلقائي: {order.dispatch_last_error} · المحاولات: {order.dispatch_attempt_count ?? 0}</p>}
                {order.driver_location_fresh && <p className="ops-location-note">موقع السائق محدث: {new Date(order.driver_location_received_at!).toLocaleTimeString('ar-SY-u-nu-latn')}</p>}

                {canAssign && <section className="ops-assignment-box">
                  <strong>{order.assignment_id ? 'إعادة إسناد الطلب' : 'تعيين سائق للطلب'}</strong>
                  <div className="ops-assignment-controls">
                    <select aria-label={`السائق الجديد للطلب ${order.order_number}`} value={targetDrivers[order.order_id] ?? ''} onChange={event => setTargetDrivers(current => ({ ...current, [order.order_id]: event.target.value }))}>
                      <option value="">اختر سائقاً متاحاً</option>
                      {eligibleDrivers.map(driver => <option value={driver.driver_id} key={driver.driver_id}>{driver.driver_name} — {driver.location_fresh ? 'موقع حديث' : 'الموقع غير محدث'}</option>)}
                    </select>
                    <input aria-label={`سبب الإسناد للطلب ${order.order_number}`} value={assignReasons[order.order_id] ?? ''} onChange={event => setAssignReasons(current => ({ ...current, [order.order_id]: event.target.value }))} placeholder="سبب التعيين أو إعادة الإسناد (إلزامي)" />
                    <button disabled={busy || !eligibleDrivers.length} onClick={() => void assignOperationsOrder(order)}>تأكيد الإسناد</button>
                  </div>
                  {!eligibleDrivers.length && <small className="muted">لا يوجد سائق متاح بلا مهمة أخرى حالياً. يمكن تسجيل متابعة للطلب أدناه.</small>}
                  {order.is_unassigned && <small className="warning-note">الطلب لا يملك إسناداً نشطاً. لا تُنشئ مهمة جديدة قبل اختيار سائق مؤهل.</small>}
                </section>}

                <section className="ops-intervention-box">
                  <strong>تسجيل تدخل أو مشكلة تشغيلية</strong>
                  <div className="ops-intervention-controls">
                    <select value={draft.eventType} onChange={event => setOperationsDrafts(current => ({ ...current, [order.order_id]: { ...draft, eventType: event.target.value as OperationsInterventionType } }))}>
                      {Object.entries(interventionTypeLabel).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                    </select>
                    <textarea value={draft.reason} onChange={event => setOperationsDrafts(current => ({ ...current, [order.order_id]: { ...draft, reason: event.target.value } }))} rows={2} maxLength={1200} placeholder="اكتب الإجراء الذي اتخذته أو وصف المشكلة وسبب التدخل (إلزامي)" />
                    <button className="secondary" disabled={busy || draft.reason.trim().length < 3} onClick={() => void recordOperationsIntervention(order)}>تسجيل التدخل</button>
                  </div>
                </section>

                <details className="ops-history-details" open={expandedOperationOrders[order.order_id] ?? false} onToggle={event => setExpandedOperationOrders(current => ({ ...current, [order.order_id]: (event.currentTarget as HTMLDetailsElement).open }))}>
                  <summary>سجل تغييرات الإسناد والإجراءات ({order.history?.length ?? 0})</summary>
                  {!order.history?.length ? <p className="muted">لا توجد تغييرات إسناد أو تدخلات مسجلة لهذا الطلب بعد.</p> : <div className="ops-history-list">
                    {order.history.map((event, index) => <article key={`${event.event_type}-${event.created_at}-${index}`}>
                      <strong>{operationEventLabel[event.event_type] ?? event.event_type}</strong>
                      <small>{new Date(event.created_at).toLocaleString('ar-SY-u-nu-latn')} · بواسطة: {event.actor_name || (event.source === 'automatic_dispatch' ? 'النظام الآلي' : 'غير متاح')}</small>
                      {event.driver_name && <small>السائق: {event.driver_name}</small>}
                      {event.assignment_status && <small>حالة الإسناد: {operationAssignmentLabel[event.assignment_status] ?? event.assignment_status}</small>}
                      {event.reason && <p>{event.reason}</p>}
                    </article>)}
                  </div>}
                </details>
              </article>;
            })}
        </section>
      </div>}

      {tab === 'dashboard' && financeAccess && <div className="panel dashboard-panel">
        <div className="detail-heading dashboard-heading">
          <div><p className="eyebrow">نظرة عامة على الشركة</p><h2>لوحة الإدارة الرئيسية</h2>
            <p>مؤشرات اليوم حسب توقيت دمشق، مع أرصدة المستحقات الحالية.</p>
            {dashboardSummary && <small className="muted">تاريخ التقرير: {dashboardSummary.report_date} · آخر تحديث: {new Date(dashboardSummary.generated_at).toLocaleString('ar-SY-u-nu-latn', { timeZone: dashboardSummary.timezone_name })}</small>}
          </div>
          <button className="secondary" disabled={dashboardLoading} onClick={() => void loadDashboardData()}>{dashboardLoading ? 'جارٍ التحديث...' : 'تحديث المؤشرات'}</button>
        </div>
        {dashboardLoading && !dashboardSummary ? <p className="empty">جارٍ تحميل مؤشرات الشركة...</p> : !dashboardSummary ? <div className="empty">لا توجد بيانات للعرض أو تعذر تحميل لوحة الإدارة.</div> : <>
          <section className="dashboard-section">
            <h3>الطلبات والعمليات اليوم</h3>
            <div className="dashboard-metric-grid">
              <article><small>عدد الطلبات اليوم</small><strong>{Number(dashboardSummary.today_orders).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
              <article><small>الطلبات النشطة</small><strong>{Number(dashboardSummary.active_orders).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
              <article className={Number(dashboardSummary.delayed_orders) > 0 ? 'dashboard-warning' : ''}><small>الطلبات المتأخرة في التحضير</small><strong>{Number(dashboardSummary.delayed_orders).toLocaleString('ar-SY-u-nu-latn')}</strong><em>بعد زمن التحضير + 10 دقائق</em></article>
              <article><small>الطلبات الملغاة اليوم</small><strong>{Number(dashboardSummary.cancelled_orders).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
            </div>
          </section>
          <section className="dashboard-section">
            <h3>السائقون والمطاعم</h3>
            <div className="dashboard-metric-grid">
              <article><small>السائقون المتاحون</small><strong>{Number(dashboardSummary.available_drivers).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
              <article><small>السائقون المشغولون</small><strong>{Number(dashboardSummary.busy_drivers).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
              <article><small>المطاعم النشطة</small><strong>{Number(dashboardSummary.active_restaurants).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
            </div>
          </section>
          <section className="dashboard-section">
            <h3>الإيرادات المحققة اليوم</h3>
            <div className="dashboard-metric-grid dashboard-financial-grid">
              <article><small>أجور التوصيل (شاملة رسم المنطقة)</small><strong>{formatSyp(Number(dashboardSummary.delivery_fees_today_syp))}</strong><em>ليرة سورية</em></article>
              <article><small>عمولات المطاعم</small><strong>{formatSyp(Number(dashboardSummary.restaurant_commissions_today_syp))}</strong><em>ليرة سورية</em></article>
              <article className="dashboard-revenue-total"><small>إيرادات الشركة</small><strong>{formatSyp(Number(dashboardSummary.company_revenue_today_syp))}</strong><em>العمولات + التوصيل + رسوم الخدمة · ل.س</em></article>
            </div>
          </section>
          <section className="dashboard-section">
            <h3>المستحقات والأرصدة الحالية</h3>
            <div className="dashboard-metric-grid dashboard-financial-grid">
              <article><small>مستحقات المطاعم على الشركة</small><strong>{formatSyp(Number(dashboardSummary.restaurant_payables_syp))}</strong><em>ليرة سورية</em></article>
              <article><small>مستحقات السائقين على الشركة</small><strong>{formatSyp(Number(dashboardSummary.driver_earnings_due_syp))}</strong><em>ليرة سورية</em></article>
              <article><small>النقد بعهدة السائقين</small><strong>{formatSyp(Number(dashboardSummary.driver_cash_held_syp))}</strong><em>ليرة سورية · مستحق للشركة</em></article>
              <article><small>عمولات مستحقة من المطاعم</small><strong>{formatSyp(Number(dashboardSummary.restaurant_commissions_due_syp))}</strong><em>ليرة سورية</em></article>
            </div>
          </section>
          <section className="dashboard-section">
            <div className="section-heading"><h3>الطلبات حسب نوع الخدمة</h3><span className="pill">طلبات اليوم</span></div>
            {!dashboardSummary.service_breakdown?.length ? <p className="empty">لا توجد طلبات خلال اليوم حتى الآن.</p> : <div className="table-wrap"><table className="revenue-table dashboard-services-table"><thead><tr><th>قناة الطلب</th><th>طريقة الاستلام</th><th>عدد الطلبات</th></tr></thead><tbody>
              {dashboardSummary.service_breakdown.map((row, index) => <tr key={`${row.order_channel}-${row.fulfillment_type}-${index}`}><td>{({platform:'الطلب الإلكتروني',whatsapp:'واتساب',phone:'الهاتف',direct:'الدليفري المباشر'} as Record<string,string>)[row.order_channel] ?? row.order_channel}</td><td>{row.fulfillment_type === 'pickup' ? 'استلام ذاتي' : 'مع التوصيل'}</td><td>{Number(row.orders_count).toLocaleString('ar-SY-u-nu-latn')}</td></tr>)}
            </tbody></table></div>}
          </section>
          <p className="dashboard-footnote">تُحتسب إيرادات اليوم من الطلبات التي سُجلت «تم التسليم» اليوم فقط. مؤشر التأخير الحالي يقيس تجاوز وقت التحضير المحدد للمطعم بعشر دقائق، ولا يقيس تأخر الطريق لعدم وجود موعد وصول متوقع محفوظ في النظام. العملة المعتمدة: الليرة السورية حصراً.</p>
        </>}
      </div>}

      {tab === 'drivers' && operationsAccess && <div className="content-grid">
        <div className="panel">
          <div className="list-tools"><input value={search} onChange={e => setSearch(e.target.value)} placeholder="ابحث بالاسم أو الهاتف..." />
            <select value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="all">كل الحالات</option><option value="active">نشط</option>
              <option value="suspended">موقوف مؤقتاً</option><option value="terminated">مفصول نهائياً</option>
              <option value="pending_reapproval">بانتظار إعادة التوظيف</option><option value="pending_approval">بانتظار الاعتماد</option>
            </select></div>
          <div className="driver-list">
            {visibleDrivers.length === 0 ? <div className="empty">لا توجد سجلات مطابقة.</div> : visibleDrivers.map(driver =>
              <button className={`driver-row ${selected?.id === driver.id ? 'selected' : ''}`} key={driver.id} onClick={() => void loadDriverDetail(driver)}>
                <span className="avatar">{driver.profiles?.avatar_url ? <img src={driver.profiles.avatar_url} alt="" /> : (driver.profiles?.full_name?.[0] ?? 'س')}</span>
                <span className="driver-summary"><strong>{driver.profiles?.full_name || 'اسم غير مسجل'}</strong><small>{driver.profiles?.phone || 'لا يوجد هاتف مسجل'}</small></span>
                <span className={`pill ${driver.employment_status}`}>{employmentLabel[driver.employment_status] ?? driver.employment_status}</span>
              </button>)}
          </div>
        </div>
        <div className="panel detail-panel">
          {!selected ? <div className="empty detail-empty">اختر سائقاً لعرض بياناته وسجله وإجراءاته.</div> : <>
            <div className="detail-heading"><div><p className="eyebrow">ملف السائق</p><h2>{selected.profiles?.full_name || 'اسم غير مسجل'}</h2>
              <p>{selected.profiles?.phone || 'لا يوجد رقم هاتف'} · {selected.profiles?.email || 'لا يوجد بريد إلكتروني'} · {selected.profiles?.is_active ? 'الحساب مفعل' : 'الحساب غير مفعل'}</p></div>
              <span className={`pill ${selected.employment_status}`}>{employmentLabel[selected.employment_status]}</span></div>
            <div className="facts">
              <div><small>حالة الاعتماد</small><strong>{approvalLabel[selected.approval_status] ?? selected.approval_status}</strong></div>
              <div><small>حالة الاتصال</small><strong>{availabilityLabel[selected.availability_status] ?? selected.availability_status}</strong></div>
              <div><small>المركبة</small><strong>{selected.vehicles ? `${selected.vehicles.make ?? ''} ${selected.vehicles.model ?? ''} (${selected.vehicles.vehicle_type})` : 'غير مسجلة'}</strong></div>
              <div><small>رقم اللوحة</small><strong>{selected.vehicles?.plate_number ?? '—'}</strong></div>
              <div><small>منطقة الخدمة</small><strong>{zones.find(z => z.id === selected.service_zone_id)?.name ?? 'غير محددة'}</strong>
                <select aria-label="منطقة خدمة السائق" value={selected.service_zone_id ?? ''} onChange={e => void rpc('driver_admin_set_service_zone', { p_driver_id: selected.id, p_service_zone_id: e.target.value || null }, 'تم تحديث منطقة خدمة السائق.')}>
                  <option value="">إزالة منطقة الخدمة</option>{zones.map(zone => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
                </select>
              </div>
              <div><small>تاريخ التسجيل</small><strong>{new Date(selected.created_at).toLocaleDateString('ar-SY-u-nu-latn')}</strong></div>
            </div>
            {selected.termination_reason && <p className="warning-note">سبب الفصل السابق: {selected.termination_reason}</p>}
            {selected.suspension_reason && <p className="warning-note">سبب الإيقاف: {selected.suspension_reason}</p>}
            <div className="action-row">
              {selected.employment_status === 'active' && <><button className="warning" disabled={busy} onClick={() => void driverAction(selected, 'suspend')}>إيقاف مؤقت</button><button className="danger" disabled={busy} onClick={() => void driverAction(selected, 'terminate')}>فصل نهائي</button></>}
              {selected.employment_status === 'suspended' && <button disabled={busy} onClick={() => void driverAction(selected, 'reactivate')}>إعادة التفعيل</button>}
              {selected.employment_status === 'terminated' && <button disabled={busy} onClick={() => void driverAction(selected, 'rehire')}>طلب إعادة التوظيف</button>}
              {selected.employment_status === 'pending_reapproval' && <button disabled={busy} onClick={() => void approveRehire(selected)}>اعتماد إعادة التوظيف</button>}
            </div>
            <h3>وثائق السائق</h3>
            {documents.length === 0 ? <p className="muted">لا توجد وثائق مسجلة لهذا السائق.</p> : documents.map(doc =>
              <div className="record" key={doc.id}><div><strong>{documentLabel[doc.document_type] ?? doc.document_type}</strong><small>الحالة: {doc.status} {doc.expires_at ? ` · الانتهاء: ${doc.expires_at}` : ''}</small>
                {doc.rejection_reason && <small className="danger-text">سبب الرفض: {doc.rejection_reason}</small>}
                <small><button className="link-button" onClick={async () => { if (!supabase) return; const { data, error } = await supabase.storage.from('driver-documents').createSignedUrl(doc.storage_path, 300); if (error) setMessage(error.message); else if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener,noreferrer'); }}>فتح ملف الوثيقة</button> · مسار التخزين: {doc.storage_path}</small></div>
                {doc.status === 'pending' && <div className="compact-actions"><button onClick={() => void reviewDocument(doc, 'approved')}>اعتماد</button><button className="danger" onClick={() => void reviewDocument(doc, 'rejected')}>رفض</button></div>}
              </div>)}
            <h3>سجل الطلبات والتوصيلات</h3>
            {assignments.length === 0 ? <p className="muted">لا توجد مهام مسجلة.</p> : assignments.map(job =>
              <div className="record" key={job.id}><strong>طلب #{job.orders?.order_number ?? '—'}</strong><small>{job.orders?.restaurants?.name ?? 'مطعم غير محدد'} · {job.orders?.status ?? '—'} · حالة الإسناد: {job.status}</small><small>{new Date(job.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></div>)}
            <h3>تقييمات السائق</h3>
            {ratings.length === 0 ? <p className="muted">لا توجد تقييمات مسجلة لهذا السائق.</p> : ratings.map(item => <div className="record" key={item.id}><strong>{'★'.repeat(item.rating)}{'☆'.repeat(5-item.rating)} · طلب #{item.order_id.slice(0,8)}</strong>{item.comment && <small>{item.comment}</small>}<small>{new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></div>)}
            <h3>الشكاوى المرتبطة بالسائق</h3>
            {tickets.length === 0 ? <p className="muted">لا توجد شكاوى مرتبطة مباشرة بهذا السائق.</p> : tickets.map(item => <div className="record" key={item.id}><strong>{item.subject}</strong><small>{item.description}</small><small>الحالة: {item.status} · {new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</small></div>)}
            <h3>السجل الإداري التاريخي</h3>
            {history.length === 0 ? <p className="muted">لا توجد إجراءات تاريخية مسجلة بعد.</p> : history.map(event =>
              <div className="record" key={event.id}><strong>{actionLabel[event.action] ?? event.action}</strong><small>{event.previous_status ?? '—'} ← {event.new_status ?? '—'} · {new Date(event.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>{event.reason && <small>السبب: {event.reason}</small>}<small>منفذ الإجراء: {event.actor_user_id ?? 'غير متاح'}</small></div>)}
          </>}
        </div>
      </div>}

      {tab === 'applications' && operationsAccess && <div className="panel">
        <h2>طلبات انضمام السائقين</h2>
        {applications.length === 0 ? <div className="empty">لا توجد طلبات جديدة بانتظار المراجعة.</div> : applications.map(item =>
          <article className="application-card" key={item.id}>
            <div><strong>{item.full_name}</strong><p>{item.phone} · {item.city}</p><small>تاريخ التقديم: {new Date(item.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
              {item.experience_notes && <p>الخبرة: {item.experience_notes}</p>}</div>
            <div className="compact-actions"><button onClick={() => void reviewApplication(item, 'approved')}>قبول واعتماد</button><button className="danger" onClick={() => void reviewApplication(item, 'rejected')}>رفض</button><button className="secondary" onClick={() => void reviewApplication(item, 'under_review')}>قيد المراجعة</button></div>
          </article>)}
      </div>}

      {tab === 'assignment' && operationsAccess && <div className="panel">
        <h2>تعيين السائق يدوياً ونقل الطلبات</h2>
        <p className="muted">تعرض الطلبات الجاهزة أو المسندة حالياً. يتحقق الخادم من اعتماد السائق ونشاط حسابه وعدم انشغاله، ويسجل السائق السابق والجديد وسبب النقل.</p>
        {orders.length === 0 ? <div className="empty">لا توجد طلبات جاهزة أو مسندة حالياً.</div> : orders.map(order =>
          <article className="assignment-card" key={order.id}>
            <div><strong>طلب #{order.order_number}</strong>{order.general_order_notes && <p>ملاحظة عامة: {order.general_order_notes}</p>}<small>{order.restaurants?.name ?? 'مطعم غير محدد'} · الحالة: {order.status === 'ready' ? 'جاهز' : 'مسند'}</small></div>
            <div className="assignment-controls">
              <select value={targetDrivers[order.id] ?? ''} onChange={e => setTargetDrivers(old => ({ ...old, [order.id]: e.target.value }))}>
                <option value="">اختر السائق</option>
                {drivers.filter(d => d.employment_status === 'active' && d.approval_status === 'approved' && d.availability_status === 'available' && d.profiles?.is_active).map(d =>
                  <option key={d.id} value={d.id}>{d.profiles?.full_name ?? 'سائق'} — {availabilityLabel[d.availability_status] ?? d.availability_status}</option>)}
              </select>
              <input value={assignReasons[order.id] ?? ''} onChange={e => setAssignReasons(old => ({ ...old, [order.id]: e.target.value }))} placeholder="سبب التعيين أو النقل (إلزامي)" />
              <button disabled={busy} onClick={() => void assignOrder(order)}>تأكيد الإسناد</button>
            </div>
          </article>)}
      </div>}

      {tab === 'tracking' && notificationAccess && <section className="panel tracking-panel">
        <div className="section-heading"><div><h2>مواقع السائقين أثناء التوصيل</h2><p>تظهر المواقع الحديثة للمهام النشطة فقط. الموقع الذي تجاوز 90 ثانية لا يعرض على أنه مباشر.</p></div><button className="secondary" onClick={() => { if (supabase) void supabase.rpc('get_staff_live_driver_locations').then(({data}) => setLiveDrivers((data ?? []) as AdminLiveDriver[])); }}>تحديث المواقع</button></div>
        <AdminLiveMap locations={liveDrivers}/>
        {!liveDrivers.length ? <p className="empty-state">لا توجد مواقع مستلمة لمهام توصيل نشطة حالياً.</p> : <div className="tracking-list">
          {liveDrivers.map(item => {
            const fresh = item.is_fresh && Date.now() - new Date(item.received_at).getTime() <= 90000;
            return <article className="tracking-driver" key={item.assignment_id}>
              <strong>{item.driver_name || 'سائق'}</strong><span>الطلب #{item.order_number}</span>
              <span>{fresh ? 'موقع حديث' : 'تعذر تحديث الموقع'}</span>
              <small>{new Date(item.received_at).toLocaleString('ar-SY-u-nu-latn')}</small>
              {item.phone && <a href={`tel:${item.phone}`}>{item.phone}</a>}
            </article>;
          })}
        </div>}
      </section>}

      {tab === 'whatsapp' && operationsAccess && <div className="panel">
        <h2>متابعة الطلبات المسجلة عبر واتساب</h2>
        <p className="muted">هذه الطلبات مسجلة داخل المنصة. فتح واتساب لا يثبت إرسال الرسالة، وإرسال الرسالة لا يعني قبول المطعم.</p>
        {whatsappOrders.length === 0 ? <div className="empty">لا توجد طلبات واتساب حالياً.</div> : whatsappOrders.map(order =>
          <article className="assignment-card" key={order.id}>
            <div><strong>طلب #{order.order_number} · {order.restaurants?.name || 'مطعم غير محدد'}</strong>
              <p>طريقة الاستلام: {order.fulfillment_type === 'delivery' ? 'توصيل' : 'استلام ذاتي'}</p>
              <p>حالة الطلب: {order.status} · حالة واتساب: {order.whatsapp_status || 'غير محددة'}</p>
              <small>التسجيل: {new Date(order.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
              {order.whatsapp_opened_at && <small>فتح واتساب: {new Date(order.whatsapp_opened_at).toLocaleString('ar-SY-u-nu-latn')}</small>}
              {order.whatsapp_response_at && <small>رد المطعم: {new Date(order.whatsapp_response_at).toLocaleString('ar-SY-u-nu-latn')}</small>}
               {order.general_order_notes && <p>ملاحظة عامة: {order.general_order_notes}</p>}
            </div>
          </article>)}
        <button className="secondary" onClick={() => void loadWhatsAppOrders()}>تحديث طلبات واتساب</button>
      </div>}

      {tab === 'phone' && operationsAccess && <div className="panel">
        <h2>متابعة الطلبات عبر الهاتف</h2>
        <p className="muted">تظهر طريقة التواصل والسعر المتوقع والسعر الذي أكده المطعم وحالة موافقة العميل وحالة التوصيل.</p>
        {phoneOrders.length === 0 ? <div className="empty">لا توجد طلبات هاتفية حالياً.</div> : phoneOrders.map(order => {
          const detail = Array.isArray(order.phone_order_details) ? order.phone_order_details[0] : order.phone_order_details;
          return <article className="assignment-card" key={order.id}>
            <div><strong>طلب #{order.order_number} · {order.restaurants?.name || 'مطعم غير محدد'}</strong>
              <p>{detail?.contact_mode === 'customer_called' ? 'العميل اتصل بالمطعم' : 'السائق يتصل بالمطعم نيابة عن العميل'}</p>
              <p>{detail?.request_description || 'تفاصيل الطلب غير متاحة'}</p>
               {order.general_order_notes && <p>ملاحظة عامة: {order.general_order_notes}</p>}
              <p>حالة الطلب والتوصيل: {order.status} · حالة العملية الهاتفية: {detail?.workflow_status || 'غير متاحة'}</p>
              <p>السعر المتوقع: {formatSyp(Number(detail?.expected_restaurant_amount_syp ?? 0))} · السعر المؤكد: {detail?.quoted_restaurant_amount_syp == null ? 'بانتظار عرض السعر' : formatSyp(Number(detail.quoted_restaurant_amount_syp))}</p>
              <p>توفر المطعم: {detail?.restaurant_availability || 'غير محدد'} · موافقة العميل: {detail?.approval_status || 'غير متاحة'} · إسناد السائق: {order.delivery_assignments?.[0]?.status || 'بانتظار الإسناد'}</p>
              <p>المجموع: {formatSyp(Number(order.total_minor))} (يشمل التوصيل والخدمة)</p>
              <small>{new Date(order.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
            </div>
          </article>;
        })}
        <button className="secondary" onClick={() => void loadPhoneOrders()}>تحديث الطلبات الهاتفية</button>
      </div>}

      {tab === 'direct' && operationsAccess && <div className="panel">
        <h2>متابعة طلبات الدليفري المباشر</h2>
        <p className="muted">طلبات استلام وتسليم بين أي عنوانين، مع إظهار حالة الإسناد والشراء وموافقة العميل.</p>
        {directOrders.length === 0 ? <div className="empty">لا توجد طلبات دليفري مباشر حالياً.</div> : directOrders.map(order => {
          const detail = Array.isArray(order.direct_delivery_details) ? order.direct_delivery_details[0] : order.direct_delivery_details;
          return <article className="assignment-card" key={order.id}>
            <strong>طلب مباشر #{order.order_number}</strong>
            <p>الغرض: {detail?.item_description || 'غير متاح'}</p>
             {order.general_order_notes && <p>ملاحظة عامة: {order.general_order_notes}</p>}
            <p>الاستلام: {order.pickup_address_snapshot?.address_line || 'غير محدد'}</p>
            <p>التسليم: {order.delivery_address_snapshot?.address_line || 'غير محدد'}</p>
            <p>حالة الطلب: {order.status} · حالة السائق: {order.delivery_assignments?.[0]?.status || 'بانتظار الإسناد'}</p>
            <p>الشراء: {detail?.purchase_required ? `${detail.purchase_status} · موافقة العميل: ${detail.purchase_approval_status} · القيمة: ${detail.purchase_amount_syp == null ? 'لم تحدد' : formatSyp(Number(detail.purchase_amount_syp))}` : 'لا يتطلب شراء'}</p>
            <p>أجرة التوصيل: {formatSyp(Number(order.delivery_fee_minor))} · رسوم الخدمة: {formatSyp(Number(order.service_fee_minor))} · الإجمالي: {formatSyp(Number(order.total_minor))}</p>
            <small>{new Date(order.created_at).toLocaleString('ar-SY-u-nu-latn')}</small>
          </article>;
        })}
        <button className="secondary" onClick={() => void loadDirectOrders()}>تحديث الطلبات المباشرة</button>
      </div>}

      {tab === 'settings' && restaurantAccess && <div className="panel">
        <div className="section-heading">
          <div><h2>إعدادات خدمات الطلبات</h2><p className="muted">تُطبّق هذه المفاتيح في قاعدة البيانات أيضاً. إيقاف الخدمة يمنع إنشاء طلبات جديدة فقط ولا يغيّر الطلبات السابقة أو النشطة.</p></div>
          <button className="secondary" disabled={settingsLoading || busy} onClick={() => void loadSystemSettings()}>{settingsLoading ? 'جارٍ التحديث...' : 'تحديث الإعدادات'}</button>
        </div>
        {!systemSettings ? <p className="empty-state">{settingsLoading ? 'جارٍ تحميل الإعدادات...' : 'تعذر تحميل الإعدادات أو لا توجد صلاحية إدارة. يلزم حساب مالك أو مدير.'}</p> : <>
          {(!directDeliveryApiUrl || !zones.some(zone => zone.is_active && pricingRules.some(rule => rule.zone_id === zone.id && rule.is_active))) && <p className="notice">لا يمكن تفعيل الدليفري المباشر قبل نشر عامل الخدمة وإضافة منطقة خدمة فعالة وقاعدة تسعير فعالة مرتبطة بها. يمكنك إيقاف الخدمة الحالية، وسيظل التفعيل محجوباً حتى اكتمال الإعداد.</p>}
          {import.meta.env.VITE_AUTH_SMS_CONFIGURED !== 'true' && <p className="notice">تفعيل التحقق عبر SMS محجوب حتى يتم إعداد مزود الرسائل واختباره في Supabase Auth، ثم ضبط متغير الجاهزية في إعدادات النشر.</p>}
          <div className="settings-list">
            {(['restaurant_online_order','whatsapp_order','phone_order','direct_delivery','self_pickup','driver_order_restaurant','sms_phone_verification'] as SystemSettingKey[]).map(key => {
              const setting = systemSettings.settings[key];
              if (!setting) return null;
              return <article className="settings-row" key={key}>
                <div className="settings-copy"><strong>{systemSettingLabels[key].title}</strong><p>{systemSettingLabels[key].description}</p>
                  <small>آخر تحديث: {new Date(setting.updated_at).toLocaleString('ar-SY-u-nu-latn')}</small>
                </div>
                <div className="compact-actions"><span className={`pill ${setting.enabled ? 'active' : ''}`}>{setting.enabled ? 'مفعّلة' : 'متوقفة'}</span>
                  <button disabled={busy || (key === 'direct_delivery' && !setting.enabled && (!directDeliveryApiUrl || !zones.some(zone => zone.is_active && pricingRules.some(rule => rule.zone_id === zone.id && rule.is_active)))) || (key === 'sms_phone_verification' && !setting.enabled && import.meta.env.VITE_AUTH_SMS_CONFIGURED !== 'true')} className={setting.enabled ? 'secondary' : ''} onClick={() => void changeSystemSetting(key, !setting.enabled)}>{setting.enabled ? 'إيقاف الخدمة' : 'تفعيل الخدمة'}</button>
                </div>
              </article>;
            })}
          </div>
          <h3>سجل تغييرات الإعدادات</h3>
          {!systemSettings.audit.length ? <p className="empty-state">لا توجد تغييرات مسجلة بعد.</p> : <div className="settings-audit">
            {systemSettings.audit.map(entry => <article key={entry.id}>
              <strong>{systemSettingLabels[entry.setting_key]?.title ?? entry.setting_key}</strong>
              <span>{entry.old_enabled ? 'مفعّلة' : 'متوقفة'} ← {entry.new_enabled ? 'مفعّلة' : 'متوقفة'}</span>
              <small>بواسطة: {entry.actor_name || 'حساب غير متاح'} · {new Date(entry.changed_at).toLocaleString('ar-SY-u-nu-latn')}</small>
            </article>)}
          </div>}
          <div className="notice"><strong>تنبيه تكامل SMS:</strong> هذا المفتاح يحفظ سياسة التحقق ويسجل تغييرها. إرسال SMS والتحقق من الرمز يعتمدان على إعداد مزود الهاتف في Supabase Auth. لا تعتبر الرسائل جاهزة للإنتاج قبل ضبط المزود ومفاتيحه واختبار الرمز الصحيح والخاطئ والمنتهي وحدود المحاولات وإعادة الإرسال. لا يوجد مزود خارجي أو مفتاح إنتاجي مرفق في هذه النسخة.</div>
        </>}
      </div>}

      {tab === 'revenue' && financeAccess && <div className="panel">
        <div className="section-heading">
          <div><h2>العمولات ومصادر دخل الشركة</h2><p className="muted">كل المبالغ بالليرة السورية. تغيير النسبة الافتراضية يؤثر على المطاعم غير المحددة بعمولة مخصصة، ولا يعيد احتساب الطلبات السابقة.</p></div>
          <button className="secondary" disabled={revenueLoading || busy} onClick={() => void loadRevenueData()}>{revenueLoading ? 'جارٍ التحديث...' : 'تحديث البيانات'}</button>
        </div>
        {!revenueSettings ? <p className="empty">{revenueLoading ? 'جارٍ تحميل إعدادات الإيرادات...' : 'تعذر تحميل الإعدادات. يلزم حساب مخول.'}</p> : <>
          <div className="pricing-form revenue-settings-form">
            <label>عمولة المطاعم الافتراضية (%)<input type="number" min="0" max="100" step="0.01" disabled={!restaurantAccess} value={commissionPercent} onChange={e=>setCommissionPercent(e.target.value)} /></label>
            <p className="muted revenue-help">تُطبّق على المطاعم غير المعلّمة بعمولة مخصصة. يمكن تخصيص عمولة مطعم بصورة مستقلة في إدارة المطاعم.</p>
            {!restaurantAccess && <p className="notice">صلاحيتك تسمح بعرض الإيرادات فقط. تعديل العمولات متاح للمالك والمدير.</p>}
            <button disabled={busy || !restaurantAccess} onClick={()=>void saveRevenueSettings()}>حفظ نسبة العمولة</button>
          </div>
          <h3>مصادر الدخل</h3><p className="muted">رسوم الخدمة ورسوم المنطقة جزء من تسعير التوصيل. أما الاشتراكات والإعلانات المدفوعة فليستا جاهزتين للتحصيل أو الفوترة حالياً.</p>
          <details className="revenue-future-options"><summary>ميزات مستقبلية — غير متاحة حالياً</summary><div className="settings-list">
            <article className="settings-row"><div className="settings-copy"><strong>اشتراكات المطاعم</strong><p>لا توجد حالياً باقات أو فواتير أو تحصيل اشتراكات.</p></div><span className="pill">{revenueSettings.restaurant_subscriptions_enabled ? 'مخزّنة كمفعّلة — التنفيذ غير متاح' : 'غير مفعّلة'}</span></article>
            <article className="settings-row"><div className="settings-copy"><strong>الإعلانات المدفوعة</strong><p>إدارة الحملات الإعلانية داخل المنصة منفصلة؛ لا توجد فوترة أو تحصيل للحملات المدفوعة.</p></div><span className="pill">{revenueSettings.promotions_enabled ? 'مخزّنة كمفعّلة — التنفيذ غير متاح' : 'غير مفعّلة'}</span></article>
          </div></details>
          <h3>عمولات المطاعم</h3>
          {!restaurantCommissions.length ? <p className="empty">لا توجد مطاعم مسجلة بعد.</p> : <div className="settings-list">{restaurantCommissions.map(restaurant=><article className="settings-row" key={restaurant.restaurant_id}>
            <div className="settings-copy"><strong>{restaurant.restaurant_name}</strong><p>{commissionCustomDrafts[restaurant.restaurant_id] ? 'عمولة مخصصة لهذا المطعم' : 'يستخدم النسبة الافتراضية للشركة'}</p></div>
            <div className="commission-editor"><label><input type="checkbox" checked={commissionCustomDrafts[restaurant.restaurant_id] ?? false} disabled={!restaurantAccess} onChange={e=>setCommissionCustomDrafts(current=>({...current,[restaurant.restaurant_id]:e.target.checked}))}/> عمولة مخصصة</label><input aria-label={`عمولة ${restaurant.restaurant_name}`} type="number" min="0" max="100" step="0.01" disabled={!restaurantAccess || !commissionCustomDrafts[restaurant.restaurant_id]} value={commissionDrafts[restaurant.restaurant_id] ?? '0'} onChange={e=>setCommissionDrafts(current=>({...current,[restaurant.restaurant_id]:e.target.value}))}/><button className="secondary" disabled={busy || !restaurantAccess} onClick={()=>void saveRestaurantCommission(restaurant)}>حفظ</button></div>
          </article>)}</div>}
          <h3>ملخص الإيرادات المحققة — الطلبات المسلّمة فقط</h3>
          <p className="muted">الإيراد المعروض إجمالي قبل خصم مستحقات السائقين والمصروفات والتسويات، وهو مجموع عمولة المطعم وأجرة التوصيل والرسم الإضافي للمنطقة ورسوم الخدمة. لا تُحتسب الطلبات الملغاة أو غير المسلّمة، ولا أجرة توصيل للاستلام الذاتي.</p>
          <div className="table-wrap"><table className="revenue-table"><thead><tr><th>قناة الطلب</th><th>نوع التنفيذ</th><th>الطلبات</th><th>عمولة المطعم</th><th>أجرة التوصيل</th><th>رسم المنطقة</th><th>رسوم الخدمة</th><th>إيراد الشركة</th></tr></thead><tbody>
            {revenueSummary.map((row,index)=><tr key={`${row.order_channel}-${row.fulfillment_type}-${index}`}><td>{({platform:'المنصة',whatsapp:'واتساب',phone:'الهاتف',direct:'دليفري مباشر'} as Record<string,string>)[row.order_channel] ?? row.order_channel}</td><td>{row.fulfillment_type === 'pickup' ? 'استلام ذاتي' : 'توصيل'}</td><td>{row.delivered_orders}</td><td>{formatSyp(Number(row.restaurant_commission_syp))}</td><td>{formatSyp(Number(row.delivery_fees_syp))}</td><td>{formatSyp(Number(row.area_fees_syp))}</td><td>{formatSyp(Number(row.service_fees_syp))}</td><td><strong>{formatSyp(Number(row.company_revenue_syp))}</strong></td></tr>)}
            {!revenueSummary.length && <tr><td colSpan={8}>لا توجد طلبات مسلّمة ضمن البيانات المتاحة.</td></tr>}
          </tbody></table></div>
          <h3>سجل تغييرات إعدادات الإيرادات</h3>
          {!revenueSettings.audit.length ? <p className="empty">لا توجد تغييرات مسجلة بعد.</p> : <div className="settings-audit">{revenueSettings.audit.map(entry=><article key={entry.id}><strong>تحديث إعدادات مصادر الدخل</strong><span>العمولة: {Number(entry.old_settings.default_restaurant_commission_basis_points ?? 0)/100}% ← {Number(entry.new_settings.default_restaurant_commission_basis_points ?? 0)/100}%</span><small>بواسطة: {entry.actor_name || 'حساب غير متاح'} · {new Date(entry.changed_at).toLocaleString('ar-SY-u-nu-latn')}</small></article>)}</div>}
        </>}
      </div>}

      {tab === 'finance' && financeAccess && <div className="panel finance-panel">
        <div className="section-heading">
          <div><h2>حسابات السائقين والمطاعم والتسويات</h2><p className="muted">جميع القيود بالليرة السورية. لا يُفترض أن السائق قبض المبلغ لمجرد تسليم الطلب؛ سجّل المقبوض والمدفوع فعلياً، وأي تصحيح يكون بقيد جديد موثق.</p></div>
          <button className="secondary" disabled={financialLoading || busy} onClick={() => void loadFinancialData()}>{financialLoading ? 'جارٍ التحديث...' : 'تحديث الحسابات'}</button>
        </div>
        <div className="notice"><strong>طريقة العمل:</strong> رحّل الطلب المسلّم مرة واحدة، ثم سجّل التحصيل والتسليمات والدفعات الفعلية. دفعة الشركة للمطعم مستقلة عن تحويل المطعم عمولته للشركة، والأرصدة تُحسب من القيود ولا تُعدّل يدوياً.</div>
        {financialTotals && <div className="finance-total-grid">
          <article><small>طلبات رُحّلت مالياً</small><strong>{Number(financialTotals.posted_orders).toLocaleString('ar-SY-u-nu-latn')}</strong></article>
          <article><small>عمولات الشركة المسجلة</small><strong>{formatSyp(Number(financialTotals.platform_commission_syp))}</strong></article>
          <article><small>مستحقات المطاعم القائمة</small><strong>{formatSyp(Number(financialTotals.restaurant_payable_syp))}</strong></article>
          <article><small>عمولات مستحقة للشركة من المطاعم</small><strong>{formatSyp(Number(financialTotals.restaurant_commission_due_syp))}</strong></article>
          <article><small>النقد المتبقي بعهدة السائقين</small><strong>{formatSyp(Number(financialTotals.driver_cash_due_syp))}</strong></article>
          <article><small>مستحقات السائقين القائمة</small><strong>{formatSyp(Number(financialTotals.driver_earnings_due_syp))}</strong></article>
        </div>}

        <h3>طلبات مسلّمة لم تُرحّل مالياً</h3>
        {financialLoading && !unpostedFinancialOrders.length ? <p className="empty">جارٍ تحميل الطلبات...</p> : !unpostedFinancialOrders.length ? <p className="empty">لا توجد طلبات مسلّمة بانتظار الترحيل المالي.</p> : <div className="table-wrap">
          <table className="revenue-table finance-orders-table"><thead><tr><th>الطلب</th><th>المطعم / الخدمة</th><th>السائق</th><th>إجمالي الطلب</th><th>مستحق السائق (ل.س)</th><th>نقد قبضه السائق فعلياً (ل.س)</th><th>ملاحظة</th><th>ترحيل</th></tr></thead><tbody>
            {unpostedFinancialOrders.map(order => {
              const draft = financialOrderDrafts[order.order_id] ?? { driver_earning: '0', cash_collected: '0', note: '' };
              const cannotRecordDriverAmounts = order.fulfillment_type === 'pickup' || !order.driver_id;
              return <tr key={order.order_id}>
                <td><strong>#{order.order_number}</strong><small>{new Date(order.delivered_at ?? '').toLocaleString('ar-SY-u-nu-latn')}</small></td>
                <td>{order.restaurant_name ?? 'دليفري مباشر'}<small>{({platform:'المنصة',whatsapp:'واتساب',phone:'الهاتف',direct:'دليفري مباشر'} as Record<string,string>)[order.order_channel] ?? order.order_channel} · {order.fulfillment_type === 'pickup' ? 'استلام ذاتي' : 'توصيل'}</small></td>
                <td>{order.driver_name ?? (order.fulfillment_type === 'pickup' ? 'لا يحتاج سائقاً' : 'لا يوجد سائق مرتبط')}</td>
                <td><strong>{formatSyp(Number(order.total_syp))}</strong></td>
                <td><input className="finance-inline-input" aria-label={`مستحق السائق للطلب ${order.order_number}`} type="number" min="0" step="1" disabled={cannotRecordDriverAmounts} value={draft.driver_earning} onChange={e=>setFinancialOrderDrafts(current=>({...current,[order.order_id]:{...draft,driver_earning:e.target.value}}))}/></td>
                <td><input className="finance-inline-input" aria-label={`المبلغ المحصل للطلب ${order.order_number}`} type="number" min="0" step="1" disabled={cannotRecordDriverAmounts || order.payment_method !== 'cash'} value={draft.cash_collected} onChange={e=>setFinancialOrderDrafts(current=>({...current,[order.order_id]:{...draft,cash_collected:e.target.value}}))}/><small>{order.payment_method === 'cash' ? `حالة الدفع: ${order.payment_status}` : 'ليس طلباً نقدياً'}</small></td>
                <td><input className="finance-inline-input" aria-label={`ملاحظة الطلب ${order.order_number}`} value={draft.note} onChange={e=>setFinancialOrderDrafts(current=>({...current,[order.order_id]:{...draft,note:e.target.value}}))} placeholder="اختياري"/></td>
                <td><button className="finance-action" disabled={busy} onClick={()=>void postDeliveredOrderFinancials(order)}>ترحيل الحساب</button></td>
              </tr>;
            })}
          </tbody></table>
        </div>}

        <h3>الحسابات والأرصدة الحالية</h3>
        <div className="content-grid finance-grid">
          <section className="panel finance-accounts-panel">
            <div className="section-heading"><h3>السائقون والمطاعم</h3><span className="pill">{financialAccounts.length} حساب</span></div>
            {!financialAccounts.length ? <p className="empty">لا توجد حسابات أو تعذر تحميلها.</p> : <div className="driver-list finance-account-list">
              {financialAccounts.map(account => <button type="button" key={`${account.entity_type}-${account.entity_id}`} className={`driver-row ${selectedFinancialAccount?.entity_id === account.entity_id && selectedFinancialAccount?.entity_type === account.entity_type ? 'selected' : ''}`} onClick={()=>selectFinancialAccount(account)}>
                <span className="avatar">{account.entity_type === 'driver' ? 'س' : 'م'}</span>
                <span className="driver-summary"><strong>{account.entity_name || 'بدون اسم'}</strong>
                  <small>{account.entity_type === 'driver' ? 'سائق' : 'مطعم'} · {account.phone || 'لا يوجد رقم'}</small>
                  {account.entity_type === 'driver' ? <small>نقد على السائق: {formatSyp(Number(account.cash_due_to_company_syp))} · مستحقه: {formatSyp(Number(account.earnings_due_to_driver_syp))}</small> : <><small>مستحق للمطعم: {formatSyp(Number(account.payable_to_restaurant_syp))}</small><small>عمولة مستحقة للشركة: {formatSyp(Number(account.commission_due_from_restaurant_syp))}</small></>}
                </span><span className={`pill ${account.entity_status === 'terminated' || account.entity_status === 'suspended' ? 'suspended' : ''}`}>{account.entity_type === 'driver' ? (employmentLabel[account.entity_status] ?? account.entity_status) : account.entity_status}</span>
              </button>)}
            </div>}
          </section>

          <section className="panel finance-detail-panel">
            {!selectedFinancialAccount ? <div className="detail-empty"><p>اختر حساب سائق أو مطعم لعرض كشف الحساب وتسجيل التسويات.</p></div> : <>
              <div className="detail-heading"><div><p className="eyebrow">كشف الحساب</p><h2>{selectedFinancialAccount.entity_name}</h2><p>{selectedFinancialAccount.entity_type === 'driver' ? 'حساب سائق' : 'حساب مطعم'} · {selectedFinancialAccount.phone || 'لا يوجد رقم مسجل'}</p></div><button className="secondary" disabled={financialLoading} onClick={()=>void loadFinancialAccountDetail(selectedFinancialAccount)}>تحديث الكشف</button></div>
              {selectedFinancialAccount.entity_type === 'driver' ? <div className="facts finance-facts">
                <div><small>النقد الذي يجب تسليمه للشركة</small><strong>{formatSyp(Number(selectedFinancialAccount.cash_due_to_company_syp))}</strong></div>
                <div><small>مستحق السائق من الشركة</small><strong>{formatSyp(Number(selectedFinancialAccount.earnings_due_to_driver_syp))}</strong></div>
                <div><small>صافي الفرق (نقد السائق − مستحقه)</small><strong>{formatSyp(Number(selectedFinancialAccount.net_balance_syp))}</strong></div>
                <div><small>آخر حركة مالية</small><strong>{selectedFinancialAccount.last_entry_at ? new Date(selectedFinancialAccount.last_entry_at).toLocaleString('ar-SY-u-nu-latn') : 'لا توجد حركات'}</strong></div>
              </div> : <div className="facts finance-facts">
                <div><small>المبلغ المستحق للمطعم من الشركة</small><strong>{formatSyp(Number(selectedFinancialAccount.payable_to_restaurant_syp))}</strong></div>
                <div><small>عمولة مستحقة للشركة من المطعم</small><strong>{formatSyp(Number(selectedFinancialAccount.commission_due_from_restaurant_syp))}</strong></div>
                <div><small>الصافي التقريبي (مستحق المطعم − عمولة الشركة)</small><strong>{formatSyp(Number(selectedFinancialAccount.net_balance_syp))}</strong></div>
                <div><small>آخر حركة مالية</small><strong>{selectedFinancialAccount.last_entry_at ? new Date(selectedFinancialAccount.last_entry_at).toLocaleString('ar-SY-u-nu-latn') : 'لا توجد حركات'}</strong></div>
              </div>}

              <h3>تسجيل حركة مالية / تسوية</h3>
              <div className="pricing-form finance-form">
                <label>نوع الحركة<select value={financialMovementType} onChange={e=>setFinancialMovementType(e.target.value as FinancialMovementType)}>
                  {selectedFinancialAccount.entity_type === 'driver' ? <>
                    <option value="cash_handover">السائق سلّم نقداً للشركة</option>
                    <option value="driver_paid_restaurant">السائق دفع للمطعم عن الطلب</option>
                    <option value="driver_payment">الشركة دفعت مستحقات السائق</option>
                  </> : <><option value="restaurant_payment">الشركة دفعت مستحق المطعم</option><option value="restaurant_remittance">المطعم حوّل عمولته للشركة</option></>}
                </select></label>
                <label>المبلغ (ل.س)<input type="number" min="1" step="1" value={financialMovementAmount} onChange={e=>setFinancialMovementAmount(e.target.value)} placeholder="أدخل المبلغ الصحيح"/></label>
                <label>ربط بطلب (اختياري حسب نوع الحركة)<select value={financialMovementOrderId} onChange={e=>setFinancialMovementOrderId(e.target.value)}><option value="">بدون تخصيص لطلب</option>{financialEntityOrders.map(order=><option key={order.order_id} value={order.order_id}>#{order.order_number} · {order.restaurant_name ?? 'دليفري مباشر'} · {formatSyp(Number(order.total_syp))}</option>)}</select></label>
                <label>رقم إيصال / مرجع<input value={financialMovementReference} onChange={e=>setFinancialMovementReference(e.target.value)} placeholder="اختياري"/></label>
                <label className="finance-wide-label">ملاحظة الحركة<input value={financialMovementNote} onChange={e=>setFinancialMovementNote(e.target.value)} placeholder="مثلاً: استلام نقدي من السائق بتاريخ اليوم"/></label>
                <button disabled={busy} onClick={()=>void submitFinancialMovement()}>حفظ الحركة المالية</button>
              </div>
              <p className="muted finance-hint">تسجيل ما دفعه العميل أصبح في تبويب «التحصيل النقدي». الحركة «دفع السائق للمطعم» تخصم المبلغ نفسه من النقد المسجل على السائق ومن مستحق المطعم عن طلب التوصيل. تحويل المطعم عمولته للشركة حركة مستقلة عن دفعة الشركة للمطعم؛ لا تتم المقاصة بينهما تلقائياً.</p>

              <h3>قيد تصحيح موثق</h3>
              <div className="pricing-form finance-form">
                <label>الحساب المراد تصحيحه<select value={financialAdjustmentAccount} onChange={e=>setFinancialAdjustmentAccount(e.target.value)}>
                  {selectedFinancialAccount.entity_type === 'driver' ? <><option value="driver_cash_due">النقد المستحق على السائق للشركة</option><option value="driver_earnings_due">مستحقات السائق</option></> : <><option value="restaurant_payable">المبلغ المستحق للمطعم من الشركة</option><option value="restaurant_commission_due">العمولة المستحقة للشركة من المطعم</option></>}
                </select></label>
                <label>تغيير الرصيد (+ أو −) بالليرة<input type="number" step="1" value={financialAdjustmentDelta} onChange={e=>setFinancialAdjustmentDelta(e.target.value)} placeholder="مثال: -5000 أو 5000"/></label>
                <label>ربط بطلب (اختياري)<select value={financialAdjustmentOrderId} onChange={e=>setFinancialAdjustmentOrderId(e.target.value)}><option value="">بدون طلب</option>{financialEntityOrders.map(order=><option key={order.order_id} value={order.order_id}>#{order.order_number}</option>)}</select></label>
                <label>مرجع التصحيح<input value={financialAdjustmentReference} onChange={e=>setFinancialAdjustmentReference(e.target.value)} placeholder="اختياري"/></label>
                <label className="finance-wide-label">سبب التصحيح (إلزامي)<input value={financialAdjustmentReason} onChange={e=>setFinancialAdjustmentReason(e.target.value)} placeholder="اشرح سبب التصحيح والمستند المؤيد"/></label>
                <button className="finance-secondary-action" disabled={busy} onClick={()=>void submitFinancialAdjustment()}>إضافة قيد تصحيح جديد</button>
              </div>

              <h3>الطلبات المرتبطة بالحساب</h3>
              {!financialEntityOrders.length ? <p className="empty">لا توجد طلبات مرحلة مرتبطة بهذا الحساب.</p> : <div className="table-wrap"><table className="revenue-table finance-mini-table"><thead><tr><th>الطلب</th><th>المطعم</th><th>إجمالي الطلب</th>{selectedFinancialAccount.entity_type === 'driver' ? <><th>نقد على السائق</th><th>مستحق السائق</th></> : <><th>مستحق المطعم</th><th>عمولة مستحقة للشركة</th><th>طريقة الدفع</th></>}</tr></thead><tbody>
                {financialEntityOrders.map(order=><tr key={order.order_id}><td>#{order.order_number}</td><td>{order.restaurant_name ?? 'دليفري مباشر'}</td><td>{formatSyp(Number(order.total_syp))}</td>{selectedFinancialAccount.entity_type === 'driver' ? <><td>{formatSyp(Number(order.cash_balance_syp))}</td><td>{formatSyp(Number(order.driver_earning_balance_syp))}</td></> : <><td>{formatSyp(Number(order.restaurant_payable_balance_syp))}</td><td>{formatSyp(Number(order.restaurant_commission_due_balance_syp))}</td><td>{order.payment_method === 'cash' ? 'نقدي' : order.payment_method}</td></>}</tr>)}
              </tbody></table></div>}

              <h3>سجل الحركات والقيود</h3>
              {!financialStatement.length ? <p className="empty">لا توجد حركات مسجلة لهذا الحساب حتى الآن.</p> : <div className="table-wrap"><table className="revenue-table finance-statement-table"><thead><tr><th>التاريخ</th><th>نوع الحركة</th><th>الحساب</th><th>الطلب</th><th>المبلغ</th><th>أثر الحركة على الرصيد</th><th>الرصيد بعد الحركة</th><th>السبب / الملاحظة</th><th>المنفذ</th></tr></thead><tbody>
                {financialStatement.map(entry=><tr key={entry.entry_id}><td>{new Date(entry.created_at).toLocaleString('ar-SY-u-nu-latn')}</td><td>{({order_cash_collected:'تحصيل نقدي من العميل',order_driver_earning:'استحقاق السائق',order_restaurant_payable:'مستحق مبيعات المطعم',order_restaurant_commission_due:'عمولة مستحقة من المطعم للشركة',order_platform_commission:'عمولة الشركة',cash_handover:'تسليم نقد للشركة',driver_paid_restaurant:'دفع السائق للمطعم',driver_payment:'دفع مستحق السائق',restaurant_payment:'دفع مستحق المطعم',restaurant_remittance:'تحويل عمولة المطعم للشركة',adjustment:'قيد تصحيح'} as Record<string,string>)[entry.entry_type] ?? entry.entry_type}</td><td>{({driver_cash_due:'نقد بعهدة السائق',driver_earnings_due:'مستحق السائق',restaurant_payable:'مستحق المطعم',restaurant_commission_due:'عمولة مستحقة من المطعم للشركة',platform_commission_earned:'عمولة الشركة'} as Record<string,string>)[entry.account_code] ?? entry.account_code}</td><td>{entry.order_number ? `#${entry.order_number}` : '—'}</td><td>{formatSyp(Number(entry.amount_syp))}</td><td className={entry.balance_delta_syp < 0 ? 'finance-negative' : 'finance-positive'}>{entry.balance_delta_syp > 0 ? '+' : ''}{formatSyp(Number(entry.balance_delta_syp))}</td><td>{formatSyp(Number(entry.running_balance_syp))}</td><td>{entry.note}{entry.reference ? <small>مرجع: {entry.reference}</small> : null}</td><td>{entry.actor_name ?? 'حساب غير متاح'}</td></tr>)}
              </tbody></table></div>}
            </>}
          </section>
        </div>
      </div>}


      {tab === 'payments' && financeAccess && <div className="panel payment-collection-panel">
        <div className="section-heading">
          <div><h2>التحصيل النقدي من العملاء</h2><p className="muted">تسجّل هذه الصفحة ما دفعه العميل فعلياً، وتحسب المتبقي عليه لكل طلب. تسليم السائق للنقد للشركة أو دفعه للمطعم لا يُعد دفعة جديدة من العميل.</p></div>
          <button className="secondary" disabled={paymentLoading || busy} onClick={() => void loadPaymentCollection()}>{paymentLoading ? 'جارٍ التحديث...' : 'تحديث التحصيلات'}</button>
        </div>
        <div className="notice"><strong>الدفع الحالي:</strong> الدفع النقدي عند الاستلام فقط. لا يوجد مزود دفع إلكتروني مفعّل حالياً. بنية ربط مزود مستقبلي محفوظة دون تشغيل الدفع الإلكتروني قبل التحقق من ملاءمة المزود ودعمه لليرة السورية وبلد التشغيل.</div>
        <div className="finance-total-grid">
          <article><small>عدد الطلبات المسجلة</small><strong>{paymentOrders.length.toLocaleString('ar-SY-u-nu-latn')}</strong></article>
          <article><small>إجمالي ما دفعه العملاء</small><strong>{formatSyp(paymentOrders.reduce((sum,row)=>sum+Number(row.amount_paid_syp),0))}</strong></article>
          <article><small>إجمالي المتبقي على العملاء</small><strong>{formatSyp(paymentOrders.reduce((sum,row)=>sum+Number(row.remaining_due_syp),0))}</strong></article>
          <article><small>طلبات مدفوعة بالكامل</small><strong>{paymentOrders.filter(row=>row.collection_status==='paid').length.toLocaleString('ar-SY-u-nu-latn')}</strong></article>
        </div>
        <div className="payment-toolbar">
          <label>عرض الطلبات<select value={paymentFilter} onChange={e=>setPaymentFilter(e.target.value as 'all'|'outstanding'|'paid')}>
            <option value="outstanding">التي عليها مبالغ متبقية</option><option value="paid">المدفوعة بالكامل</option><option value="all">كل الطلبات النقدية</option>
          </select></label>
          <span className="muted">كل القيم بالليرة السورية</span>
        </div>
        {paymentLoading && !paymentOrders.length ? <p className="empty">جارٍ تحميل سجل التحصيل...</p> : null}
        {!paymentLoading && !paymentOrders.length ? <p className="empty">لا توجد طلبات نقدية مرحلة مالياً بعد. رحّل الطلب المسلّم من قسم الحسابات والتسويات أولاً.</p> : null}
        {paymentOrders.length > 0 && <div className="table-wrap">
          <table className="revenue-table payment-collection-table"><thead><tr><th>الطلب</th><th>العميل</th><th>المطعم / الخدمة</th><th>المسؤول عن التحصيل</th><th>إجمالي الطلب</th><th>دفع العميل</th><th>المتبقي على العميل</th><th>الحالة</th><th>تسجيل تحصيل جديد</th></tr></thead><tbody>
            {paymentOrders.filter(row => paymentFilter==='all' || (paymentFilter==='paid' ? row.collection_status==='paid' : row.remaining_due_syp>0)).map(order => {
              const draft = paymentDrafts[order.order_id] ?? {amount:'',reference:'',note:'تحصيل نقدي مؤكد من العميل'};
              const isPickup = order.fulfillment_type === 'pickup';
              const statusLabel = order.collection_status === 'paid' ? 'مدفوع بالكامل' : order.collection_status === 'partial' ? 'مدفوع جزئياً' : 'غير مدفوع';
              return <tr key={order.order_id}>
                <td><strong>#{order.order_number}</strong><small>{order.delivered_at ? new Date(order.delivered_at).toLocaleString('ar-SY-u-nu-latn') : '—'}</small></td>
                <td>{order.customer_name || 'عميل'}<small>{order.customer_phone || 'لا يوجد رقم'}</small></td>
                <td>{order.restaurant_name || 'دليفري مباشر'}<small>{isPickup ? 'استلام ذاتي' : 'توصيل'}</small></td>
                <td>{isPickup ? 'المطعم' : (order.driver_name || 'لا يوجد سائق')}<small>{!isPickup ? (order.driver_phone || 'لا يوجد رقم') : 'تحصيل لدى المطعم'}</small></td>
                <td>{formatSyp(Number(order.order_total_syp))}</td>
                <td className="finance-positive">{formatSyp(Number(order.amount_paid_syp))}</td>
                <td className={Number(order.remaining_due_syp)>0?'finance-negative':'finance-positive'}>{formatSyp(Number(order.remaining_due_syp))}</td>
                <td><span className={`pill ${order.collection_status==='paid'?'':'suspended'}`}>{statusLabel}</span><small>{order.last_payment_at ? `آخر تحصيل: ${new Date(order.last_payment_at).toLocaleString('ar-SY-u-nu-latn')}` : 'لم يسجل تحصيل'}</small></td>
                <td>{Number(order.remaining_due_syp)>0 ? <div className="payment-row-form">
                  <input aria-label={`مبلغ التحصيل للطلب ${order.order_number}`} type="number" min="1" max={Number(order.remaining_due_syp)} step="1" value={draft.amount} onChange={e=>setPaymentDrafts(current=>({...current,[order.order_id]:{...draft,amount:e.target.value}}))} placeholder="المبلغ بالليرة" />
                  <input aria-label={`مرجع التحصيل للطلب ${order.order_number}`} value={draft.reference} onChange={e=>setPaymentDrafts(current=>({...current,[order.order_id]:{...draft,reference:e.target.value}}))} placeholder="رقم إيصال (اختياري)" />
                  <input aria-label={`ملاحظة التحصيل للطلب ${order.order_number}`} value={draft.note} onChange={e=>setPaymentDrafts(current=>({...current,[order.order_id]:{...draft,note:e.target.value}}))} placeholder="ملاحظة إلزامية" />
                  <button className="finance-action" disabled={busy} onClick={()=>void recordOrderCashCollection(order)}>{isPickup?'تأكيد استلام المطعم':'تأكيد دفع العميل للسائق'}</button>
                </div> : <strong>اكتمل التحصيل</strong>}</td>
              </tr>;
            })}
          </tbody></table>
        </div>}
        <p className="muted finance-hint">يُسجّل تحصيل طلب التوصيل في سجل دفعات العميل ودفتر النقد بعهدة السائق في عملية واحدة. أما طلب الاستلام الذاتي فيُسجل تحصيله لدى المطعم ولا ينشئ رصيد نقد على سائق.</p>
      </div>}

      {tab === 'pricing' && restaurantAccess && <div className="panel">
        <h2>إدارة قواعد أجور التوصيل</h2>
        {!restaurantAccess && <p className="notice">يمكنك عرض قواعد التسعير، لكن تعديلها متاح للمالك والمدير فقط.</p>}
        {!zones.length && <p className="notice">لا توجد مناطق توصيل بعد. افتح إدارة المناطق لإضافة حدود الخدمة، ثم أضف قاعدة تسعير.</p>}
        {zones.length > 0 && !zones.some(zone => zone.is_active) && <p className="notice">المناطق المسجلة غير فعالة حالياً. يمكنك إضافة قواعد التسعير أولاً ثم تفعيل المنطقة.</p>}
        {restaurantAccess && <DeliveryZoneManagement onChanged={() => void loadZones()} refreshToken={pricingRules.map(rule => `${rule.id}:${rule.is_active}`).join('|')} />}
        <p className="muted">جميع القيم بالليرة السورية. أجرة الطريق = الأكبر بين الحد الأدنى وأجرة البداية + (مسافة الطريق بالكيلومتر × سعر الكيلومتر)، ثم يضاف رسم المنطقة مرة واحدة ورسوم الخدمة بصورة مستقلة. القواعد الجديدة لا تغيّر أجور الطلبات السابقة.</p>
        <div className="pricing-form">
          <label>اسم القاعدة<input disabled={!restaurantAccess || !zones.length} value={ruleName} onChange={e=>setRuleName(e.target.value)} placeholder="مثلاً: تسعير مركز المدينة"/></label>
          <label>منطقة الخدمة<select disabled={!restaurantAccess || !zones.length} value={ruleZone} onChange={e=>setRuleZone(e.target.value)}><option value="">اختر المنطقة</option>{zones.map(z=><option key={z.id} value={z.id}>{z.name}{z.is_active ? '' : ' (غير فعالة)'}</option>)}</select></label>
          <label>أجرة البداية (ل.س)<input disabled={!restaurantAccess || !zones.length} type="number" min="0" step="1" value={ruleBase} onChange={e=>setRuleBase(e.target.value)}/></label>
          <label>سعر الكيلومتر (ل.س)<input disabled={!restaurantAccess || !zones.length} type="number" min="0" step="1" value={rulePerKm} onChange={e=>setRulePerKm(e.target.value)}/></label>
          <label>الحد الأدنى (ل.س)<input disabled={!restaurantAccess || !zones.length} type="number" min="0" step="1" value={ruleMinimum} onChange={e=>setRuleMinimum(e.target.value)}/></label>
          <label>رسوم الخدمة (ل.س)<input disabled={!restaurantAccess || !zones.length} type="number" min="0" step="1" value={ruleService} onChange={e=>setRuleService(e.target.value)}/></label>
          <label>الرسم الإضافي للمنطقة (ل.س)<input disabled={!restaurantAccess || !zones.length} type="number" min="0" step="1" value={ruleAreaFee} onChange={e=>setRuleAreaFee(e.target.value)}/></label>
          <button disabled={busy || !restaurantAccess || !zones.length} onClick={()=>void createPricingRule()}>إضافة قاعدة تسعير</button>
        </div>
        <h3>القواعد الحالية</h3>
        {pricingRules.length === 0 ? <div className="empty">لا توجد قواعد تسعير.</div> : pricingRules.map(rule=>
          <article className="pricing-row" key={rule.id}>
            <div><strong>{rule.name}</strong><small>{zones.find(z=>z.id===rule.zone_id)?.name ?? 'منطقة غير ظاهرة / غير محددة'}</small>
              <small>بداية: {rule.base_fee_minor} · لكل كم: {rule.per_km_fee_minor} · حد أدنى: {rule.minimum_fee_minor} · خدمة: {rule.service_fee_minor} · رسم المنطقة: {rule.area_fee_minor ?? 0} ل.س</small></div>
            <div className="compact-actions"><span className={`pill ${rule.is_active ? 'active' : ''}`}>{rule.is_active ? 'فعالة' : 'متوقفة'}</span><button className="secondary" disabled={busy || !restaurantAccess} onClick={()=>void togglePricingRule(rule)}>{rule.is_active ? 'إيقاف' : 'تفعيل'}</button></div>
          </article>)}
      </div>}
    </section>}
  </main>;
}
